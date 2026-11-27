import {
  type Auth,
  type AuthData,
  type Connection,
  createConnection,
  createLongLivedTokenAuth,
  genClientId,
  getAuth,
} from "home-assistant-js-websocket";
import { makeTestGlb } from "./glb.ts";
import { PROJECT_ID_RE, type LovelaceConfig, projectFolder, renderCardTemplate, upsertFloor3dCard } from "./lovelace.ts";

// Draft keys from Spike A (floor3d-card v.1.5.3, docs/spikes/floor3d-card.md on m0-ha-card's branch).
// Entities are left empty: the generated test box has no light/door nodes to bind.
const DEFAULT_TEMPLATE = `{
  "type": "custom:floor3d-card",
  "name": "\${NAME}",
  "path": "\${PATH}",
  "objfile": "\${OBJFILE}",
  "backgroundColor": "#202428",
  "globalLightPower": 0.8,
  "entities": []
}`;

const TOKENS_KEY = "fp3d-spike-ha-tokens";
const OWN_DASHBOARD = "floorplan-3d"; // url_path must contain a hyphen
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let conn: Connection | null = null;
// Dashboards this page created (lovelace/dashboards/create succeeded) in this page load.
// Only these may be written while they still have no stored config.
const createdHere = new Set<string>();
let auth: Auth | null = null;

function log(msg: string, data?: unknown) {
  const line = data === undefined ? msg : `${msg} ${JSON.stringify(data, null, 2)}`;
  $("log").textContent = `${new Date().toLocaleTimeString()} ${line}\n` + $("log").textContent;
}

function hassUrl(): string {
  return $<HTMLInputElement>("hassUrl").value.trim().replace(/\/+$/, "");
}

function setConnected(on: boolean) {
  for (const id of ["loadEntities", "loadDashboards", "createDashboard", "push", "disconnect"]) {
    $<HTMLButtonElement>(id).disabled = !on;
  }
}

async function connect(a: Auth) {
  auth = a;
  conn = await createConnection({ auth: a });
  conn.addEventListener("disconnected", () => log("WebSocket disconnected (library will retry)"));
  conn.addEventListener("ready", () => log("WebSocket reconnected"));
  setConnected(true);
  log(`Connected to ${a.data.hassUrl}, HA ${conn.haVersion}`);
  try {
    const r = await fetchHa("/api/floorplan3d_push/info");
    log("Integration info", await r.json());
  } catch (e) {
    log(`Integration not reachable: ${errMsg(e)}`);
  }
}

async function accessToken(): Promise<string> {
  if (!auth) throw new Error("not connected");
  if (auth.expired) await auth.refreshAccessToken(); // only for login-flow tokens
  return auth.accessToken;
}

async function fetchHa(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${await accessToken()}`);
  const r = await fetch(`${auth!.data.hassUrl}${path}`, { ...init, headers });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r;
}

function ws<T>(msg: Record<string, unknown>): Promise<T> {
  if (!conn) throw new Error("not connected");
  return conn.sendMessagePromise<T>(msg as { type: string });
}

function errMsg(e: unknown): string {
  if (e && typeof e === "object" && "code" in e) return `${(e as any).code}: ${(e as any).message}`;
  return e instanceof Error ? e.message : String(e);
}

// --- 1. auth -------------------------------------------------------------

$("clientId").textContent = genClientId();

$("connectToken").onclick = async () => {
  const token = $<HTMLInputElement>("token").value.trim();
  if (!token) return log("Paste a long-lived token first");
  try {
    await connect(createLongLivedTokenAuth(hassUrl(), token));
  } catch (e) {
    log(`Connect failed: ${errMsg(e)}`);
  }
};

const loadTokens = async (): Promise<AuthData | null> => {
  try {
    return JSON.parse(sessionStorage.getItem(TOKENS_KEY) ?? "null");
  } catch {
    return null;
  }
};
const saveTokens = (data: AuthData | null) => {
  try {
    if (data) sessionStorage.setItem(TOKENS_KEY, JSON.stringify(data));
    else sessionStorage.removeItem(TOKENS_KEY);
  } catch {
    /* storage blocked: tokens stay in memory only */
  }
};

$("connectLogin").onclick = async () => {
  try {
    // Redirects to <hass>/auth/authorize; comes back with ?auth_callback=1&code=...&state=...
    await connect(await getAuth({ hassUrl: hassUrl(), saveTokens, loadTokens }));
  } catch (e) {
    log(`Login failed: ${errMsg(e)}`);
  }
};

$("disconnect").onclick = async () => {
  conn?.close();
  if (auth?.data.refresh_token) await auth.revoke().catch(() => undefined);
  saveTokens(null);
  conn = auth = null;
  setConnected(false);
  log("Disconnected");
};

// Finish the login flow after HA redirects back, or resume stored login-flow tokens.
(async () => {
  const back = location.search.includes("auth_callback=1");
  if (!back && !(await loadTokens())) return;
  try {
    await connect(await getAuth({ saveTokens, loadTokens }));
    if (back) history.replaceState(null, "", location.pathname);
  } catch (e) {
    log(`Login flow resume failed: ${errMsg(e)}`);
  }
})();

// --- 2. areas + entities -------------------------------------------------

type Area = { area_id: string; name: string };
type Device = { id: string; area_id: string | null };
type EntityEntry = { entity_id: string; area_id: string | null; device_id: string | null };
type State = { entity_id: string; state: string; attributes: { friendly_name?: string; device_class?: string } };

$("loadEntities").onclick = async () => {
  try {
    const [areas, devices, entries, states] = await Promise.all([
      ws<Area[]>({ type: "config/area_registry/list" }),
      ws<Device[]>({ type: "config/device_registry/list" }),
      ws<EntityEntry[]>({ type: "config/entity_registry/list" }),
      ws<State[]>({ type: "get_states" }),
    ]);
    const deviceArea = new Map(devices.map((d) => [d.id, d.area_id]));
    const entryById = new Map(entries.map((e) => [e.entity_id, e]));
    const areaName = new Map(areas.map((a) => [a.area_id, a.name]));
    const wanted = /^(light|binary_sensor|cover|sensor|switch|input_boolean)\./;
    const groups = new Map<string, string[]>();
    for (const s of states) {
      if (!wanted.test(s.entity_id)) continue;
      const e = entryById.get(s.entity_id);
      const areaId = e?.area_id ?? (e?.device_id ? deviceArea.get(e.device_id) : null) ?? null;
      const group = areaId ? (areaName.get(areaId) ?? areaId) : "(no area)";
      const dc = s.attributes.device_class ? ` [${s.attributes.device_class}]` : "";
      const line = `${s.entity_id}${dc} = ${s.state}${e ? "" : "  (not in entity registry)"}`;
      groups.set(group, [...(groups.get(group) ?? []), line]);
    }
    $("entities").innerHTML = "";
    for (const [g, lines] of [...groups].sort()) {
      const h = document.createElement("strong");
      h.textContent = g;
      const pre = document.createElement("pre");
      pre.textContent = lines.sort().join("\n");
      $("entities").append(h, pre);
    }
    log(`Loaded ${areas.length} areas, ${devices.length} devices, ${entries.length} registry entries, ${states.length} states`);
  } catch (e) {
    log(`Load entities failed: ${errMsg(e)}`);
  }
};

// --- 4. dashboards -------------------------------------------------------

type Dashboard = { id: string; url_path: string; title: string; mode: string };

async function loadDashboards() {
  const list = await ws<Dashboard[]>({ type: "lovelace/dashboards/list" });
  const sel = $<HTMLSelectElement>("dashboard");
  const prev = sel.value;
  sel.innerHTML = "";
  const def = new Option("Default dashboard (url_path omitted)", "");
  sel.append(def);
  for (const d of list) sel.append(new Option(`${d.title} (/${d.url_path}, ${d.mode})`, d.url_path));
  if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
  log("lovelace/dashboards/list", list.map((d) => ({ url_path: d.url_path, mode: d.mode })));
}

$("loadDashboards").onclick = () => loadDashboards().catch((e) => log(`Load dashboards failed: ${errMsg(e)}`));

$("createDashboard").onclick = async () => {
  try {
    await ws({
      type: "lovelace/dashboards/create",
      url_path: OWN_DASHBOARD,
      title: "Floor Plan 3D",
      icon: "mdi:floor-plan",
      show_in_sidebar: true,
      require_admin: false,
      mode: "storage",
    });
    createdHere.add(OWN_DASHBOARD);
    log(`Created dashboard /${OWN_DASHBOARD}`);
    await loadDashboards();
    $<HTMLSelectElement>("dashboard").value = OWN_DASHBOARD;
  } catch (e) {
    log(`Create dashboard failed: ${errMsg(e)}`);
  }
};

$<HTMLTextAreaElement>("cardTemplate").value = DEFAULT_TEMPLATE;

// --- push ----------------------------------------------------------------

$("push").onclick = async () => {
  const projectId = $<HTMLInputElement>("projectId").value.trim();
  if (!PROJECT_ID_RE.test(projectId)) return log("project_id must match [a-z0-9_-]{1,64}");
  const urlPath = $<HTMLSelectElement>("dashboard").value || null;
  const btn = $<HTMLButtonElement>("push");
  btn.disabled = true;
  try {
    // a) read the dashboard first, so a dashboard we cannot write does not leave an orphan upload
    let current: LovelaceConfig;
    try {
      current = await ws<LovelaceConfig>({ type: "lovelace/config", url_path: urlPath, force: false });
    } catch (e) {
      if ((e as any)?.code !== "config_not_found") throw e;
      // No stored config = the dashboard shows an auto-generated view. Saving would replace
      // that, so only do it on a dashboard this page just created (a new one is in this state too).
      if (!urlPath || !createdHere.has(urlPath)) {
        throw new Error(
          "Dashboard has no stored config (auto-generated). Take control in the HA UI, or create a dashboard from this page.",
        );
      }
      current = { views: [] };
      log(`/${urlPath} was created here and has no stored config yet, starting from an empty one`);
    }

    // b) upload the GLB (raw body)
    const file = $<HTMLInputElement>("glbFile").files?.[0];
    let body: Blob;
    if (file) body = file;
    else if ($<HTMLInputElement>("useTestGlb").checked) {
      const c = [Math.random(), Math.random(), Math.random()] as [number, number, number];
      body = new Blob([makeTestGlb(c) as BlobPart], { type: "model/gltf-binary" });
    } else throw new Error("Choose a GLB file");
    const up = await fetchHa(`/api/floorplan3d_push/upload?project_id=${encodeURIComponent(projectId)}`, {
      method: "POST",
      headers: { "Content-Type": "model/gltf-binary" },
      body,
    });
    const uploaded = (await up.json()) as { path: string; url: string; version: string; size: number };
    log("Uploaded", uploaded);

    // c) add or replace the card
    const card = renderCardTemplate($<HTMLTextAreaElement>("cardTemplate").value, {
      PATH: projectFolder(projectId),
      OBJFILE: `home.glb?v=${uploaded.version}`,
      NAME: projectId,
      URL: uploaded.url,
    });
    const result = upsertFloor3dCard(current, projectId, card, {
      keepEntities: $<HTMLInputElement>("keepEntities").checked,
    });
    await ws({ type: "lovelace/config/save", url_path: urlPath, config: result.config });
    log(`Dashboard saved: ${result.action}, duplicates removed: ${result.removedDuplicates}`);
    const view = urlPath ?? "lovelace";
    log(`Open ${auth!.data.hassUrl}/${view}/fp3d-${projectId} (or the view you moved the card to)`);
  } catch (e) {
    log(`Push failed: ${errMsg(e)}`);
  } finally {
    btn.disabled = false;
  }
};

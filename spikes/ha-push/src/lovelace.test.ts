import { test } from "node:test";
import assert from "node:assert/strict";
import { renderCardTemplate, upsertFloor3dCard, type LovelaceConfig } from "./lovelace.ts";

const card = (v: string, extra: object = {}) => ({
  type: "custom:floor3d-card",
  path: "/local/floorplan3d/p1/",
  objfile: `home.glb?v=${v}`,
  ...extra,
});

test("adds a panel view when the dashboard has no card", () => {
  const input: LovelaceConfig = { views: [{ title: "Home", cards: [] }] };
  const r = upsertFloor3dCard(input, "p1", card("a"));
  assert.equal(r.action, "added-view");
  assert.equal(r.config.views!.length, 2);
  assert.equal(r.config.views![1].path, "fp3d-p1");
  assert.equal(r.config.views![1].type, "panel");
  assert.equal(input.views!.length, 1, "input not mutated");
});

test("re-push replaces, does not duplicate", () => {
  const first = upsertFloor3dCard({ views: [] }, "p1", card("a")).config;
  const second = upsertFloor3dCard(first, "p1", card("b"));
  assert.equal(second.action, "replaced");
  assert.equal(second.config.views!.length, 1);
  assert.equal(second.config.views![0].cards!.length, 1);
  assert.equal(second.config.views![0].cards![0].objfile, "home.glb?v=b");
});

test("replaces a card the user moved into a section or stack, removes duplicates", () => {
  const input: LovelaceConfig = {
    views: [
      { title: "A", sections: [{ cards: [{ type: "tile" }, card("old1")] }] },
      { title: "B", cards: [{ type: "vertical-stack", cards: [card("old2")] }] },
    ],
  };
  const r = upsertFloor3dCard(input, "p1", card("new"));
  assert.equal(r.action, "replaced");
  assert.equal(r.removedDuplicates, 1);
  assert.equal(r.config.views![0].sections![0].cards![1].objfile, "home.glb?v=new");
  assert.deepEqual(r.config.views![1].cards![0].cards, []);
});

test("other projects' cards are untouched", () => {
  const other = { type: "custom:floor3d-card", path: "/local/floorplan3d/p10/", objfile: "home.glb" };
  const r = upsertFloor3dCard({ views: [{ cards: [other] }] }, "p1", card("a"));
  assert.equal(r.action, "added-view");
  assert.deepEqual(r.config.views![0].cards![0], other);
});

test("keeps existing entity links when the new card has none", () => {
  const ents = [{ entity: "light.kitchen", object_id: "Light_Kitchen_01" }];
  const first = upsertFloor3dCard({ views: [] }, "p1", card("a", { entities: ents })).config;
  const r = upsertFloor3dCard(first, "p1", card("b", { entities: [] }), { keepEntities: true });
  assert.deepEqual(r.config.views![0].cards![0].entities, ents);
});

test("refuses strategy dashboards and bad ids", () => {
  assert.throws(() => upsertFloor3dCard({ strategy: { type: "original-states" } }, "p1", card("a")));
  assert.throws(() => upsertFloor3dCard({ views: [] }, "../x", card("a")));
});

test("template rendering escapes values and checks card type", () => {
  const t = '{"type":"custom:floor3d-card","name":"${NAME}","path":"${PATH}","objfile":"${OBJFILE}"}';
  const c = renderCardTemplate(t, { PATH: "/local/floorplan3d/p1/", OBJFILE: "home.glb", NAME: 'A "b"', URL: "" });
  assert.equal(c.name, 'A "b"');
  assert.throws(() => renderCardTemplate('{"type":"tile"}', { PATH: "", OBJFILE: "", NAME: "", URL: "" }));
});

test("test GLB has a valid header", async () => {
  const { makeTestGlb } = await import("./glb.ts");
  const glb = makeTestGlb();
  const dv = new DataView(glb.buffer);
  assert.equal(new TextDecoder().decode(glb.slice(0, 4)), "glTF");
  assert.equal(dv.getUint32(4, true), 2);
  assert.equal(dv.getUint32(8, true), glb.byteLength);
  assert.equal(glb.byteLength % 4, 0);
});

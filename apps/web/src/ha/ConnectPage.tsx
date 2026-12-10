import { type FormEvent, useState } from 'react';
import type { HaStatus } from './client';
import { HaProblem } from './errors';
import { useHa } from './useHa';
import './ha.css';

type Method = 'login' | 'token';

const DEFAULT_URL = 'http://localhost:8123';

const AUTH_LABEL = { login: 'Home Assistant login', token: 'Long-lived access token' };

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The two ends of the connection, joined by a line that shows its state. */
function LinkDiagram({ status, haUrl }: { status: HaStatus; haUrl: string }) {
  const state =
    status.state === 'connected'
      ? 'up'
      : status.state === 'connecting' || status.state === 'loading'
        ? 'pending'
        : status.state === 'error'
          ? 'broken'
          : 'none';
  const caption = {
    up: status.state === 'connected' ? `Connected to Home Assistant ${status.haVersion}` : '',
    pending: 'Connecting...',
    broken: 'Connection stored, but it does not work right now',
    none: 'Not connected',
  }[state];
  return (
    <figure className="ha-link" data-state={state}>
      <div className="ha-link-end">
        <span className="ha-link-role">This app</span>
        <span className="ha-link-host">{location.host}</span>
      </div>
      <div className="ha-link-wire" aria-hidden="true">
        <span />
      </div>
      <div className="ha-link-end">
        <span className="ha-link-role">Home Assistant</span>
        <span className="ha-link-host">{hostOf(haUrl)}</span>
      </div>
      <figcaption role="status">{caption}</figcaption>
    </figure>
  );
}

function CopyLine({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ha-copy">
      <pre>
        <code>{text}</code>
      </pre>
      <button
        type="button"
        className="btn btn-quiet"
        aria-label={label}
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/**
 * Home Assistant connection screen (`#/ha`): address, HA's own login or a pasted long-lived
 * token, status, test and disconnect. Setup steps on the side check what they can.
 */
export function ConnectPage() {
  const { status, entities, client } = useHa();
  const [method, setMethod] = useState<Method>('login');
  const [url, setUrl] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<'connect' | 'test' | 'disconnect' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const storedUrl = 'haUrl' in status ? status.haUrl : DEFAULT_URL;
  const haUrl = url ?? storedUrl;
  const connected = status.state === 'connected';
  const problem =
    formError ??
    (status.state === 'error' || status.state === 'disconnected' ? status.problem?.message : null);

  const run = async (what: NonNullable<typeof busy>, fn: () => Promise<void>) => {
    setBusy(what);
    setFormError(null);
    try {
      await fn();
    } catch (err) {
      setFormError(err instanceof HaProblem ? err.message : (err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const onConnect = (e: FormEvent) => {
    e.preventDefault();
    if (method === 'login') {
      void run('connect', () => client.startLogin(haUrl));
    } else {
      if (!token.trim()) {
        setFormError('Paste the long-lived access token first.');
        return;
      }
      void run('connect', async () => {
        // Keep the pasted token when the connect fails, so a URL typo does not cost it.
        if (await client.connectWithToken(haUrl, token)) setToken('');
      });
    }
  };

  const onDisconnect = () => {
    const what =
      status.state !== 'loading' && 'authType' in status && status.authType === 'token'
        ? 'The token is deleted from this app. To revoke it in Home Assistant too, delete it under your HA profile, Security tab.'
        : 'The login is revoked in Home Assistant and deleted from this app.';
    if (!window.confirm(`Disconnect from Home Assistant? ${what}`)) return;
    void run('disconnect', () => client.disconnect());
  };

  const integration = connected ? status.integration : null;
  const vaultReady = status.state === 'disconnected' ? status.vaultReady : true;

  return (
    <div className="page ha-page">
      <header className="page-head">
        <h1>Home Assistant</h1>
        <p className="lede">
          Connect to your Home Assistant to link devices in the plan to real entities and put the 3D
          model on a dashboard.
        </p>
      </header>

      <LinkDiagram status={status} haUrl={haUrl} />

      {problem ? (
        <p className="ha-alert" role="alert">
          {problem}
        </p>
      ) : null}
      {connected && status.vaultWarning ? (
        <p className="ha-alert" data-tone="warn" role="status">
          {status.vaultWarning}
        </p>
      ) : null}
      {!vaultReady ? (
        <p className="ha-alert" data-tone="warn" role="status">
          The app server has no HA_TOKEN_KEY, so it cannot keep the connection. Add it to infra/.env
          (see docs/ha-connect.md) and restart the API.
        </p>
      ) : null}

      <div className="ha-columns">
        <section className="ha-card" aria-labelledby="ha-conn-heading">
          {connected ? (
            <>
              <h2 id="ha-conn-heading">Connection</h2>
              <dl className="ha-facts">
                <dt>Address</dt>
                <dd>
                  <a href={status.haUrl} target="_blank" rel="noreferrer">
                    {status.haUrl}
                  </a>
                </dd>
                <dt>Signed in with</dt>
                <dd>{AUTH_LABEL[status.authType]}</dd>
                <dt>Push integration</dt>
                <dd data-tone={integration?.state === 'ok' ? 'ok' : 'warn'}>
                  {integration?.state === 'ok'
                    ? 'Installed'
                    : integration?.state === 'missing'
                      ? 'Not installed'
                      : `Unknown: ${integration?.state === 'unknown' ? integration.problem.message : ''}`}
                </dd>
                <dt>Account</dt>
                <dd
                  data-tone={
                    integration?.state === 'ok' && !integration.isAdmin ? 'warn' : undefined
                  }
                >
                  {integration?.state === 'ok'
                    ? integration.isAdmin
                      ? 'Administrator'
                      : 'Not an administrator: pushing will not work'
                    : 'Unknown'}
                </dd>
                <dt>Entities</dt>
                <dd>
                  {entities.loading
                    ? 'Loading...'
                    : entities.error
                      ? entities.error.message
                      : entities.list
                        ? `${entities.list.length}${entities.hasAreas ? '' : ' (no areas: the entity registry needs an admin)'}`
                        : 'Not loaded'}
                </dd>
              </dl>
              <div className="ha-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null}
                  aria-busy={busy === 'test'}
                  onClick={() =>
                    void run('test', async () => {
                      await client.test();
                      await client.refreshEntities();
                    })
                  }
                >
                  {busy === 'test' ? 'Testing...' : 'Test connection'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busy !== null}
                  onClick={onDisconnect}
                >
                  Disconnect
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={onConnect} noValidate>
              <h2 id="ha-conn-heading">Connect</h2>
              <label className="field">
                <span>Home Assistant address</span>
                <input
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  spellCheck={false}
                  value={haUrl}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                />
              </label>
              <div className="segmented ha-method" role="radiogroup" aria-label="Sign-in method">
                <button
                  type="button"
                  role="radio"
                  aria-checked={method === 'login'}
                  onClick={() => setMethod('login')}
                >
                  Log in
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={method === 'token'}
                  onClick={() => setMethod('token')}
                >
                  Paste a token
                </button>
              </div>
              {method === 'login' ? (
                <p className="muted">
                  Opens Home Assistant&apos;s login page. After you sign in and allow access, it
                  brings you back here.
                </p>
              ) : (
                <label className="field">
                  <span>Long-lived access token</span>
                  <input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                  />
                  <span className="muted">
                    Create one in Home Assistant: your profile, Security tab, Long-lived access
                    tokens.
                  </span>
                </label>
              )}
              <div className="ha-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy !== null || status.state === 'connecting' || !vaultReady}
                  aria-busy={busy === 'connect'}
                >
                  {busy === 'connect' || status.state === 'connecting'
                    ? 'Connecting...'
                    : method === 'login'
                      ? 'Log in with Home Assistant'
                      : 'Connect'}
                </button>
                {status.state === 'error' ? (
                  <>
                    <button
                      type="button"
                      className="btn"
                      disabled={busy !== null}
                      onClick={() => void run('test', () => client.resume())}
                    >
                      Try again
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busy !== null}
                      onClick={onDisconnect}
                    >
                      Forget it
                    </button>
                  </>
                ) : null}
              </div>
            </form>
          )}
          <p className="muted ha-security">
            This app&apos;s server keeps the token encrypted and gives it only to this page.
            Disconnect deletes it. Whoever can open this app can use your Home Assistant, so run it
            only on your own machine.
          </p>
        </section>

        <section className="ha-card ha-setup" aria-labelledby="ha-setup-heading">
          <h2 id="ha-setup-heading">Setup in Home Assistant</h2>
          <ol>
            <li>
              <strong>Allow this app.</strong> Add its address to <code>configuration.yaml</code>,
              then restart Home Assistant:
              <CopyLine
                label="Copy the CORS setting"
                text={`http:\n  cors_allowed_origins:\n    - ${location.origin}`}
              />
            </li>
            <li data-done={integration?.state === 'ok'}>
              <strong>Install the Floor Plan 3D Push integration.</strong> Copy{' '}
              <code>custom_components/floorplan3d_push</code> into Home Assistant&apos;s config
              folder, add <code>floorplan3d_push:</code> to <code>configuration.yaml</code> and
              restart.{' '}
              {integration?.state === 'ok' ? (
                <span className="ha-ok">Installed.</span>
              ) : integration?.state === 'missing' ? (
                <span className="ha-warn">Not found yet.</span>
              ) : null}
            </li>
            <li data-done={connected}>
              <strong>Connect</strong> with an administrator account. Pushing writes a file and
              edits a dashboard, which only admins may do.
            </li>
          </ol>
          <p className="muted">
            Full steps: <code>docs/ha-connect.md</code>.
          </p>
        </section>
      </div>
    </div>
  );
}

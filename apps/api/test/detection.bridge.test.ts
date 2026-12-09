// The claude-bridge client against a tiny local stand-in server (no real bridge, no Claude).
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BRIDGE_MAX_TIMEOUT_MS,
  BridgeClaudeClient,
  ExtractionError,
} from '../src/detection/claude.client.js';

let server: Server;
let base: string;
let reply: { status: number; body: unknown } = { status: 200, body: {} };
let last: { headers: IncomingMessage['headers']; body: Record<string, unknown> } | null = null;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      last = { headers: req.headers, body: JSON.parse(raw) as Record<string, unknown> };
      res.writeHead(reply.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const request = {
  system: 'sys',
  schema: { type: 'object' },
  images: [{ data: Buffer.from('png-bytes'), mediaType: 'image/png' as const }],
  text: 'read this plan',
};

async function failure(client: BridgeClaudeClient): Promise<ExtractionError> {
  const err = await client.call(request).then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ExtractionError);
  return err as ExtractionError;
}

describe('claude-bridge client', () => {
  it('sends the request the bridge guide describes and returns the parsed json', async () => {
    reply = { status: 200, body: { text: '{}', json: { walls: [] }, durationMs: 5 } };
    const out = await new BridgeClaudeClient(base, 's3cret', 600_000).call(request);
    expect(out.json).toEqual({ walls: [] });
    expect(out.usage).toBeNull();
    expect(last?.headers['x-bridge-secret']).toBe('s3cret');
    expect(last?.body).toMatchObject({
      prompt: 'read this plan',
      system: 'sys',
      model: 'opus',
      effort: 'high',
      timeoutMs: 600_000,
      images: [{ mediaType: 'image/png', data: Buffer.from('png-bytes').toString('base64') }],
    });
  });

  it('caps the timeout at the bridge limit of 30 minutes', async () => {
    reply = { status: 200, body: { json: {} } };
    await new BridgeClaudeClient(base, null, 3_600_000).call(request);
    expect(last?.body.timeoutMs).toBe(BRIDGE_MAX_TIMEOUT_MS);
    expect(last?.headers['x-bridge-secret']).toBeUndefined();
  });

  it('explains the bridge error codes', async () => {
    const client = new BridgeClaudeClient(base, 'wrong', 600_000);
    reply = { status: 401, body: { error: 'Missing or wrong x-bridge-secret header' } };
    let err = await failure(client);
    expect(err.kind).toBe('auth');
    expect(err.message).toContain('CLAUDE_BRIDGE_SECRET');
    expect(err.message).not.toContain('wrong');

    reply = { status: 403, body: { error: 'Only localhost requests are allowed' } };
    err = await failure(client);
    expect(err.message).toContain('127.0.0.1');

    reply = { status: 504, body: { error: 'timed out' } };
    err = await failure(client);
    expect(err.kind).toBe('timeout');

    reply = { status: 500, body: { error: 'Claude CLI not found' } };
    err = await failure(client);
    expect(err.message).toBe('claude-bridge failed (HTTP 500): Claude CLI not found.');
  });

  it('reports a missing json answer', async () => {
    reply = { status: 200, body: { text: 'not json' } };
    const err = await failure(new BridgeClaudeClient(base, null, 600_000));
    expect(err.kind).toBe('bad_answer');
  });

  it('says so when the bridge is not running', async () => {
    const err = await failure(new BridgeClaudeClient('http://127.0.0.1:1', null, 600_000));
    expect(err.message).toContain('Is it running?');
  });
});

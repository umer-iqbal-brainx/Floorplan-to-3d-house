import { describe, expect, it } from 'vitest';
import { HaUrlSchema, SaveHaConnectionBodySchema } from '../src/index.js';

describe('HaUrlSchema', () => {
  it('normalises to the origin', () => {
    expect(HaUrlSchema.parse('http://localhost:8123/')).toBe('http://localhost:8123');
    expect(HaUrlSchema.parse(' https://ha.example.com ')).toBe('https://ha.example.com');
  });

  it('refuses paths, queries, credentials and other schemes', () => {
    for (const bad of [
      'localhost:8123',
      'ftp://localhost',
      'http://localhost:8123/api',
      'http://localhost:8123/?x=1',
      'http://u:p@localhost:8123',
      'javascript:alert(1)',
    ]) {
      expect(HaUrlSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe('SaveHaConnectionBodySchema', () => {
  const token = 'abcdefghijklmnopqrstuvwxyz.0123456789';

  it('accepts a token or a login refresh token', () => {
    expect(
      SaveHaConnectionBodySchema.parse({
        haUrl: 'http://localhost:8123',
        credentials: { type: 'token', token },
      }).credentials.type,
    ).toBe('token');
    expect(
      SaveHaConnectionBodySchema.safeParse({
        haUrl: 'http://localhost:8123',
        credentials: { type: 'login', refreshToken: token, clientId: 'http://localhost:5173/' },
      }).success,
    ).toBe(true);
  });

  it('accepts only an app origin plus / as the login client id', () => {
    const body = (clientId: string) =>
      SaveHaConnectionBodySchema.safeParse({
        haUrl: 'http://localhost:8123',
        credentials: { type: 'login', refreshToken: token, clientId },
      }).success;
    expect(body('https://app.example.com/')).toBe(true);
    for (const bad of [
      'http://localhost:5173',
      'http://localhost:5173/app/',
      'http://localhost:5173/?x=1',
      'http://localhost:5173/#x',
      'http://user:pw@localhost:5173/',
      'ftp://localhost:5173/',
      ' http://localhost:5173/',
    ]) {
      expect(body(bad), bad).toBe(false);
    }
  });

  it('rejects unknown fields, whitespace and short tokens without echoing them', () => {
    const r = SaveHaConnectionBodySchema.safeParse({
      haUrl: 'http://localhost:8123',
      credentials: { type: 'token', token: `${token} ${token}` },
    });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues.map((i) => i.message))).not.toContain(token);
    expect(
      SaveHaConnectionBodySchema.safeParse({
        haUrl: 'http://localhost:8123',
        credentials: { type: 'token', token: 'short' },
      }).success,
    ).toBe(false);
    expect(
      SaveHaConnectionBodySchema.safeParse({
        haUrl: 'http://localhost:8123',
        credentials: { type: 'token', token },
        extra: 1,
      }).success,
    ).toBe(false);
  });
});

import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import {
  VaultDecryptError,
  decryptSecret,
  encryptSecret,
  parseVaultKey,
} from '../src/ha/vault.crypto.js';

const key = randomBytes(32);
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.secret-token-value.signature';
const URL_A = 'http://localhost:8123';

describe('HA vault crypto (AES-256-GCM)', () => {
  it('round-trips and uses a fresh IV each time', () => {
    const a = encryptSecret(key, TOKEN, URL_A);
    const b = encryptSecret(key, TOKEN, URL_A);
    expect(a.equals(b)).toBe(false);
    expect(a.includes(Buffer.from(TOKEN))).toBe(false);
    expect(decryptSecret(key, a, URL_A)).toBe(TOKEN);
    expect(decryptSecret(key, b, URL_A)).toBe(TOKEN);
  });

  it('refuses a wrong key, another HA URL, tampering and garbage, without echoing data', () => {
    const blob = encryptSecret(key, TOKEN, URL_A);
    const attempts = [
      () => decryptSecret(randomBytes(32), blob, URL_A),
      () => decryptSecret(key, blob, 'http://evil.example:8123'),
      () => {
        const t = Buffer.from(blob);
        t[t.length - 1]! ^= 1;
        return decryptSecret(key, t, URL_A);
      },
      () => {
        const t = Buffer.from(blob);
        t[20]! ^= 1; // auth tag
        return decryptSecret(key, t, URL_A);
      },
      () => decryptSecret(key, Buffer.alloc(10), URL_A),
      () => decryptSecret(key, Buffer.concat([Buffer.from([9]), blob.subarray(1)]), URL_A),
    ];
    for (const run of attempts) {
      expect(run).toThrow(VaultDecryptError);
      try {
        run();
      } catch (err) {
        expect(String((err as Error).message)).not.toContain(TOKEN);
        expect(String((err as Error).stack)).not.toContain(key.toString('base64'));
      }
    }
  });

  it('rejects keys that are not 32 bytes', () => {
    expect(() => encryptSecret(randomBytes(16), TOKEN, URL_A)).toThrow(/32 bytes/);
  });

  it('parses base64 and hex keys and nothing else', () => {
    expect(parseVaultKey(key.toString('base64'))?.equals(key)).toBe(true);
    expect(parseVaultKey(key.toString('hex'))?.equals(key)).toBe(true);
    expect(parseVaultKey(` ${key.toString('base64')}\n`)?.equals(key)).toBe(true);
    expect(parseVaultKey(randomBytes(16).toString('base64'))).toBeNull();
    expect(parseVaultKey('change-me')).toBeNull();
    expect(parseVaultKey('')).toBeNull();
  });
});

describe('HA_TOKEN_KEY config', () => {
  const env = {
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    MINIO_ENDPOINT: 'localhost',
    MINIO_ACCESS_KEY: 'floorplan',
    MINIO_SECRET_KEY: 'secret-secret',
    MINIO_BUCKET: 'floorplan',
  };

  it('is optional', () => {
    expect(loadConfig(env).haTokenKey).toBeNull();
    expect(loadConfig({ ...env, HA_TOKEN_KEY: '' }).haTokenKey).toBeNull();
  });

  it('loads a valid key', () => {
    expect(
      loadConfig({ ...env, HA_TOKEN_KEY: key.toString('base64') }).haTokenKey?.equals(key),
    ).toBe(true);
  });

  it('reports a bad key without echoing it', () => {
    const bad = 'not-a-real-key-but-secret-looking-value';
    const run = () => loadConfig({ ...env, HA_TOKEN_KEY: bad });
    expect(run).toThrow(/HA_TOKEN_KEY/);
    expect(run).not.toThrow(new RegExp(bad));
  });
});

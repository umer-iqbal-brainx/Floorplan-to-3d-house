import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM for the Home Assistant credential vault.
 *
 * Blob layout: `version (1 byte) | iv (12) | tag (16) | ciphertext`. A fresh random IV per
 * encryption. The additional authenticated data binds the ciphertext to its HA URL, so a row
 * whose URL was changed in the database no longer decrypts.
 *
 * Error messages here never contain the key, the plaintext or the ciphertext.
 */
const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;
export const VAULT_KEY_BYTES = 32;

/** Thrown when a blob cannot be decrypted (wrong key, tampered data, wrong URL). */
export class VaultDecryptError extends Error {
  constructor() {
    super('Stored Home Assistant credentials could not be decrypted');
    this.name = 'VaultDecryptError';
  }
}

/**
 * Parses `HA_TOKEN_KEY`: 32 random bytes as base64 (`openssl rand -base64 32`) or 64 hex digits.
 * Returns null for anything else. Never echoes the value.
 */
export function parseVaultKey(raw: string): Buffer | null {
  const value = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, 'hex');
  if (/^[A-Za-z0-9+/]{43}=$/.test(value)) {
    const key = Buffer.from(value, 'base64');
    return key.length === VAULT_KEY_BYTES ? key : null;
  }
  return null;
}

const aadFor = (context: string) => Buffer.from(`floorplan3d-ha-vault:v${VERSION}:${context}`);

export function encryptSecret(key: Buffer, plaintext: string, context: string): Buffer {
  if (key.length !== VAULT_KEY_BYTES) throw new Error('Vault key must be 32 bytes');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(aadFor(context));
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]);
}

export function decryptSecret(key: Buffer, blob: Buffer, context: string): string {
  if (key.length !== VAULT_KEY_BYTES) throw new Error('Vault key must be 32 bytes');
  if (blob.length <= HEADER_BYTES || blob[0] !== VERSION) throw new VaultDecryptError();
  const iv = blob.subarray(1, 1 + IV_BYTES);
  const tag = blob.subarray(1 + IV_BYTES, HEADER_BYTES);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(aadFor(context));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(blob.subarray(HEADER_BYTES)), decipher.final()]).toString(
      'utf8',
    );
  } catch {
    throw new VaultDecryptError();
  }
}

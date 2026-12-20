import * as crypto from 'crypto';

/**
 * AES-256-GCM authenticated encryption helper.
 * The master key is ALWAYS loaded from Google Cloud Secret Manager
 * via Firebase Functions `defineSecret('DROPS_ENCRYPTION_KEY')`.
 * Never hardcode or ship this key to any client.
 */
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function parseKey(base64OrHexKey: string): Buffer {
  const trimmed = base64OrHexKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const decoded = Buffer.from(trimmed, 'base64');
  if (decoded.length !== 32) {
    throw new Error('DROPS_ENCRYPTION_KEY must decode to exactly 32 bytes (256-bit key).');
  }
  return decoded;
}

/**
 * Returns versioned envelope: "v1:<iv_b64>:<tag_b64>:<ciphertext_b64>"
 */
export function encryptSecret(plaintext: string, rawKey: string): string {
  const key = parseKey(rawKey);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(envelope: string, rawKey: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported or malformed encrypted secret envelope.');
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const key = parseKey(rawKey);
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(ctB64, 'base64');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

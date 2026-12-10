import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const PREFIX = 'enc:v1';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const REQUIRED_KEY_BYTES = 32;

export const ENCRYPTION_VERSION = 'aes-256-gcm-v1';

export function parseEncryptionKey(rawKey: string): Buffer {
  const trimmed = rawKey.trim();

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  const fromBase64 = Buffer.from(trimmed, 'base64');
  if (fromBase64.length === REQUIRED_KEY_BYTES) {
    return fromBase64;
  }

  throw new Error(
    'HEALTH_ENCRYPTION_KEY invalida: forneca exatamente 32 bytes em hex (64 caracteres) ou base64.',
  );
}

export class HealthFieldCipher {
  private readonly key: Buffer;

  constructor(rawKey: string) {
    this.key = parseEncryptionKey(rawKey);
  }

  encryptString(plaintext: string, aad: string): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, this.key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    cipher.setAAD(Buffer.from(aad, 'utf8'));

    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    return [
      PREFIX,
      iv.toString('base64'),
      authTag.toString('base64'),
      encrypted.toString('base64'),
    ].join(':');
  }

  decryptString(ciphertext: string, aad: string): string {
    const parts = ciphertext.split(':');
    if (parts.length !== 5 || `${parts[0]}:${parts[1]}` !== PREFIX) {
      throw new Error('Formato de dado criptografado invalido.');
    }

    const iv = Buffer.from(parts[2], 'base64');
    const authTag = Buffer.from(parts[3], 'base64');
    const encrypted = Buffer.from(parts[4], 'base64');

    const decipher = createDecipheriv(ALGORITHM, this.key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);

    return decrypted.toString('utf8');
  }

  encryptJson<T>(value: T, aad: string): string {
    return this.encryptString(JSON.stringify(value), aad);
  }

  decryptJson<T>(ciphertext: string, aad: string): T {
    return JSON.parse(this.decryptString(ciphertext, aad)) as T;
  }
}

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/*
 * A public booking's management token, kept only until the customer's first email is claimed.
 * AES-256-GCM with MAIL_SETTINGS_ENCRYPTION_KEY; the booking id is authenticated data, so a ciphertext
 * copied onto another booking's notification does not decrypt.
 */
const aad = (bookingId: string) => Buffer.from(`studio:booking-manage-token:v1:${bookingId}`);

export function encryptManageToken(token: string, bookingId: string, key: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
  cipher.setAAD(aad(bookingId));
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.');
}

/** The token, or undefined when the value, key or booking does not match (the email then goes without it). */
export function decryptManageToken(value: string, bookingId: string, key: string): string | undefined {
  try {
    const [version, iv, tag, encrypted, extra] = value.split('.');
    if (version !== 'v1' || !iv || !tag || !encrypted || extra !== undefined) return undefined;
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), Buffer.from(iv, 'base64'));
    decipher.setAAD(aad(bookingId));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}

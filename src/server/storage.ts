import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { HttpError } from './errors.ts';

/*
 * Image storage. On Vercel: Vercel Blob (BLOB_READ_WRITE_TOKEN), public URLs with a random suffix.
 * Locally (development, tests, self-hosting with STORAGE_DRIVER=local): files under .data/uploads,
 * served by /api/media/[file].
 */

export interface StoredObject { key: string; url: string }

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export const localDir = () => resolve(process.env.LOCAL_UPLOAD_DIR ?? join(process.cwd(), '.data', 'uploads'));
const LOCAL_FILE = /^[0-9a-f-]{36}\.(png|jpg|webp)$/;

function driver(): 'blob' | 'local' {
  if (process.env.BLOB_READ_WRITE_TOKEN) return 'blob';
  if (process.env.NODE_ENV !== 'production' || process.env.STORAGE_DRIVER === 'local') return 'local';
  throw new HttpError(503, 'STORAGE_NOT_CONFIGURED', 'Image storage is not configured (BLOB_READ_WRITE_TOKEN)');
}

export async function putObject(id: string, bytes: Uint8Array, contentType: string): Promise<StoredObject> {
  const name = `${id}.${EXT[contentType]}`;
  if (driver() === 'blob') {
    const { put } = await import('@vercel/blob');
    const blob = await put(`images/${name}`, Buffer.from(bytes), { access: 'public', contentType, addRandomSuffix: true });
    return { key: blob.pathname, url: blob.url };
  }
  await mkdir(localDir(), { recursive: true });
  await writeFile(join(localDir(), name), bytes);
  return { key: name, url: `/api/media/${name}` };
}

/** Reads a locally stored file (the /api/media route); null for anything that is not one of ours. */
export async function readLocalObject(name: string): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!LOCAL_FILE.test(name)) return null;
  try {
    const bytes = await readFile(join(localDir(), name));
    const ext = name.split('.').pop();
    return { bytes, contentType: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg' };
  } catch {
    return null;
  }
}

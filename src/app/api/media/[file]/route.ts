import { readLocalObject } from '@/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Serves images stored by the local storage driver (development and self-hosting). */
export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const object = await readLocalObject((await context.params).file);
  if (!object) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(object.bytes), {
    headers: { 'Content-Type': object.contentType, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" },
  });
}

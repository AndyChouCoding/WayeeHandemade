import { timingSafeEqual } from 'node:crypto';
import { runMaintenance } from '@/server/maintenance';
import { errorResponse, json } from '@/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET` (vercel.json). */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || secret.length < 16 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return json({ statusCode: 401, message: 'Unauthorized' }, 401);
  }
  try {
    return json(await runMaintenance());
  } catch (error) {
    return errorResponse(error);
  }
}

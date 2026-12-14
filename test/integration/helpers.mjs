import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { migrate } from '../../src/server/db/migrate.ts';
import { closeDb } from '../../src/server/db/client.ts';

/** Admin connection to the dev Postgres (npm run db:up). */
export const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://wayee:wayee-dev-only@127.0.0.1:55432/postgres';

/** Creates and migrates a throwaway database, points DATABASE_URL at it and returns a cleanup. */
export async function freshDatabase() {
  const name = `wayee_it_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  process.env.MAIL_TRANSPORT = 'memory';
  process.env.MANAGE_TOKEN_KEY = 'a'.repeat(64);
  process.env.COOKIE_SECURE = 'false';
  process.env.LOCAL_UPLOAD_DIR = join(tmpdir(), 'wayee-it-uploads');
  await migrate(url.toString());
  return async () => {
    await closeDb();
    const drop = new pg.Client({ connectionString: ADMIN_URL });
    await drop.connect();
    await drop.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await drop.end();
  };
}

/** Runs deferred tasks (what next/server `after` would run) and returns the response. */
export async function call(handler, request, segments) {
  const tasks = [];
  const response = await handler(request, segments, (task) => tasks.push(task));
  for (const task of tasks) await task();
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : undefined };
}

export const origin = 'http://127.0.0.1:3001';
export function publicRequest(path, body, headers = {}) {
  return new Request(`${origin}/api/booking/${path}`, body === undefined
    ? { headers: { host: '127.0.0.1:3001', ...headers } }
    : { method: 'POST', headers: { host: '127.0.0.1:3001', origin, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
}
export function adminRequest(method, path, { body, cookie, headers = {} } = {}) {
  return new Request(`${origin}/api/admin/${path}`, {
    method,
    headers: {
      host: '127.0.0.1:3001', origin, 'x-admin-client': 'web',
      ...(body !== undefined && { 'content-type': 'application/json' }),
      ...(cookie && { cookie }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Local date `days` from today in Asia/Taipei. */
export function taipeiDate(days) {
  const d = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);
}

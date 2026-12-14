import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { HttpError } from '../errors.ts';
import * as schema from './schema.ts';

export type Db = NodePgDatabase<typeof schema>;
/** A transaction handle; every service function takes one so a request commits or rolls back as a whole. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

type Holder = { pool?: pg.Pool; db?: Db; url?: string };
// One pool per process (and per dev-server reload): Next.js re-evaluates modules on HMR.
const holder: Holder = ((globalThis as { __wayeeDb?: Holder }).__wayeeDb ??= {});

/** The pool for DATABASE_URL. Missing configuration surfaces as 503 NOT_CONFIGURED, never as a crash. */
export function getDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) throw new HttpError(503, 'NOT_CONFIGURED', 'DATABASE_URL is not set');
  if (holder.db && holder.url === url) return holder.db;
  void holder.pool?.end().catch(() => {});
  holder.pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  // An idle client dropped by the server must not crash the process.
  holder.pool.on('error', () => {});
  holder.url = url;
  holder.db = drizzle(holder.pool, { schema });
  return holder.db;
}

/** Runs `fn` in one transaction. */
export function withTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(fn);
}

/** Closes the pool (scripts and tests). */
export async function closeDb(): Promise<void> {
  const pool = holder.pool;
  holder.pool = undefined;
  holder.db = undefined;
  holder.url = undefined;
  await pool?.end();
}

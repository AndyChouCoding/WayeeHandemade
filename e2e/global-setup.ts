import pg from 'pg';
import { migrate } from '../src/server/db/migrate.ts';
import { closeDb, withTx } from '../src/server/db/client.ts';
import { upsertOwner } from '../src/server/auth/accounts.ts';
import { E2E } from './env.ts';

/** A fresh, migrated E2E database with one owner account; empty Mailpit inbox. */
export default async function globalSetup() {
  const admin = new pg.Client({ connectionString: E2E.adminDatabaseUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${E2E.databaseName} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${E2E.databaseName}`);
  await admin.end();
  await migrate(E2E.databaseUrl);
  process.env.DATABASE_URL = E2E.databaseUrl;
  await withTx((tx) => upsertOwner(tx, { email: E2E.ownerEmail, name: '驗收擁有者', password: E2E.ownerPassword }));
  await closeDb();
  await fetch(`${E2E.mailpit}/api/v1/messages`, { method: 'DELETE' }).catch(() => {
    throw new Error('Mailpit is not running: npm run db:up');
  });
}

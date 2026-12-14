/** Local E2E stack: the dev Postgres and Mailpit from `npm run db:up` (compose.dev.yml). */
const base = process.env.E2E_DATABASE_ADMIN_URL ?? 'postgres://wayee:wayee-dev-only@127.0.0.1:55432/postgres';
const databaseName = 'wayee_e2e';
const databaseUrl = new URL(base);
databaseUrl.pathname = `/${databaseName}`;

export const E2E = {
  adminDatabaseUrl: base,
  databaseName,
  databaseUrl: databaseUrl.toString(),
  mailpit: process.env.E2E_MAILPIT_URL ?? 'http://127.0.0.1:58025',
  smtpUrl: process.env.E2E_SMTP_URL ?? 'smtp://127.0.0.1:51025',
  ownerEmail: 'owner@e2e.test',
  ownerPassword: 'e2e-owner-password',
};

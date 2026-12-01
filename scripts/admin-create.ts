import { createInterface } from 'node:readline';
import { closeDb, withTx } from '../src/server/db/client.ts';
import { upsertOwner } from '../src/server/auth/accounts.ts';

/*
 * Creates the first admin account (owner), or resets an existing account's password.
 *   ADMIN_EMAIL=me@example.com ADMIN_NAME=Andy npm run admin:create
 * The password is asked for interactively (or ADMIN_PASSWORD for automation).
 */

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      const output = rl as unknown as { _writeToOutput: (s: string) => void };
      output._writeToOutput = (s: string) => process.stdout.write(s.includes(question) ? s : '');
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

const email = process.env.ADMIN_EMAIL || (await ask('Email: '));
const name = process.env.ADMIN_NAME || (await ask('Name: '));
const password = process.env.ADMIN_PASSWORD || (await ask('Password (min. 12 characters): ', true));
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name || password.length < 12) {
  console.error('A valid email, a name and a password of at least 12 characters are required.');
  process.exit(1);
}
const result = await withTx((tx) => upsertOwner(tx, { email, name, password }));
await closeDb();
console.log(result === 'created' ? `Created admin account ${email}.` : `Updated ${email}: new password set, existing sessions signed out.`);

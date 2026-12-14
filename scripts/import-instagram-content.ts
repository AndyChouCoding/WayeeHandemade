import { closeDb } from '../src/server/db/client.ts';
import { importInstagramContent, planInstagramImport } from './instagram-import.ts';

/*
 *   WAYEE_INSTAGRAM_SOURCE_DIR=/path/to/wayee-instagram npm run content:import-instagram            # dry run
 *   WAYEE_INSTAGRAM_SOURCE_DIR=/path/to/wayee-instagram npm run content:import-instagram -- --publish
 *
 * Writes to DATABASE_URL and the configured image storage. Only a local database unless
 * IMPORT_ALLOW_REMOTE=1: the imported entries are demo data (prices and copy marked as examples).
 */

const sourceDir = process.env.WAYEE_INSTAGRAM_SOURCE_DIR;
const url = process.env.DATABASE_URL;
if (!sourceDir || !url) {
  console.error('Set WAYEE_INSTAGRAM_SOURCE_DIR (the exported wayee-instagram folder) and DATABASE_URL.');
  process.exit(1);
}
const host = new URL(url).hostname;
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && process.env.IMPORT_ALLOW_REMOTE !== '1') {
  console.error(`Refusing to write demo content to ${host}; set IMPORT_ALLOW_REMOTE=1 to confirm.`);
  process.exit(1);
}

const publish = process.argv.includes('--publish');
const { summary } = await planInstagramImport(sourceDir);
console.log(JSON.stringify({ mode: publish ? 'publish' : 'dry-run', database: `${host}${new URL(url).pathname}`, ...summary }, null, 2));
if (publish) {
  await importInstagramContent(sourceDir, (line) => console.log(line));
  console.log('Imported demo content.');
}
await closeDb();

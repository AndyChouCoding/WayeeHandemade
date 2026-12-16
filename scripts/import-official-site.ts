import { closeDb } from '../src/server/db/client.ts';
import { CONTENT_API, importOfficialSite, planOfficialImport, retireDemo } from './official-site-import.ts';

/*
 *   npm run content:import-official                              # dry run: what would be written
 *   npm run content:import-official -- --publish                 # write to DATABASE_URL and the image storage
 *   npm run content:import-official -- --publish --retire-demo   # also hide the Instagram demo entries
 *
 * Only a local database unless IMPORT_ALLOW_REMOTE=1; a remote one also needs BLOB_READ_WRITE_TOKEN,
 * otherwise the images would be stored on this computer.
 */

const publish = process.argv.includes('--publish');
const url = process.env.DATABASE_URL;
if (publish) {
  if (!url) { console.error('Set DATABASE_URL.'); process.exit(1); }
  const host = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    if (process.env.IMPORT_ALLOW_REMOTE !== '1') { console.error(`Refusing to write to ${host}; set IMPORT_ALLOW_REMOTE=1 to confirm.`); process.exit(1); }
    if (!process.env.BLOB_READ_WRITE_TOKEN) { console.error('Set BLOB_READ_WRITE_TOKEN: the images must go to the same storage as the site.'); process.exit(1); }
  }
}

const response = await fetch(CONTENT_API, { signal: AbortSignal.timeout(60_000) });
const answer = await response.json() as { ok?: boolean; data?: unknown };
if (!answer.ok) throw new Error('The previous website did not return its content');
const plan = planOfficialImport(answer.data);
console.log(`${publish ? 'Publishing' : 'Dry run'}: ${plan.courses.length} courses (${plan.courses.filter((c) => c.input.wish).length} on request), ${plan.sessions.length} sessions from ${plan.today}, ${plan.gallery.length} photos, ${plan.hero.length} slides`);
for (const s of plan.sessions) console.log(`  ${s.input.start.replace('T', ' ')}–${s.input.end.slice(11)} ${s.input.kind} ${s.courseSlug ?? s.input.title}${s.input.reserved ? ` (reserved ${s.input.reserved})` : ''}`);
for (const line of plan.skipped) console.log(`  skipped: ${line}`);
if (publish) {
  const result = await importOfficialSite(plan, undefined, (line) => console.log(`  ${line}`));
  console.log(`Imported ${result.courses} courses, ${result.sessions} sessions, ${result.photos} photos, ${result.images} images.`);
  for (const line of result.missing) console.error(`  image not imported: ${line}`);
  if (process.argv.includes('--retire-demo')) console.log('Demo entries hidden:', await retireDemo());
  await closeDb();
  if (result.missing.length) process.exitCode = 1;
}

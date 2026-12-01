import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { withTx } from '../../src/server/db/client.ts';
import { listContent } from '../../src/server/content.ts';
import { listServices, listStaff } from '../../src/server/catalog.ts';
import { publicServices } from '../../src/server/public-booking.ts';
import { articles, products, services } from '../../scripts/instagram-content-manifest.mjs';
import { importInstagramContent } from '../../scripts/instagram-import.ts';
import { freshDatabase } from './helpers.mjs';

let cleanup;
let sourceDir;
const JPEG = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]);

before(async () => {
  cleanup = await freshDatabase();
  // A stand-in export: every post the manifest names, with tiny JPEGs for its images.
  sourceDir = await mkdtemp(join(tmpdir(), 'wayee-ig-'));
  await mkdir(join(sourceDir, 'images'));
  const items = [...articles, ...products];
  const ids = new Set([...items.map((i) => i.sourceId), ...services.map((s) => s.sourceId)]);
  const posts = [...ids].map((id) => {
    const filenames = new Set([...items.filter((i) => i.sourceId === id).flatMap((i) => i.images), ...services.filter((s) => s.sourceId === id).map((s) => s.image)]);
    return { id, source_url: `https://www.instagram.com/wayee.studio/p/${id}/`, caption: `原始貼文 ${id}`, images: [...filenames].map((filename) => ({ filename })) };
  });
  for (const post of posts) for (const { filename } of post.images) await writeFile(join(sourceDir, 'images', filename), JPEG);
  await writeFile(join(sourceDir, 'posts.json'), JSON.stringify({ posts }));
});
after(async () => cleanup?.());

test('imports published demo content, bookable courses with photos and a teacher; re-running does not duplicate', async () => {
  await importInstagramContent(sourceDir);
  await importInstagramContent(sourceDir);
  const [posts, goods, catalog, people, bookable] = await withTx(async (tx) => [
    await listContent(tx, 'posts', true), await listContent(tx, 'products', true), await listServices(tx), await listStaff(tx), await publicServices(tx),
  ]);
  assert.equal(posts.length, 6);
  assert.equal(goods.length, 4);
  assert.equal(catalog.length, 3);
  assert.equal(people.length, 1);
  assert.deepEqual(new Set(people[0].serviceIds), new Set(catalog.map((s) => s.id)));
  const painting = posts.find((p) => p.slug === 'ig-demo-collaborative-painting-day');
  assert.equal(painting.images.length, 4);
  assert.match(painting.body, /示範資料/);
  assert.match(painting.body, /instagram\.com\/wayee\.studio\/p\/Dc3aXaiE52D/);
  assert.equal(goods.find((p) => p.slug === 'ig-demo-custom-wool-felt-lamb').priceAmount, 1280);
  assert.equal(bookable.length, 3);
  assert.ok(bookable.every((s) => s.imageUrl), 'every demo course shows its photo');
});

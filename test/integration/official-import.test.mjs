import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { withTx } from '../../src/server/db/client.ts';
import { assets } from '../../src/server/db/schema.ts';
import { listCourses } from '../../src/server/courses.ts';
import { bookSession, BookSession, listSessions, publicSessions } from '../../src/server/sessions.ts';
import { getSite } from '../../src/server/site.ts';
import { importOfficialSite, parseFee, parseMinutes, planOfficialImport } from '../../scripts/official-site-import.ts';
import { freshDatabase, taipeiDate } from './helpers.mjs';

let cleanup;
const WEBP = new Uint8Array([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')]);
const day = taipeiDate(4);
const img = (name) => `public/images/uploads/${name}.webp`;
const source = (booked = 2) => ({
  hero: [{ image: img('hero'), tab: '扭扭棒', title: '過聖誕', subtitle: '', cta: '看看', link: 'course.html?id=abc' }, { image: 'https://images.unsplash.com/x', tab: '圖庫', title: '圖庫', subtitle: '', cta: '', link: '#core' }],
  courses: {
    abc: { name: '鑰匙圈', fee: 'NT $790', published: true, page: { images: [img('a'), 'https://images.unsplash.com/y'], tags: ['勾針編織'], description: '活動時間：約 4－5 小時', gallery: [] } },
    demo: { name: '示範課', fee: 750, page: { images: [img('d')], tags: [], description: '（示範文案）', gallery: [] } },
  },
  crafts: [{ id: 'wish1', name: '杯墊', note: '', tags: ['黏土'], images: [img('w')], description: '', duration: '約 1 小時', technique: '', audience: '', seats: '', fee: 'NT$ 580～780／人', wish: true }],
  schedule: [
    { id: 's1', date: day, time: '15:00', course: 'abc', hot: true }, { id: 's2', date: day, time: '15:00', title: '畫畫聚會', fee: '' },
    { id: 's3', date: day, time: '10:00', end: '14:00', open: true, title: '自由選', cats: ['羊毛氈'], items: [{ type: 'craft', id: 'wish1', cat: '' }, { type: 'course', id: 'demo' }] },
    { id: 's4', date: taipeiDate(-3), time: '15:00', course: 'abc' }, { id: 's5', date: day, time: '15:00', course: 'demo' },
  ],
  photos: [{ image: img('p'), tags: ['勾針編織', '開心'] }, { image: 'https://images.unsplash.com/z', tags: [] }],
  tagGroups: [{ name: '手作項目', tags: ['鉤針編織'] }], settings: { capacity: 8 }, booked: { [day]: [['15:00', booked]] },
});
before(async () => { cleanup = await freshDatabase(); });
after(async () => cleanup?.());

test('fees and lengths are read, or kept as written', () => {
  assert.deepEqual(parseFee('NT $690'), { priceAmount: 690, priceText: '' });
  assert.deepEqual(parseFee('NT$1,299'), { priceAmount: 1299, priceText: '' });
  assert.deepEqual(parseFee('NT$ 980／人'), { priceAmount: 980, priceText: '' });
  assert.deepEqual(parseFee('NT $390~$1200，依作品而定'), { priceAmount: null, priceText: 'NT $390~$1200，依作品而定' });
  assert.deepEqual(parseFee(''), { priceAmount: null, priceText: '' });
  assert.deepEqual([parseMinutes('60 ~ 90 分鐘'), parseMinutes('約 4－5 小時'), parseMinutes('2.5 ~ 3 小時'), parseMinutes('沒寫')], [90, 300, 180, 120]);
});

test('imports courses, sessions from today, seats already taken and photos; running again updates in place', async () => {
  const requested = [];
  const load = async (path) => { requested.push(path); return WEBP; };
  const plan = planOfficialImport(source());
  assert.equal(plan.sessions.length, 3);
  assert.equal(plan.gallery.length, 1);
  await importOfficialSite(plan, load);
  const firstRun = requested.length;
  assert.ok(requested.every((p) => p.startsWith('public/images/')), 'stock photos are never fetched');
  await importOfficialSite(planOfficialImport(source(3)), load);
  assert.equal(requested.length, firstRun, 'images are not uploaded twice');

  const [courses, sessions, shown, site, images] = await withTx(async (tx) => [
    await listCourses(tx), await listSessions(tx, { from: day, to: day }), await publicSessions(tx, { from: day, to: day }), await getSite(tx), await tx.select().from(assets),
  ]);
  assert.equal(images.length, firstRun);
  assert.deepEqual(courses.map((c) => [c.name, c.wish, c.priceAmount, c.tags[0]]), [['鑰匙圈', false, 790, '鉤針編織'], ['杯墊', true, null, '黏土手作']]);
  assert.equal(sessions.length, 3);
  assert.equal(sessions.reduce((n, s) => n + s.reserved, 0), 3, 'seats are counted once, not per session');
  // 8 seats shared by both 15:00 sessions, 3 of them taken.
  assert.deepEqual(shown.filter((s) => s.startTime === '15:00').map((s) => s.left), [5, 5]);
  const open = shown.find((s) => s.kind === 'open');
  assert.deepEqual(open.choices.map((c) => [c.category, c.works.map((w) => w.name)]), [['羊毛氈', []], ['黏土手作', ['杯墊']]]);
  assert.equal(site.value.hero.length, 1);
  assert.equal(site.value.hero[0].link, '/courses/course-abc');
  assert.equal(site.value.team.length, 3);
});

test('a session booked on this site is left alone by a later run', async () => {
  const s = (await withTx((tx) => publicSessions(tx, { from: day, to: day }))).find((x) => x.name === '鑰匙圈');
  await withTx((tx) => bookSession({ tx, userId: null }, BookSession.parse({ sessionId: s.id, people: 1, customer: { name: '新客人', email: 'new@example.test' } })));
  await importOfficialSite(planOfficialImport(source(7)), async () => WEBP);
  const after = (await withTx((tx) => listSessions(tx, { from: day, to: day }))).find((x) => x.id === s.id);
  assert.equal(after.booked, 1);
  assert.equal(after.reserved, 3);
});

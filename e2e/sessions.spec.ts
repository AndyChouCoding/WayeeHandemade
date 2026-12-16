import { expect, test, type Page } from '@playwright/test';
import { E2E } from './env.ts';

/* Class sessions end to end: set up in the admin, booked from the schedule, seen and cancelled by the studio. */

const taipeiDate = (days: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date(Date.now() + days * 86_400_000));
const day = taipeiDate(4);
const mark = Date.now();

async function signIn(page: Page) {
  await page.goto('/admin');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(E2E.ownerEmail);
  await page.getByRole('textbox', { name: '密碼', exact: true }).fill(E2E.ownerPassword);
  await page.getByRole('button', { name: '登入', exact: true }).click();
  await expect(page.getByRole('button', { name: '登出', exact: true })).toBeVisible();
}
async function admin<T = { id: string }>(page: Page, baseURL: string, method: string, path: string, data?: unknown): Promise<T> {
  const response = await page.request.fetch(`/api/admin/${path}`, { method, headers: { 'x-admin-client': 'web', origin: baseURL }, data });
  expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return response.status() === 204 ? (undefined as T) : response.json();
}
async function showMonth(page: Page) {
  // The schedule opens on the month of the next class, which may be before this test's day.
  const heading = `${Number(day.slice(0, 4))} 年 ${Number(day.slice(5, 7))} 月`;
  await expect(page.getByRole('button', { name: '下個月' })).toBeVisible();
  for (let i = 0; i < 3 && !(await page.getByText(heading, { exact: true }).isVisible()); i += 1) await page.getByRole('button', { name: '下個月' }).click();
}

test('a course and session made in the admin are booked from the schedule until full', async ({ page, baseURL }) => {
  const course = `聖誕花圈 ${mark}`;
  await signIn(page);

  await page.getByRole('link', { name: '課程', exact: true }).click();
  await page.getByRole('button', { name: '新增課程' }).click();
  await page.getByRole('textbox', { name: '課程名稱' }).fill(course);
  await page.getByRole('textbox', { name: '網址名稱' }).fill(`wreath-${mark}`);
  // Free text: shown as written, never paid online even though E2E has (mock) LINE Pay on.
  await page.getByRole('textbox', { name: '費用（每人）' }).fill('NT$390~$1200，依作品而定');
  await page.getByRole('textbox', { name: '標籤' }).fill('扭扭棒、新手友善');
  await page.getByRole('switch', { name: '上架（顯示在網站）' }).check();
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(page.getByText(course)).toBeVisible();

  await page.getByRole('link', { name: '場次', exact: true }).click();
  await page.getByRole('button', { name: '新增場次' }).click();
  await page.getByRole('combobox', { name: '課程' }).click();
  await page.getByRole('option', { name: course }).click();
  await page.getByLabel(/^開始/).fill(`${day}T14:00`);
  await page.getByLabel(/^結束/).fill(`${day}T16:00`);
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(page.getByText('已預約 0 人／名額 6')).toBeVisible();

  // A customer, from the home page.
  await page.goto('/');
  await showMonth(page);
  await page.getByRole('button', { name: new RegExp(course) }).click();
  const dialog = page.getByRole('dialog', { name: course });
  await expect(dialog.getByText('NT$390~$1200，依作品而定')).toBeVisible();
  await dialog.getByRole('combobox', { name: '人數' }).click();
  await page.getByRole('option', { name: '4 人' }).click();
  await dialog.getByRole('textbox', { name: '姓名' }).fill(`小雨 ${mark}`);
  await dialog.getByRole('textbox', { name: 'Email' }).fill(`rain-${mark}@example.test`);
  await dialog.getByRole('textbox', { name: 'LINE 暱稱（選填）' }).fill('雨雨');
  await dialog.getByRole('button', { name: '送出預約' }).click();
  const done = page.getByRole('dialog', { name: '預約成功' });
  await expect(done.getByText('人數：4 人')).toBeVisible();
  const token = await done.getByRole('textbox', { name: '預約管理碼' }).inputValue();
  expect(token).toHaveLength(43);
  expect(page.url()).not.toContain(token);
  await done.getByRole('button', { name: '關閉' }).click();
  await expect(page.getByRole('button', { name: new RegExp(`${course}.*剩 2 位`) })).toBeVisible();

  // Seats go while another customer is filling in the form: told so, and shown as full.
  await page.goto(`/courses/wreath-${mark}`);
  await page.getByRole('button', { name: /^預約 / }).click();
  const second = page.getByRole('dialog', { name: course });
  await second.getByRole('textbox', { name: '姓名' }).fill('晚到的客人');
  await second.getByRole('textbox', { name: 'Email' }).fill(`late-${mark}@example.test`);
  const [session] = (await (await page.request.get(`/api/booking/sessions?from=${day}&to=${day}`)).json() as { id: string; name: string }[]).filter((s) => s.name === course);
  const other = await page.request.post('/api/booking/sessions/book', { headers: { origin: baseURL! }, data: { sessionId: session!.id, people: 2, customer: { name: '先到', email: `first-${mark}@example.test` } } });
  expect(other.status()).toBe(201);
  await second.getByRole('button', { name: '送出預約' }).click();
  await expect(second.getByText(/座位剛剛被預約/)).toBeVisible();
  await expect(second.getByRole('link', { name: '用 LINE 詢問' })).toBeVisible();

  // The studio sees both, then cancels the session; the customer's code shows it.
  await page.goto('/admin#/sessions');
  await page.getByLabel('月份').fill(day.slice(0, 7));
  await page.getByRole('button', { name: new RegExp(`^名單 ${course}`) }).click();
  await expect(page.getByText(`小雨 ${mark}・4 人`)).toBeVisible();
  await expect(page.getByText(/LINE：雨雨/)).toBeVisible();
  await page.getByRole('button', { name: '取消場次', exact: true }).click();
  await page.getByRole('dialog', { name: '確定要取消場次？' }).getByRole('button', { name: '取消場次' }).click();
  await expect(page.getByText('已取消', { exact: true })).toBeVisible();
  await page.goto('/booking/manage');
  await page.getByRole('textbox', { name: '預約管理碼', exact: true }).fill(token);
  await page.getByRole('button', { name: '查詢預約' }).click();
  await expect(page.getByText('預約狀態：已取消', { exact: true })).toBeVisible();
  await page.goto('/');
  await showMonth(page);
  await expect(page.getByRole('button', { name: new RegExp(course) })).toHaveCount(0);
});

test('open sessions ask for a time and a piece; phones get the list and no sideways scrolling', async ({ page, baseURL }) => {
  await signIn(page);
  const piece = await admin(page, baseURL!, 'POST', 'courses', { slug: `coaster-${mark}`, name: `杯墊 ${mark}`, priceText: '現場報價', published: true });
  await admin(page, baseURL!, 'POST', 'sessions', { kind: 'open', title: `自由選 ${mark}`, start: `${day}T10:00`, end: `${day}T13:00`, choices: [{ category: '曼陀羅點點畫', courseIds: [piece.id] }, { category: '羊毛氈', courseIds: [] }] });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/', '/courses', `/courses/coaster-${mark}`, '/works', '/team', '/booking', '/booking/manage', '/privacy']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBe(0);
    // Visitors never see a way into the admin, even while the studio is signed in.
    await expect(page.locator('a[href*="/admin"]'), path).toHaveCount(0);
    await expect(page.getByText('商家後台'), path).toHaveCount(0);
  }
  await page.goto('/booking');
  await showMonth(page);
  await expect(page.getByRole('region', { name: '月曆' })).toBeHidden();
  // By keyboard.
  await page.getByRole('button', { name: new RegExp(`自由選 ${mark}`) }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: `自由選 ${mark}` });
  await expect(dialog.getByRole('button', { name: '送出預約' })).toBeDisabled();
  await dialog.getByRole('combobox', { name: /^時段/ }).click();
  await page.getByRole('option', { name: /^10:30–12:00/ }).click();
  await dialog.getByRole('radio', { name: '曼陀羅點點畫' }).check();
  await expect(dialog.getByText('現場報價')).toBeVisible();
  await dialog.getByRole('textbox', { name: '姓名' }).fill('手機客人');
  await dialog.getByRole('textbox', { name: 'Email' }).fill(`phone-${mark}@example.test`);
  await dialog.getByRole('button', { name: '送出預約' }).click();
  await expect(page.getByRole('dialog', { name: '預約成功' }).getByText(`自由選 ${mark}｜杯墊 ${mark}`)).toBeVisible();
});

test('site content edited in the admin reaches the home page; slides can be paused', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: '網站內容', exact: true }).click();
  for (const title of ['第一張', '第二張']) {
    await page.getByRole('button', { name: '新增輪播' }).click();
    await page.getByRole('group', { name: /^輪播 \d$/ }).last().getByRole('textbox', { name: '標題' }).fill(`${title} ${mark}`);
  }
  await page.getByRole('textbox', { name: '線上商城' }).fill('javascript:alert(1)');
  await expect(page.getByText('網址須以 https:// 開頭')).toBeVisible();
  await expect(page.getByRole('button', { name: '儲存並更新網站' })).toBeDisabled();
  await page.getByRole('textbox', { name: '線上商城' }).fill('https://shop.example.test/');
  await page.getByRole('button', { name: '儲存並更新網站' }).click();
  await expect(page.getByText('已更新網站')).toBeVisible();

  await page.goto('/');
  await expect(page.getByRole('heading', { name: `第一張 ${mark}` })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '主選單' }).getByRole('link', { name: /線上商城/ })).toHaveAttribute('href', 'https://shop.example.test/');
  await page.getByRole('button', { name: '暫停輪播' }).click();
  await page.mouse.move(5, 700);
  await page.waitForTimeout(6500);
  await expect(page.getByRole('heading', { name: `第一張 ${mark}` })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`^第 2 張`) }).click();
  await expect(page.getByRole('heading', { name: `第二張 ${mark}` })).toBeVisible();
});

test('photo wall filters by craft, also from a link, and enlarges a photo', async ({ page, baseURL }) => {
  await signIn(page);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const ids: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    const upload = await page.request.post('/api/admin/content/images', { headers: { 'x-admin-client': 'web', origin: baseURL! }, multipart: { file: { name: 'dot.png', mimeType: 'image/png', buffer: png } } });
    ids.push((await upload.json()).id);
  }
  const site = await admin<{ value: Record<string, unknown>; updatedAt: string | null }>(page, baseURL!, 'GET', 'site');
  await admin(page, baseURL!, 'PUT', 'site', { updatedAt: site.updatedAt, value: {
    ...site.value, tagGroups: [{ name: '手作項目', tags: ['羊毛氈', '肌理畫', '沒有照片'] }],
    gallery: [{ imageId: ids[0], tags: ['羊毛氈'] }, { imageId: ids[1], tags: ['羊毛氈'] }, { imageId: ids[2], tags: ['肌理畫'] }],
  } });
  await page.goto('/works?tag=' + encodeURIComponent('肌理畫'));
  await expect(page.getByText('共 1 張')).toBeVisible();
  await expect(page.getByRole('button', { name: '沒有照片' })).toHaveCount(0);
  await page.getByRole('button', { name: '羊毛氈', exact: true }).click();
  await expect(page.getByText('共 2 張')).toBeVisible();
  await page.getByRole('button', { name: /^放大/ }).first().click();
  await expect(page.getByRole('dialog', { name: '照片' }).getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '照片' })).toHaveCount(0);
});

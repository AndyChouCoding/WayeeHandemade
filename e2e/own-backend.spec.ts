import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { E2E } from './env.ts';

/*
 * Full flow against the site's own backend (no AndyStudio): admin sign-in and setup, a real storefront
 * booking with its email, admin cancellation, customer lookup, email recovery, content publishing,
 * image upload and sign-out. Requires `npm run db:up` (Postgres + Mailpit).
 */

const taipeiDate = (days: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date(Date.now() + days * 86_400_000));
const adminHeaders = (baseURL: string) => ({ 'x-admin-client': 'web', origin: baseURL });

async function waitForMail(to: string, subject: RegExp): Promise<string> {
  for (let i = 0; i < 40; i += 1) {
    const search = await fetch(`${E2E.mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`).then((r) => r.json()) as { messages: { ID: string; Subject: string }[] };
    const hit = search.messages.find((m) => subject.test(m.Subject));
    if (hit) return (await fetch(`${E2E.mailpit}/api/v1/message/${hit.ID}`).then((r) => r.json()) as { Text: string }).Text;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email to ${to} matching ${subject}`);
}

async function signIn(page: Page) {
  await page.goto('/admin');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(E2E.ownerEmail);
  await page.getByRole('textbox', { name: '密碼', exact: true }).fill(E2E.ownerPassword);
  await page.getByRole('button', { name: '登入', exact: true }).click();
  await expect(page.getByRole('button', { name: '登出', exact: true })).toBeVisible();
}

async function adminApi(request: APIRequestContext, baseURL: string, method: string, path: string, data?: unknown) {
  const response = await request.fetch(`/api/admin/${path}`, { method, headers: adminHeaders(baseURL), data });
  expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return response.status() === 204 ? undefined : response.json();
}

test('own backend: admin setup, booking with email, cancellation, recovery, content and sign-out', async ({ page, context, baseURL }) => {
  const base = baseURL!;
  const date = taipeiDate(3);
  const customer = `整體驗收-${Date.now()}`;
  const email = `guest-${Date.now()}@example.test`;

  // Admin sign-in: HttpOnly, SameSite=Strict session cookie that survives a reload.
  await signIn(page);
  const cookie = (await context.cookies()).find((c) => c.name === 'wayee_admin');
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe('Strict');
  await page.reload();
  await expect(page.getByRole('button', { name: '登出', exact: true })).toBeVisible();

  // Catalog through the admin API (same cookie), then visible in the admin UI.
  // Free: priced services go through LINE Pay first (mock in E2E), covered by payment.spec.ts.
  const service = await adminApi(page.request, base, 'POST', 'services', { name: '羊毛氈體驗（驗收）', durationMin: 60, priceAmount: 0 });
  const staff = await adminApi(page.request, base, 'POST', 'staff', { displayName: '驗收老師', serviceIds: [service.id] });
  await adminApi(page.request, base, 'PUT', `staff/${staff.id}/working-hours`, { hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '09:00', end: '18:00' })) });
  await page.getByRole('link', { name: '服務', exact: true }).click();
  await expect(page.getByText('羊毛氈體驗（驗收）').first()).toBeVisible();

  // The service photo uploaded in the admin replaces the placeholder on the booking page.
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');
  const photo = await page.request.post(`/api/admin/services/${service.id}/image`, { headers: adminHeaders(base), multipart: { file: { name: 'felt.jpg', mimeType: 'image/jpeg', buffer: jpeg } } });
  expect(photo.status()).toBe(201);
  await page.goto('/booking');
  const servicePhoto = page.getByRole('img', { name: '羊毛氈體驗（驗收）' });
  await expect(servicePhoto).toBeVisible();
  // Wait for the bytes, not just the element: a cold dev server compiles /api/media on first use.
  await expect.poll(() => servicePhoto.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

  // Storefront booking against the real API, with the confirmation email carrying the code.
  await page.goto('/booking');
  await page.getByRole('combobox', { name: '預約項目' }).selectOption({ label: '羊毛氈體驗（驗收）' });
  await page.getByRole('textbox', { name: '姓名', exact: true }).fill(customer);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel(/^預約日期/).fill(date);
  const times = page.getByRole('combobox', { name: '可預約時段' });
  await expect(times).toBeEnabled();
  await times.selectOption({ index: 1 });
  await page.getByRole('button', { name: '送出預約', exact: true }).click();
  const code = page.getByRole('textbox', { name: '預約管理碼', exact: true });
  await expect(code).toBeVisible();
  const token = await code.inputValue();
  expect(token).toHaveLength(43);
  expect(await waitForMail(email, /預約已確認/)).toContain(token);

  // The admin sees it in the calendar and cancels it.
  await page.goto('/admin#/calendar');
  // The calendar starts on "today" once the studio time zone loads; set the date after that.
  const dateField = page.getByLabel('日期', { exact: true });
  await expect(async () => {
    await dateField.fill(date);
    await expect(dateField).toHaveValue(date, { timeout: 1000 });
  }).toPass();
  await page.getByRole('button', { name: new RegExp(customer) }).click();
  await page.getByRole('button', { name: '取消預約', exact: true }).click();
  await page.getByRole('dialog', { name: '確定要取消預約？' }).getByRole('button', { name: '取消預約', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('已取消', { exact: true })).toBeVisible();
  expect(await waitForMail(email, /預約已取消/)).toContain('您的預約已取消');

  // The customer's lookup shows the cancellation.
  await page.goto('/booking/manage');
  await page.getByRole('textbox', { name: '預約管理碼', exact: true }).fill(token);
  await page.getByRole('button', { name: '查詢預約' }).click();
  await expect(page.getByText('預約狀態：已取消', { exact: true })).toBeVisible();

  // Recovery by emailed code (public API + real SMTP to Mailpit).
  const availability = await (await page.request.get(`/api/booking/availability?serviceId=${service.id}&from=${date}&to=${date}`)).json();
  const booked = await page.request.post('/api/booking/bookings', { headers: { origin: base }, data: { serviceId: service.id, start: availability.slots[2].start, customer: { name: customer, email } } });
  expect(booked.status()).toBe(201);
  const challenge = await (await page.request.post('/api/booking/recovery/request', { headers: { origin: base }, data: { name: customer, contactType: 'email', contact: email } })).json();
  const otp = /驗證碼：(\d{6})/.exec(await waitForMail(email, /預約查詢驗證碼/))![1];
  const verified = await page.request.post('/api/booking/recovery/verify', { headers: { origin: base }, data: { challengeId: challenge.challengeId, code: otp } });
  expect(verified.status()).toBe(200);
  expect((await verified.json()).bookings.map((b: { status: string }) => b.status)).toContain('confirmed');

  // Content: drafts stay hidden; published posts and uploaded images reach the storefront.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const upload = await page.request.post('/api/admin/content/images', { headers: adminHeaders(base), multipart: { file: { name: 'dot.png', mimeType: 'image/png', buffer: png } } });
  expect(upload.status()).toBe(201);
  const image = await upload.json();
  expect((await page.request.get(image.url)).status()).toBe(200);
  const post = await adminApi(page.request, base, 'POST', 'content/posts', { title: '雨天的羊毛氈', slug: 'rainy-felt', excerpt: '驗收文章', body: '慢慢作。', imageIds: [image.id] });
  await page.goto('/journal');
  await expect(page.getByText('雨天的羊毛氈')).toHaveCount(0);
  await adminApi(page.request, base, 'PUT', `content/posts/${post.id}/status`, { status: 'published' });
  await page.goto('/journal/rainy-felt');
  await expect(page.getByRole('heading', { name: '雨天的羊毛氈' })).toBeVisible();

  // Sign-out ends the session everywhere it is used.
  await page.goto('/admin');
  await page.getByRole('button', { name: '登出', exact: true }).click();
  await expect(page.getByRole('button', { name: '登入', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: '登入', exact: true })).toBeVisible();
  expect((await page.request.get('/api/admin/auth/me', { headers: adminHeaders(base) })).status()).toBe(401);
});

test('admin password reset by email link', async ({ page }) => {
  await page.goto('/admin');
  await page.getByRole('button', { name: '忘記密碼？' }).click();
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(E2E.ownerEmail);
  await page.getByRole('button', { name: '寄送重設連結' }).click();
  await expect(page.getByText(/已寄出重設密碼的連結/)).toBeVisible();
  const link = /(http\S+\/admin\/reset-password#token=[A-Za-z0-9_-]{43})/.exec(await waitForMail(E2E.ownerEmail, /重設後台密碼/))![1];
  await page.goto(link);
  // The token leaves the address bar as soon as the page reads it.
  const newPassword = page.getByRole('textbox', { name: '新密碼', exact: true });
  await expect(newPassword).toBeVisible();
  expect(page.url()).not.toContain('token');
  await newPassword.fill(E2E.ownerPassword);
  await page.getByRole('textbox', { name: '再輸入一次', exact: true }).fill(E2E.ownerPassword);
  await page.getByRole('button', { name: '更新密碼' }).click();
  await page.getByRole('button', { name: '前往登入' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await signIn(page);
});

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { E2E } from './env.ts';

/*
 * LINE Pay booking payment end to end, against the own backend with the mock LINE Pay
 * (LINE_PAY_ENV=mock in playwright.config.ts): pay, see the code once, cancel, refund in the admin;
 * and a payment cancelled on LINE Pay that releases its time. Requires `npm run db:up`.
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

async function bookAndGoToLinePay(page: Page, serviceId: string, date: string, customer: string, email: string, slot: number) {
  await page.goto(`/booking?service=${serviceId}`);
  await expect(page.getByText(/此服務須以 LINE Pay 全額付款/)).toBeVisible();
  await page.getByRole('textbox', { name: '姓名', exact: true }).fill(customer);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel(/^預約日期/).fill(date);
  const times = page.getByRole('combobox', { name: '可預約時段' });
  await expect(times).toBeEnabled();
  await times.selectOption({ index: slot });
  const chosen = await times.inputValue();
  await page.getByRole('button', { name: '送出並前往 LINE Pay 付款', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'LINE Pay（模擬）' })).toBeVisible();
  await expect(page.getByText('金額：NT$1200')).toBeVisible();
  return chosen.split('|')[0]!;
}

test('LINE Pay: pay, code shown once paid, cancel, refund in the admin; a cancelled payment releases its time', async ({ page, baseURL }) => {
  const base = baseURL!;
  const date = taipeiDate(4);
  const stamp = Date.now();
  const email = `payer-${stamp}@example.test`;

  await signIn(page);
  const service = await adminApi(page.request, base, 'POST', 'services', { name: '陶藝體驗（付款驗收）', durationMin: 60, priceAmount: 1200 });
  const staff = await adminApi(page.request, base, 'POST', 'staff', { displayName: '付款驗收老師', serviceIds: [service.id] });
  await adminApi(page.request, base, 'PUT', `staff/${staff.id}/working-hours`, { hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '09:00', end: '18:00' })) });

  // Pay on (mock) LINE Pay; back on the site, this browser sees the code.
  await bookAndGoToLinePay(page, service.id, date, `付款顧客-${stamp}`, email, 1);
  await page.getByRole('link', { name: '確認付款' }).click();
  await expect(page).toHaveURL(/\/booking\/payment\?order=WY/);
  await expect(page.getByText('付款完成，預約成功。')).toBeVisible();
  await expect(page.getByText('付款狀態：已以 LINE Pay 付款')).toBeVisible();
  const code = page.getByRole('textbox', { name: '預約管理碼', exact: true });
  const token = await code.inputValue();
  expect(token).toHaveLength(43);
  expect(page.url()).not.toContain(token);
  expect(await waitForMail(email, /預約已確認/)).toContain(token);

  // The customer cancels; a paid booking warns that the studio handles the refund.
  await page.goto('/booking/manage');
  await page.getByRole('textbox', { name: '預約管理碼', exact: true }).fill(token);
  await page.getByRole('button', { name: '查詢預約' }).click();
  await page.getByRole('button', { name: '取消預約', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '確定要取消預約？' });
  await expect(dialog.getByText(/已以 LINE Pay 付款/)).toBeVisible();
  await dialog.getByRole('button', { name: '確定取消' }).click();
  await expect(page.getByText('預約已取消。')).toBeVisible();

  // The admin overview lists it; a partial refund, then no further refund.
  await page.goto('/admin');
  await expect(page.getByText('待處理退款（1）')).toBeVisible();
  await page.getByRole('button', { name: '開啟', exact: true }).click();
  const panel = page.getByLabel('線上付款');
  await expect(panel.getByText('已付款', { exact: true })).toBeVisible();
  await panel.getByRole('spinbutton', { name: /退款金額/ }).fill('500');
  await panel.getByRole('textbox', { name: '原因（選填）' }).fill('驗收部分退款');
  await panel.getByRole('button', { name: '透過 LINE Pay 退款' }).click();
  await page.getByRole('dialog', { name: /確定透過 LINE Pay 退款/ }).getByRole('button', { name: '退款', exact: true }).click();
  await expect(panel.getByText(/退款 \S*500（驗收部分退款）/)).toBeVisible();
  await panel.getByRole('button', { name: '不再退款' }).click();
  await page.getByRole('dialog', { name: '確定不再退款？' }).getByRole('button', { name: '不再退款', exact: true }).click();
  await expect(panel.getByText(/已標記不再退款/)).toBeVisible();
  await page.getByRole('button', { name: '關閉詳情' }).click();
  await expect(page.getByText(/待處理退款/)).toHaveCount(0);

  // Cancelling on LINE Pay: no booking, and the time is offered again.
  const start = await bookAndGoToLinePay(page, service.id, date, `放棄付款-${stamp}`, `quit-${stamp}@example.test`, 2);
  await page.getByRole('link', { name: '取消付款' }).click();
  await expect(page.getByText(/付款已取消，預約未成立/)).toBeVisible();
  const availability = await (await page.request.get(`/api/booking/availability?serviceId=${service.id}&from=${date}&to=${date}`)).json() as { slots: { start: string }[] };
  expect(availability.slots.map((s) => s.start)).toContain(start);
});

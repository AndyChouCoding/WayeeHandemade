import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { HttpLinePayClient, parseLinePayJson, signature } from '../src/server/payments/linepay.ts';
import { isPaymentPage, readReceiptCookie } from '../src/server/payments/service.ts';
import { linePayConfig } from '../src/server/payments/config.ts';

const SECRET = 'channel-secret';

/** A fetch that records the request and answers `body` (a string, to keep 19-digit numbers raw). */
function fakeFetch(body, status = 200) {
  const seen = [];
  const impl = async (url, init) => {
    seen.push({ url, init });
    if (body instanceof Error) throw body;
    return new Response(body, { status, headers: { 'content-type': 'application/json' } });
  };
  return { impl, seen };
}

test('signature is Base64 HMAC-SHA256 of secret + path + body + nonce (LINE Pay v3)', () => {
  const expected = createHmac('sha256', SECRET).update(`${SECRET}/v3/payments/request{"a":1}nonce-1`).digest('base64');
  assert.equal(signature(SECRET, '/v3/payments/request', '{"a":1}', 'nonce-1'), expected);
});

test('19-digit transaction ids survive JSON parsing as exact strings', () => {
  const parsed = parseLinePayJson('{"returnCode":"0000","info":{"transactionId":2023010112345678910,"list":[2023010112345678911, 12]}}');
  assert.equal(parsed.info.transactionId, '2023010112345678910');
  assert.deepEqual(parsed.info.list, ['2023010112345678911', 12]);
  assert.equal(JSON.parse('{"t":2023010112345678910}').t === 2023010112345678910, true, 'plain JSON.parse rounds');
  assert.notEqual(String(JSON.parse('{"t":2023010112345678910}').t), '2023010112345678910');
});

test('request: signed headers, body, sandbox host; answer read without losing digits', async () => {
  const { impl, seen } = fakeFetch('{"returnCode":"0000","returnMessage":"Success.","info":{"paymentUrl":{"web":"https://sandbox-web-pay.line.me/web/payment/wait?transactionReserveId=x","app":"line://pay"},"transactionId":2026121012345678901,"paymentAccessToken":"187568751124"}}');
  const client = new HttpLinePayClient('1234567890', SECRET, 'sandbox', impl);
  const result = await client.request({ orderId: 'WYorder000000000001', amount: 800, currency: 'TWD', packageName: '微雨漫作', productName: '羊毛氈', confirmUrl: 'https://s/c', cancelUrl: 'https://s/x' });
  assert.deepEqual(result, { outcome: 'ok', info: { transactionId: '2026121012345678901', paymentUrl: 'https://sandbox-web-pay.line.me/web/payment/wait?transactionReserveId=x' } });
  const { url, init } = seen[0];
  assert.equal(url, 'https://sandbox-api-pay.line.me/v3/payments/request');
  assert.equal(init.headers['X-LINE-ChannelId'], '1234567890');
  const nonce = init.headers['X-LINE-Authorization-Nonce'];
  assert.equal(init.headers['X-LINE-Authorization'], signature(SECRET, '/v3/payments/request', init.body, nonce));
  const body = JSON.parse(init.body);
  assert.equal(body.amount, 800);
  assert.equal(body.packages[0].amount, 800);
  assert.equal(body.packages[0].products[0].price * body.packages[0].products[0].quantity, 800);
  assert.deepEqual(body.redirectUrls, { confirmUrl: 'https://s/c', cancelUrl: 'https://s/x' });
});

test('answers map to ok / declined / unknown', async () => {
  const client = (body, status) => new HttpLinePayClient('1', SECRET, 'production', fakeFetch(body, status).impl);
  assert.deepEqual(await client('{"returnCode":"1172","returnMessage":"Existing same orderId."}').confirm('1', 800, 'TWD'), { outcome: 'declined', code: '1172', message: 'Existing same orderId.' });
  assert.equal((await client('{"returnCode":"9000","returnMessage":"Internal error."}').confirm('1', 800, 'TWD')).outcome, 'unknown');
  assert.equal((await client('{"returnCode":"1900"}').refund('1', 10)).outcome, 'unknown');
  assert.equal((await client(new Error('timeout')).confirm('1', 800, 'TWD')).outcome, 'unknown');
  assert.equal((await client('<html>bad gateway</html>', 502).confirm('1', 800, 'TWD')).outcome, 'unknown');
  assert.deepEqual(await client('{"resultCode":1104,"statusMessage":"merchant not found"}').confirm('1', 800, 'TWD'), { outcome: 'declined', code: '1104', message: 'merchant not found' });
  assert.deepEqual(await client('{"returnCode":"0123","returnMessage":"Success."}').check('1'), { outcome: 'ok', info: { state: 'completed' } });
  assert.deepEqual(await client('{"returnCode":"0110"}').check('1'), { outcome: 'ok', info: { state: 'authorized' } });
  assert.deepEqual(await client('{"returnCode":"0000","info":{"refundTransactionId":2026121012345678999}}').refund('1', 10), { outcome: 'ok', info: { refundTransactionId: '2026121012345678999' } });
});

test('check signs the path with an empty query string; production host', async () => {
  const { impl, seen } = fakeFetch('{"returnCode":"0000"}');
  await new HttpLinePayClient('1', SECRET, 'production', impl).check('2026121012345678901');
  const { url, init } = seen[0];
  assert.equal(url, 'https://api-pay.line.me/v3/payments/requests/2026121012345678901/check');
  assert.equal(init.method, 'GET');
  assert.equal(init.body, undefined);
  assert.equal(init.headers['X-LINE-Authorization'], signature(SECRET, '/v3/payments/requests/2026121012345678901/check', '', init.headers['X-LINE-Authorization-Nonce']));
});

test('only LINE Pay pages (or the local mock) are followed', () => {
  assert.equal(isPaymentPage('https://sandbox-web-pay.line.me/web/payment/wait?x=1', 'https://wayee.example'), true);
  assert.equal(isPaymentPage('https://web-pay.line.me/web/payment/wait', 'https://wayee.example'), true);
  assert.equal(isPaymentPage('https://evil.example/line.me', 'https://wayee.example'), false);
  assert.equal(isPaymentPage('http://web-pay.line.me/', 'https://wayee.example'), false);
  assert.equal(isPaymentPage('https://wayee.example/api/booking/payment/linepay/mock?transactionId=1', 'https://wayee.example'), true);
  assert.equal(isPaymentPage('https://other.example/api/booking/payment/linepay/mock', 'https://wayee.example'), false);
});

test('receipt cookie parsing', () => {
  const req = (cookie) => new Request('https://s/', { headers: { cookie } });
  assert.deepEqual(readReceiptCookie(req('a=1; wayee_payment=WYabcdefghijklmnop~v1.aa==.bb.cc')), { orderId: 'WYabcdefghijklmnop', sealed: 'v1.aa==.bb.cc' });
  assert.equal(readReceiptCookie(req('wayee_payment=short~x')), undefined);
  assert.equal(readReceiptCookie(req('other=1')), undefined);
});

test('configuration: off without credentials, 503 when half set, mock refused in production', () => {
  const key = 'c'.repeat(64);
  assert.equal(linePayConfig({}), null);
  assert.throws(() => linePayConfig({ LINE_PAY_CHANNEL_ID: '1' }), { code: 'PAYMENT_NOT_CONFIGURED' });
  assert.throws(() => linePayConfig({ LINE_PAY_CHANNEL_ID: '1', LINE_PAY_CHANNEL_SECRET: 's', SITE_URL: 'https://wayee.example' }), { code: 'PAYMENT_NOT_CONFIGURED' }, 'needs MANAGE_TOKEN_KEY');
  assert.throws(() => linePayConfig({ LINE_PAY_CHANNEL_ID: '1', LINE_PAY_CHANNEL_SECRET: 's', MANAGE_TOKEN_KEY: key, SITE_URL: 'http://wayee.example' }), { code: 'PAYMENT_NOT_CONFIGURED' }, 'https origin');
  assert.throws(() => linePayConfig({ LINE_PAY_CHANNEL_ID: '1', LINE_PAY_CHANNEL_SECRET: 's', MANAGE_TOKEN_KEY: key, SITE_URL: 'https://wayee.example', LINE_PAY_ENV: 'live' }), { code: 'PAYMENT_NOT_CONFIGURED' });
  const ok = linePayConfig({ LINE_PAY_CHANNEL_ID: '1', LINE_PAY_CHANNEL_SECRET: 's', MANAGE_TOKEN_KEY: key, SITE_URL: 'https://wayee.example/' });
  assert.equal(ok.siteUrl, 'https://wayee.example');
  assert.throws(() => linePayConfig({ LINE_PAY_ENV: 'mock', NODE_ENV: 'production', MANAGE_TOKEN_KEY: key, SITE_URL: 'https://wayee.example' }), { code: 'PAYMENT_NOT_CONFIGURED' });
  assert.ok(linePayConfig({ LINE_PAY_ENV: 'mock', NODE_ENV: 'development', MANAGE_TOKEN_KEY: key, SITE_URL: 'http://127.0.0.1:3001' }));
});

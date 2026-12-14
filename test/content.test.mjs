import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productView } from '../src/lib/content.ts';
import { inlineMarkdown } from '../src/lib/markdown.ts';
test('Markdown exposes only http(s) links and never emits HTML nodes', () => {
  const parts = inlineMarkdown('**重要** [安全](https://example.test/) <script>alert(1)</script> [危險](javascript:alert)');
  assert.equal(parts.find((p) => p.type === 'strong').text, '重要');
  assert.equal(parts.filter((p) => p.type === 'link').length, 1);
  assert.ok(parts.some((p) => p.type === 'text' && p.text.includes('<script>')));
  for (const href of ['javascript:alert', 'data:text/html,test', '//evil.test', '/admin']) assert.equal(inlineMarkdown(`[test](${href})`)[0].type, 'text');
});
test('product prices follow platform integer TWD/JPY and USD cents', () => {
  const entry = { slug: 'cup', title: 'Cup', category: '', dimensions: '', material: '', images: [] };
  assert.match(productView({ ...entry, priceAmount: 1200, currency: 'TWD' }).price, /1,200/);
  assert.match(productView({ ...entry, priceAmount: 1999, currency: 'USD' }).price, /19.99/);
  assert.match(productView({ ...entry, priceAmount: 500, currency: 'JPY' }).price, /500/);
});

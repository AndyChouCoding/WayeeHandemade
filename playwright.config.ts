import { defineConfig } from '@playwright/test';
import { E2E } from './e2e/env.ts';

const port = process.env.E2E_PORT ?? '3001';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e', fullyParallel: false, workers: 1, timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL, channel: 'chrome', trace: 'off', screenshot: 'off' },
  webServer: {
    command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/booking`, timeout: 120_000, reuseExistingServer: process.env.E2E_REUSE_SERVER === '1',
    env: {
      DATABASE_URL: E2E.databaseUrl,
      SMTP_URL: E2E.smtpUrl,
      MAIL_FROM: '微雨漫作 E2E <no-reply@e2e.test>',
      MANAGE_TOKEN_KEY: 'b'.repeat(64),
      SITE_URL: baseURL,
      COOKIE_SECURE: 'false',
      LOCAL_UPLOAD_DIR: '.data/e2e-uploads',
      // In-process mock LINE Pay (development only): priced bookings go through its payment page.
      LINE_PAY_ENV: 'mock',
    },
  },
});

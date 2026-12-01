import { AppRouterCacheProvider } from '@mui/material-nextjs/v16-appRouter';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { cormorant, notoSans, notoSerif } from '@/theme/fonts';

export const metadata: Metadata = {
  title: { default: '微雨漫作｜wayee handmade', template: '%s｜微雨漫作' },
  description: '微雨漫作 wayee handmade — 手作工作室與小舖。雨落時，慢慢作。',
  icons: { icon: '/images/logo.jpg' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-Hant" className={`${notoSans.variable} ${notoSerif.variable} ${cormorant.variable}`}>
      <body>
        <AppRouterCacheProvider>{children}</AppRouterCacheProvider>
      </body>
    </html>
  );
}

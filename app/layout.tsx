import type { Metadata } from 'next';
import './globals.css';
import './ukiyoe.css';
import { ThemeProvider } from '@/components/ThemeProvider';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { SITE_URL } from '@/lib/site';
import TraditionalChinese from '@/components/TraditionalChinese';

export const metadata: Metadata = {
  title: '紫微命盤 · 倪海廈正宗紫微斗數',
  description: '基於倪海廈正宗紫微斗數體系，AI 深度解讀您的命盤格局、大限流年、感情事業財富健康全方位解析',
  keywords: '紫微斗數, 倪海廈, 紫微斗數全集, 紫微斗數全書, 骨髓賦, 命盤, 命理, 14主星, 12宮位',
  metadataBase: new URL(SITE_URL),
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: '紫微命盤 · 倪海廈正宗紫微斗數',
    description: '基於倪海廈正宗紫微斗數體系，AI 深度解讀您的命盤格局、大限流年、感情事業財富健康全方位解析',
    url: SITE_URL,
    siteName: '紫微研究',
    locale: 'zh_TW',
    type: 'website',
  },
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_VERIFICATION || undefined,
    other: {
      'msvalidate.01': process.env.NEXT_PUBLIC_BING_VERIFICATION || '808FFC6023A2C359B375DD860FEDA856',
      'baidu-site-verification': process.env.NEXT_PUBLIC_BAIDU_VERIFICATION || '',
      '360-site-verification': process.env.NEXT_PUBLIC_360_VERIFICATION || '',
    },
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant-TW" suppressHydrationWarning>
      <head>
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/yuji-boku@5.3.1/400.css" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/lxgw-wenkai-tc@5.3.1/400.css" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/lxgw-wenkai-tc@5.3.1/700.css" />
        <script dangerouslySetInnerHTML={{ __html: `(function(){document.documentElement.setAttribute('data-theme','light');try{localStorage.setItem('ziwei-theme','light');}catch(e){}})();` }} />
      </head>
      <body className="min-h-screen">
        <ThemeProvider>
          {children}
        </ThemeProvider>
        <Analytics />
        <SpeedInsights />
        <TraditionalChinese />
      </body>
    </html>
  );
}

import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { THEME_INIT_SCRIPT } from '@/components/ThemeToggle';

const geistSans = localFont({
  src: './fonts/GeistVF.woff',
  variable: '--font-geist-sans',
  weight: '100 900',
});
const geistMono = localFont({
  src: './fonts/GeistMonoVF.woff',
  variable: '--font-geist-mono',
  weight: '100 900',
});

export const metadata: Metadata = {
  title: 'Money Map - Transfer Cost Comparison',
  description:
    'Compare money transfer costs across traditional banking, digital wallets, remittance services, and cryptocurrency. An educational tool by MIT DCI.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: THEME_INIT_SCRIPT sets data-theme on <html>
    // before React hydrates, so the server markup deliberately differs.
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen`}
        style={{ background: 'var(--background)' }}
      >
        {children}
      </body>
    </html>
  );
}

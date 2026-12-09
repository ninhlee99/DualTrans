import type { Metadata, Viewport } from 'next';
import { Be_Vietnam_Pro, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin', 'vietnamese'],
  weight: ['600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600'],
  variable: '--font-sans',
  display: 'swap',
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'CabinPair — Phiên dịch Cabin Tai nghe Kép',
  description:
    'Ứng dụng phiên dịch cabin đồng thời dùng điện thoại làm trung tâm và tai nghe Bluetooth tách kênh trái/phải theo thời gian thực với Gemini Live API.',
  openGraph: {
    title: 'CabinPair — Phiên dịch Cabin Tai nghe Kép',
    description:
      'Ứng dụng phiên dịch cabin đồng thời dùng điện thoại làm trung tâm và tai nghe Bluetooth tách kênh trái/phải theo thời gian thực với Gemini Live API.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CabinPair — Phiên dịch Cabin Tai nghe Kép',
    description:
      'Ứng dụng phiên dịch cabin đồng thời dùng điện thoại làm trung tâm và tai nghe Bluetooth tách kênh trái/phải theo thời gian thực với Gemini Live API.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#F6F7F9',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="vi"
      className={`${plusJakarta.variable} ${beVietnamPro.variable} ${jetBrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#F6F7F9] font-sans text-[#11161D] antialiased selection:bg-[#1D5BFF]/15 selection:text-[#11161D]"
      >
        {children}
      </body>
    </html>
  );
}

import type { Metadata } from 'next';
import { Inter, Questrial, Source_Serif_4 } from 'next/font/google';
import './globals.css';

const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
// stand-in for Century Gothic on devices that do not have it installed
const gothic = Questrial({ subsets: ['latin'], variable: '--font-gothic', display: 'swap', weight: '400' });
const serif = Source_Serif_4({ subsets: ['latin'], variable: '--font-serif', display: 'swap', weight: ['400', '600'] });

export const metadata: Metadata = {
  title: 'SEO reports',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} ${gothic.variable}`}>
      <body>{children}</body>
    </html>
  );
}

import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Holy RAG — The ChatGPT of the Bible',
  description:
    'Ask anything about the Bible. Grounded, cited answers via full-text and semantic search over every verse and chapter (KJV). Free, serverless, no database.',
};

export const viewport: Viewport = {
  themeColor: '#1a1712',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

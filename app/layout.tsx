import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '天达 AI 设计助手 · V3',
  description: '用于前期沟通的房间布局与风格设计助手。',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'SolDrop — send a little sunshine', description: 'Send USDC to the people who matter.' };
export default function RootLayout({ children }: Readonly<{children: React.ReactNode}>) { return <html lang="en"><body className="antialiased">{children}</body></html>; }

import type { Metadata } from 'next';
import './globals.css';
export const metadata:Metadata={title:'Meal Log · Plan what’s left today',description:'Daily calories and macros remaining, personal goals, and meal plans shared across your ChatGPT conversations.',icons:{icon:'/favicon.svg'}};
export default function RootLayout({children}:Readonly<{children:React.ReactNode}>) {return <html lang="en"><body>{children}</body></html>;}

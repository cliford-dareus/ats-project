import type { Metadata } from "next";
import { Inter, Ubuntu_Mono } from "next/font/google";
import "./globals.css";
import { ClerkProvider } from "@clerk/nextjs";
import { ThemeProvider } from "@/hooks/use-theme";
import Script from "next/script";

const geistSans = Inter({
    variable: "--font-inter-sans",
    subsets: ["latin"],
});

const geistMono = Ubuntu_Mono({
    variable: "--font-ubuntu-mono",
    subsets: ["latin"],
    weight: ["400", "700"]
});

export const metadata: Metadata = {
    title: 'ATS - Applicant Tracking System',
    description: 'Modern ATS for recruiters and hiring teams',
    icons: { icon: '/favicon.ico' },
};

export default function RootLayout({ children, }: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en" suppressHydrationWarning>
            <Script id="theme-init" strategy="beforeInteractive">
                {`try {
                    const storedTheme = localStorage.getItem('theme');
                    const theme = storedTheme === 'light' || storedTheme === 'dark'
                        ? storedTheme
                        : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
                    document.documentElement.classList.remove('light', 'dark');
                    document.documentElement.classList.add(theme);
                    document.documentElement.style.colorScheme = theme;
                } catch {
                    const theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
                    document.documentElement.classList.remove('light', 'dark');
                    document.documentElement.classList.add(theme);
                    document.documentElement.style.colorScheme = theme;
                }`}
            </Script>
            <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
                <ThemeProvider>
                    <ClerkProvider>
                        {children}
                    </ClerkProvider>
                </ThemeProvider>
            </body>
        </html>
    );
};

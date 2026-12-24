import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import DataProvider from "./DataProvider";
import ToastHost from "./toast-host";

const geist = localFont({ src: "./fonts/Geist-Variable.woff2", variable: "--geist", weight: "100 900" });
const gabarito = localFont({ src: "./fonts/Gabarito-Variable.woff2", variable: "--gabarito", weight: "400 900" });

export const metadata: Metadata = {
  title: "Career Operating System",
  description: "Your whole job search on one wall: find a job, see how you fit, write what it needs, keep climbing.",
  icons: { icon: "/mark.svg", apple: "/icon-192.png" },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Career OS",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e9e7fa" },
    { media: "(prefers-color-scheme: dark)", color: "#180c28" },
  ],
  width: "device-width",
  initialScale: 1,
  userScalable: true,
};

// Runs before first paint to avoid theme flash
const setInitialTheme = `(function(){try{var t=localStorage.getItem('careeros-theme');if(!t){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" className={`${geist.variable} ${gabarito.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: setInitialTheme }} />
      </head>
      <body>
        <DataProvider>{children}</DataProvider>
        <ToastHost />
      </body>
    </html>
  );
}

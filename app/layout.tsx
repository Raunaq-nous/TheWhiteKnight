import { FULL, NAME } from "../lib/brand";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import DataProvider from "./DataProvider";
import ToastHost from "./toast-host";
import { lookScript } from "../lib/look";
import "./looks/climb.css";
import "./looks/chess.css";
import "./looks/both.css";

const geist = localFont({ src: "./fonts/Geist-Variable.woff2", variable: "--geist", weight: "100 900" });
const gabarito = localFont({ src: "./fonts/Gabarito-Variable.woff2", variable: "--gabarito", weight: "400 900" });

export const metadata: Metadata = {
  title: `${NAME}, ${FULL}`,
  description: "One place to run your whole career: what you have done, what to learn next, the work that fits and the people who can help.",
  icons: { icon: "/mark.svg?v=3", apple: "/icon-192.png?v=3" },
  manifest: "/manifest.json?v=3",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: `${NAME}, ${FULL}`,
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fdfdfc" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
  width: "device-width",
  initialScale: 1,
  userScalable: true,
};

// Runs before first paint to avoid theme flash
const setInitialTheme = `(function(){try{var t=localStorage.getItem('careeros-theme');if(!t){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" data-look="climb" className={`${geist.variable} ${gabarito.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: lookScript + setInitialTheme }} />
      </head>
      <body>
        <DataProvider>{children}</DataProvider>
        <ToastHost />
      </body>
    </html>
  );
}

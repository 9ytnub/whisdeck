import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { PAGE, THEME_SCRIPT } from "../lib/theme.ts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Network Deck",
  description: "Your property contacts, on your own device.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
  appleWebApp: { capable: true, title: "Network Deck", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: PAGE.light }, { media: "(prefers-color-scheme: dark)", color: PAGE.dark }],
};

/** The page may load only its own files and send only to secure addresses. LOCK narrows that to the user's own server as soon as there is one. */
const RULES = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src blob:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; form-action 'none'; base-uri 'none'; object-src 'none'";
/** Runs first. From then on nothing in the page can send the deck anywhere but to this server. */
const LOCK = `try{var s=localStorage.getItem("deck:server");if(s&&localStorage.getItem("deck:device-token")){var m=document.createElement("meta");m.httpEquiv="Content-Security-Policy";m.dataset.lock=new URL(s).origin;m.content="connect-src 'self' "+m.dataset.lock;document.head.appendChild(m)}}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>{process.env.NODE_ENV === "production" && <><meta httpEquiv="Content-Security-Policy" content={RULES} /><script dangerouslySetInnerHTML={{ __html: LOCK }} /></>}<script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body>{children}</body>
    </html>
  );
}

import type { Metadata } from "next";
import { PRODUCT } from "@/config/product";
import "./globals.css";
import { ThemeToggle } from "./ThemeToggle";
import { THEME_KEY } from "@/lib/theme";

// Reads from src/config/product.ts so renaming stays a one-file edit.
export const metadata: Metadata = {
  title: PRODUCT.name,
  description: PRODUCT.tagline,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: the script below sets data-theme before React
    // hydrates, so <html> differs from the server's on purpose.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Before first paint, or a reader who chose dark sees a light flash. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`,
          }}
        />
      </head>
      <body className="antialiased">
        {children}
        <ThemeToggle />
      </body>
    </html>
  );
}

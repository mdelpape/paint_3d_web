import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Paint 3D - Spray to See",
  description: "First-person 3D spray painting in a procedural maze",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body style={{ margin: 0, padding: 0, width: '100vw', height: '100vh', overflow: 'hidden' }}>
        {children}
      </body>
    </html>
  );
}

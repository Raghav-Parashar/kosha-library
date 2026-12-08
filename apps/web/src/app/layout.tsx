import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kosha Library",
  description:
    "A library you can feel: search, borrow and ask, in a library that opens like a book.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

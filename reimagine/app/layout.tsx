import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { AccountSessionBridge } from "@/components/account-session-bridge";
import "./globals.css";

export const metadata: Metadata = {
  title: "Reimagine™ by Mercurius | Picture the project. Find the right pro.",
  description: "Visualize your SWFL home project, clarify the scope, and get ready to match with vetted Mercurius vendors in Cape Coral and Fort Myers.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const content = <>{children}{process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY ? <AccountSessionBridge /> : null}</>;
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY ? <ClerkProvider>{content}</ClerkProvider> : content}</body>
    </html>
  );
}

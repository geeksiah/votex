import type { Metadata } from "next";

// The embeddable voting widget (master plan §10). Shown inside other sites; never indexed on its own.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function EmbedLayout({ children }: { children: React.ReactNode }) {
  return children;
}

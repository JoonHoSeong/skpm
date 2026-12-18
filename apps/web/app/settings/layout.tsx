import type { ReactNode } from "react";

export const metadata = { title: "설정", robots: { index: false } };

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return children;
}

import type { Metadata } from "next";
import CatalogApp from "@/components/catalog/CatalogApp";

export const metadata: Metadata = {
  title: "Skillbrew 관리자",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <CatalogApp initialView="drafts" adminMode />;
}

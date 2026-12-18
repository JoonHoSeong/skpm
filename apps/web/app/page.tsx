import { pageMetadata } from "@/lib/site";
import CatalogApp from "@/components/catalog/CatalogApp";

export const metadata = pageMetadata("/");
export const dynamic = "force-static";

export default function Home() {
  return <CatalogApp initialKind="skill" />;
}

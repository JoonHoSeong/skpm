import { pageMetadata } from "@/lib/site";
import CatalogApp from "@/components/catalog/CatalogApp";

export const metadata = pageMetadata("/agents");

export default function AgentsPage() {
  return <CatalogApp initialKind="agent" />;
}

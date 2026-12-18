import { pageMetadata } from "@/lib/site";
import CatalogApp from "@/components/catalog/CatalogApp";
export const metadata=pageMetadata("/catalog");
export default function CatalogPage(){return <CatalogApp/>}

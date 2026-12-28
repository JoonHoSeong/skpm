import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { Catalog } from "@/lib/catalog";
import { handleCatalog } from "@/lib/catalog-api";

export const dynamic="force-dynamic";

async function handle(req:Request){
  return handleCatalog(req,new Catalog(await getDb()),(await getSession({ identityOnly: true }))?.username ?? null);
}
export { handle as GET, handle as POST };

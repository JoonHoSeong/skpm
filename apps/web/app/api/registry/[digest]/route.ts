import { getDb } from "@/lib/db";
import { Catalog } from "@/lib/catalog";
import { publicRegistry } from "@/lib/catalog-api";

export const dynamic="force-dynamic";
export async function GET(req:Request,{params}:{params:Promise<{digest:string}>}){
  return publicRegistry(new Catalog(await getDb()),(await params).digest);
}

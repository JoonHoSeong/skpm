import { NextRequest } from "next/server";
import { z } from "@skillbrew/registry/v2";
import { getDb } from "@/lib/db";
import { Catalog } from "@/lib/catalog";
import { searchCatalogItems, type CatalogItemLike } from "@/lib/v3-search";

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const params = Object.fromEntries(url.searchParams);

    let published: CatalogItemLike[] = [];
    try {
      const feed = await new Catalog(await getDb()).feed();
      published = feed.releases as unknown as CatalogItemLike[];
    } catch {
      // Static catalog search remains available even if D1 is briefly unreachable.
    }

    const payload = await searchCatalogItems(params, published);
    return Response.json(payload, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=30, s-maxage=120, stale-while-revalidate=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json(
        {
          schemaVersion: 2,
          ok: false,
          error: {
            code: "INPUT",
            message: error.issues.slice(0, 3).map(i => `${i.path.join(".")}: ${i.message}`).join(", "),
          },
        },
        { status: 400 },
      );
    }
    return Response.json(
      {
        schemaVersion: 2,
        ok: false,
        error: {
          code: "SEARCH_ERROR",
          message: error instanceof Error ? error.message : "Search failed",
        },
      },
      { status: 500 },
    );
  }
}

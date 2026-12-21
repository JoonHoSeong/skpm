import translations from "@skillbrew/registry/description-cache.json";
import {release} from "@skillbrew/registry/v2";
import { getRegistry, getBundledMeta } from "@/lib/registry";

// Built with the web bundle. No dynamic registry reads from the Worker filesystem.
export const dynamic="force-static";
export function GET(){
  const {skills,updatedAt}=getRegistry();
  return Response.json({updatedAt,translations,meta:release(getBundledMeta()),skills:skills.map(s=>({
    id:s.id,name:s.name,description:s.description,descriptionKo:s.descriptionKo,descriptionJa:s.descriptionJa,descriptionZh:s.descriptionZh,
    author:s.author,targets:s.targets,version:s.version,files:s.files,
    repoUrl:s.repoUrl,source:s.source,sourcePath:s.sourcePath,updatedAt:s.updatedAt??updatedAt,contentHash:s.contentHash,
  }))});
}

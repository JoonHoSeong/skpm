import { refresh, selectRegistry } from "../lib/remote.js";

export async function runUpdate(opts: { url?: string }): Promise<void> {
  const registry = await refresh(opts.url);
  if (opts.url) selectRegistry(opts.url);
  console.log(`레지스트리 갱신 완료 · 스킬 ${registry.skills.length.toLocaleString()}개`);
}

import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { FollowupService, handleFollowup } from "@/lib/followup";

export const dynamic = "force-dynamic";

async function handle(req: Request) {
  return handleFollowup(req, new FollowupService(await getDb()), (await getSession({ identityOnly: true }))?.username ?? null);
}

export { handle as GET, handle as POST };

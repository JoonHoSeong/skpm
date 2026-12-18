import { randomUUID } from "node:crypto";
import { fail, Problem, z } from "@skillbrew/registry/v2";
import { boundedBody } from "./catalog-api";
import type { D1Database } from "./db";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });

const TELEMETRY_SCOPE = [
  "eventType (search | copy_command | favorite | catalog_view)",
  "packageKey (selected package identifier, if applicable)",
  "target (selected host target, if applicable)",
  "createdAt (UTC timestamp)",
];

const PackageKey = z.string().trim().min(1).max(160);
const TeamSlug = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{1,30}$/, "Team slug must be 2-31 lowercase alphanumeric/hyphen chars");
const EventType = z.enum(["search", "copy_command", "favorite", "catalog_view"]);

const MutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("toggleFavorite"), packageKey: PackageKey }),
  z.object({
    action: z.literal("createCollection"),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(240).optional().default(""),
    visibility: z.enum(["private", "team"]).optional().default("private"),
    teamSlug: TeamSlug.optional(),
  }),
  z.object({ action: z.literal("deleteCollection"), id: z.string().trim().min(1).max(80) }),
  z.object({
    action: z.literal("setCollectionItem"),
    collectionId: z.string().trim().min(1).max(80),
    packageKey: PackageKey,
    include: z.boolean(),
  }),
  z.object({
    action: z.literal("createTeam"),
    slug: TeamSlug,
    name: z.string().trim().min(1).max(80),
  }),
  z.object({
    action: z.literal("addTeamMember"),
    teamSlug: TeamSlug,
    memberUsername: z.string().trim().min(1).max(40),
    role: z.enum(["member", "owner"]).optional().default("member"),
  }),
  z.object({
    action: z.literal("removeTeamMember"),
    teamSlug: TeamSlug,
    memberUsername: z.string().trim().min(1).max(40),
  }),
  z.object({
    action: z.literal("publishTeamPackage"),
    teamSlug: TeamSlug,
    packageKey: PackageKey,
    title: z.string().trim().min(1).max(100),
    kind: z.enum(["skill", "agent", "rule", "command", "hook", "mcp", "bundle", "profile"]),
    version: z.string().trim().min(1).max(40),
    description: z.string().trim().max(400).optional().default(""),
    manifest: z.string().max(32000).optional().default("{}"),
  }),
  z.object({
    action: z.literal("removeTeamPackage"),
    teamSlug: TeamSlug,
    packageKey: PackageKey,
  }),
  z.object({ action: z.literal("setTelemetry"), enabled: z.boolean() }),
  z.object({
    action: z.literal("recordEvent"),
    eventType: EventType,
    packageKey: PackageKey.optional(),
    target: z.string().trim().min(1).max(40).optional(),
  }),
  z.object({ action: z.literal("deleteTelemetry") }),
]);

export interface FollowupState {
  favorites: string[];
  collections: Array<{
    id: string;
    owner: string;
    name: string;
    description: string;
    visibility: "private" | "team";
    teamSlug: string | null;
    items: string[];
    updatedAt: string;
  }>;
  teams: Array<{
    slug: string;
    name: string;
    owner: string;
    role: "owner" | "member";
    members: Array<{ username: string; role: "owner" | "member" }>;
    packages: Array<{
      packageKey: string;
      title: string;
      kind: string;
      version: string;
      description: string;
      updatedBy: string;
      updatedAt: string;
    }>;
  }>;
  telemetry: {
    enabled: boolean;
    eventCount: number;
    scope: string[];
  };
}

export class FollowupService {
  constructor(private readonly db: D1Database) {}

  private async teamRole(teamSlug: string, username: string): Promise<"owner" | "member" | null> {
    const row = await this.db
      .prepare("SELECT role FROM team_members WHERE team_slug=? AND username=?")
      .bind(teamSlug, username)
      .first<{ role: "owner" | "member" }>();
    return row?.role ?? null;
  }

  private async requireTeamMember(teamSlug: string, username: string): Promise<"owner" | "member"> {
    const role = await this.teamRole(teamSlug, username);
    if (!role) fail("TRUST", "Team membership required");
    return role;
  }

  async state(username: string): Promise<FollowupState> {
    const favRows = (
      await this.db
        .prepare("SELECT package_key FROM user_favorites WHERE username=? ORDER BY created_at DESC")
        .bind(username)
        .all<{ package_key: string }>()
    ).results;

    const myTeamRows = (
      await this.db
        .prepare(
          `SELECT t.slug, t.name, t.owner, tm.role
           FROM team_members tm
           JOIN teams t ON t.slug = tm.team_slug
           WHERE tm.username=?
           ORDER BY t.created_at DESC`
        )
        .bind(username)
        .all<{ slug: string; name: string; owner: string; role: "owner" | "member" }>()
    ).results;

    const teams: FollowupState["teams"] = [];
    for (const t of myTeamRows) {
      const members = (
        await this.db
          .prepare("SELECT username, role FROM team_members WHERE team_slug=? ORDER BY added_at ASC")
          .bind(t.slug)
          .all<{ username: string; role: "owner" | "member" }>()
      ).results;
      const packages = (
        await this.db
          .prepare(
            `SELECT package_key, title, kind, version, description, updated_by, updated_at
             FROM team_packages WHERE team_slug=? ORDER BY updated_at DESC`
          )
          .bind(t.slug)
          .all<{
            package_key: string;
            title: string;
            kind: string;
            version: string;
            description: string;
            updated_by: string;
            updated_at: string;
          }>()
      ).results;
      teams.push({
        slug: t.slug,
        name: t.name,
        owner: t.owner,
        role: t.role,
        members,
        packages: packages.map((p) => ({
          packageKey: p.package_key,
          title: p.title,
          kind: p.kind,
          version: p.version,
          description: p.description,
          updatedBy: p.updated_by,
          updatedAt: p.updated_at,
        })),
      });
    }

    const colRows = (
      await this.db
        .prepare(
          `SELECT c.id, c.owner, c.name, c.description, c.visibility, c.team_slug, c.updated_at
           FROM user_collections c
           WHERE c.owner=?
              OR (c.visibility='team' AND c.team_slug IN (SELECT team_slug FROM team_members WHERE username=?))
           ORDER BY c.updated_at DESC`
        )
        .bind(username, username)
        .all<{
          id: string;
          owner: string;
          name: string;
          description: string;
          visibility: "private" | "team";
          team_slug: string | null;
          updated_at: string;
        }>()
    ).results;

    const collections: FollowupState["collections"] = [];
    for (const c of colRows) {
      const items = (
        await this.db
          .prepare("SELECT package_key FROM collection_items WHERE collection_id=? ORDER BY added_at DESC")
          .bind(c.id)
          .all<{ package_key: string }>()
      ).results;
      collections.push({
        id: c.id,
        owner: c.owner,
        name: c.name,
        description: c.description,
        visibility: c.visibility,
        teamSlug: c.team_slug,
        items: items.map((i) => i.package_key),
        updatedAt: c.updated_at,
      });
    }

    const pref = await this.db
      .prepare("SELECT enabled FROM telemetry_prefs WHERE username=?")
      .bind(username)
      .first<{ enabled: number }>();
    const countRow = await this.db
      .prepare("SELECT COUNT(*) AS cnt FROM telemetry_events WHERE username=?")
      .bind(username)
      .first<{ cnt: number }>();

    return {
      favorites: favRows.map((r) => r.package_key),
      collections,
      teams,
      telemetry: {
        enabled: pref?.enabled === 1,
        eventCount: Number(countRow?.cnt ?? 0),
        scope: TELEMETRY_SCOPE,
      },
    };
  }

  async mutate(username: string, rawBody: unknown): Promise<Record<string, unknown>> {
    const input = MutationSchema.parse(rawBody);
    const now = new Date().toISOString();

    switch (input.action) {
      case "toggleFavorite": {
        const existing = await this.db
          .prepare("SELECT package_key FROM user_favorites WHERE username=? AND package_key=?")
          .bind(username, input.packageKey)
          .first();
        if (existing) {
          await this.db
            .prepare("DELETE FROM user_favorites WHERE username=? AND package_key=?")
            .bind(username, input.packageKey)
            .run();
          return { favorited: false, packageKey: input.packageKey };
        }
        await this.db
          .prepare("INSERT INTO user_favorites(username,package_key,created_at) VALUES (?,?,?)")
          .bind(username, input.packageKey, now)
          .run();
        return { favorited: true, packageKey: input.packageKey };
      }

      case "createCollection": {
        if (input.visibility === "team") {
          if (!input.teamSlug) fail("INPUT", "teamSlug is required for team visibility");
          await this.requireTeamMember(input.teamSlug, username);
        }
        const id = randomUUID();
        await this.db
          .prepare(
            `INSERT INTO user_collections(id,owner,name,description,visibility,team_slug,created_at,updated_at)
             VALUES (?,?,?,?,?,?,?,?)`
          )
          .bind(
            id,
            username,
            input.name,
            input.description,
            input.visibility,
            input.visibility === "team" ? input.teamSlug ?? null : null,
            now,
            now
          )
          .run();
        return { id, name: input.name };
      }

      case "deleteCollection": {
        const col = await this.db
          .prepare("SELECT owner FROM user_collections WHERE id=?")
          .bind(input.id)
          .first<{ owner: string }>();
        if (!col) fail("INPUT", "Collection not found");
        if (col.owner !== username) fail("TRUST", "Only collection owner can delete");
        await this.db.prepare("DELETE FROM user_collections WHERE id=?").bind(input.id).run();
        return { deleted: input.id };
      }

      case "setCollectionItem": {
        const col = await this.db
          .prepare("SELECT owner, visibility, team_slug FROM user_collections WHERE id=?")
          .bind(input.collectionId)
          .first<{ owner: string; visibility: "private" | "team"; team_slug: string | null }>();
        if (!col) fail("INPUT", "Collection not found");
        if (col.owner !== username) {
          if (col.visibility === "team" && col.team_slug) {
            await this.requireTeamMember(col.team_slug, username);
          } else {
            fail("TRUST", "Access denied to collection");
          }
        }
        if (input.include) {
          await this.db
            .prepare(
              "INSERT OR IGNORE INTO collection_items(collection_id,package_key,added_at) VALUES (?,?,?)"
            )
            .bind(input.collectionId, input.packageKey, now)
            .run();
        } else {
          await this.db
            .prepare("DELETE FROM collection_items WHERE collection_id=? AND package_key=?")
            .bind(input.collectionId, input.packageKey)
            .run();
        }
        await this.db
          .prepare("UPDATE user_collections SET updated_at=? WHERE id=?")
          .bind(now, input.collectionId)
          .run();
        return { collectionId: input.collectionId, packageKey: input.packageKey, include: input.include };
      }

      case "createTeam": {
        const existing = await this.db
          .prepare("SELECT slug FROM teams WHERE slug=?")
          .bind(input.slug)
          .first();
        if (existing) fail("CONFLICT", "Team slug already exists");
        await this.db.batch([
          this.db
            .prepare("INSERT INTO teams(slug,name,owner,created_at) VALUES (?,?,?,?)")
            .bind(input.slug, input.name, username, now),
          this.db
            .prepare("INSERT INTO team_members(team_slug,username,role,added_at) VALUES (?,?,?,?)")
            .bind(input.slug, username, "owner", now),
        ]);
        return { slug: input.slug, name: input.name };
      }

      case "addTeamMember": {
        const role = await this.requireTeamMember(input.teamSlug, username);
        if (role !== "owner") fail("TRUST", "Team owner permission required");
        const userRow = await this.db
          .prepare("SELECT username FROM users WHERE username=?")
          .bind(input.memberUsername)
          .first();
        if (!userRow) fail("INPUT", "User not found");
        await this.db
          .prepare(
            `INSERT INTO team_members(team_slug,username,role,added_at) VALUES (?,?,?,?)
             ON CONFLICT(team_slug,username) DO UPDATE SET role=excluded.role`
          )
          .bind(input.teamSlug, input.memberUsername, input.role, now)
          .run();
        return { teamSlug: input.teamSlug, memberUsername: input.memberUsername, role: input.role };
      }

      case "removeTeamMember": {
        const role = await this.requireTeamMember(input.teamSlug, username);
        if (role !== "owner") fail("TRUST", "Team owner permission required");
        const owners = (
          await this.db
            .prepare("SELECT username FROM team_members WHERE team_slug=? AND role='owner'")
            .bind(input.teamSlug)
            .all<{ username: string }>()
        ).results;
        if (owners.length === 1 && owners[0].username === input.memberUsername) {
          fail("CONFLICT", "Cannot remove the last team owner");
        }
        await this.db
          .prepare("DELETE FROM team_members WHERE team_slug=? AND username=?")
          .bind(input.teamSlug, input.memberUsername)
          .run();
        return { teamSlug: input.teamSlug, removed: input.memberUsername };
      }

      case "publishTeamPackage": {
        await this.requireTeamMember(input.teamSlug, username);
        await this.db
          .prepare(
            `INSERT INTO team_packages(team_slug,package_key,title,kind,version,description,manifest,updated_by,updated_at)
             VALUES (?,?,?,?,?,?,?,?,?)
             ON CONFLICT(team_slug,package_key) DO UPDATE SET
               title=excluded.title, kind=excluded.kind, version=excluded.version,
               description=excluded.description, manifest=excluded.manifest,
               updated_by=excluded.updated_by, updated_at=excluded.updated_at`
          )
          .bind(
            input.teamSlug,
            input.packageKey,
            input.title,
            input.kind,
            input.version,
            input.description,
            input.manifest,
            username,
            now
          )
          .run();
        return { teamSlug: input.teamSlug, packageKey: input.packageKey, version: input.version };
      }

      case "removeTeamPackage": {
        await this.requireTeamMember(input.teamSlug, username);
        await this.db
          .prepare("DELETE FROM team_packages WHERE team_slug=? AND package_key=?")
          .bind(input.teamSlug, input.packageKey)
          .run();
        return { teamSlug: input.teamSlug, removed: input.packageKey };
      }

      case "setTelemetry": {
        await this.db
          .prepare(
            `INSERT INTO telemetry_prefs(username,enabled,updated_at) VALUES (?,?,?)
             ON CONFLICT(username) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at`
          )
          .bind(username, input.enabled ? 1 : 0, now)
          .run();
        return { enabled: input.enabled };
      }

      case "recordEvent": {
        const pref = await this.db
          .prepare("SELECT enabled FROM telemetry_prefs WHERE username=?")
          .bind(username)
          .first<{ enabled: number }>();
        if (pref?.enabled !== 1) return { recorded: false };
        await this.db
          .prepare(
            "INSERT INTO telemetry_events(username,event_type,package_key,target,created_at) VALUES (?,?,?,?,?)"
          )
          .bind(username, input.eventType, input.packageKey ?? null, input.target ?? null, now)
          .run();
        return { recorded: true };
      }

      case "deleteTelemetry": {
        await this.db.batch([
          this.db.prepare("DELETE FROM telemetry_events WHERE username=?").bind(username),
          this.db
            .prepare(
              `INSERT INTO telemetry_prefs(username,enabled,updated_at) VALUES (?,0,?)
               ON CONFLICT(username) DO UPDATE SET enabled=0, updated_at=excluded.updated_at`
            )
            .bind(username, now),
        ]);
        return { deleted: true, enabled: false };
      }
    }
  }
}

function errorResponse(e: unknown) {
  if (e instanceof Problem) {
    return json(
      { error: e.message, code: e.code, next: e.next },
      e.code === "CONFLICT" ? 409 : e.code === "TRUST" ? 403 : e.code === "OFFLINE" ? 503 : 400
    );
  }
  if (e instanceof z.ZodError) {
    return json({ error: e.issues.slice(0, 4).map((i) => i.path.join(".") + " " + i.message).join(", ") }, 400);
  }
  if (e instanceof SyntaxError) return json({ error: "Malformed JSON" }, 400);
  return json({ error: "Followup service unavailable" }, 503);
}

export async function handleFollowup(
  req: Request,
  service: FollowupService,
  username: string | null
) {
  try {
    if (!username) return json({ error: "Login required" }, 401);
    const url = new URL(req.url);
    if (req.method === "GET") return json(await service.state(username));
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
    if (
      req.headers.get("origin") !== url.origin ||
      req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
    ) {
      return json({ error: "Same-origin JSON only" }, 403);
    }
    const data = await boundedBody(req);
    if (!data) return json({ error: "Body too large" }, 413);
    const body = JSON.parse(data.toString("utf8"));
    return json(await service.mutate(username, body));
  } catch (e) {
    return errorResponse(e);
  }
}

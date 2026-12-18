import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./database.mts";
import { FollowupService, handleFollowup } from "../lib/followup.ts";

const origin = "https://skillbrew.slothprogrammer.cloud";
const post = (body: unknown, extraHeaders: Record<string, string> = {}) =>
  new Request(origin + "/api/followup", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });

test("followup API rejects anonymous users and cross-site/non-JSON writes", async (t) => {
  const { db } = database(t);
  const service = new FollowupService(db);

  assert.equal((await handleFollowup(new Request(origin + "/api/followup"), service, null)).status, 401);
  assert.equal((await handleFollowup(post({ action: "toggleFavorite", packageKey: "skillbrew:skill:a" }), service, null)).status, 401);

  const crossOrigin = new Request(origin + "/api/followup", {
    method: "POST",
    headers: { origin: "https://evil.example", "content-type": "application/json" },
    body: JSON.stringify({ action: "toggleFavorite", packageKey: "skillbrew:skill:a" }),
  });
  assert.equal((await handleFollowup(crossOrigin, service, "tester")).status, 403);
  assert.equal(
    (await handleFollowup(post({ action: "toggleFavorite", packageKey: "skillbrew:skill:a" }, { "sec-fetch-site": "cross-site" }), service, "tester")).status,
    403
  );
});

test("favorites and private collections enforce ownership boundaries", async (t) => {
  const { db } = database(t);
  const service = new FollowupService(db);

  const fav1 = await (await handleFollowup(post({ action: "toggleFavorite", packageKey: "skillbrew:skill:alpha" }), service, "tester")).json();
  assert.equal(fav1.favorited, true);

  const colRes = await handleFollowup(post({ action: "createCollection", name: "Backend Picks", visibility: "private" }), service, "tester");
  assert.equal(colRes.status, 200);
  const { id } = await colRes.json();

  await handleFollowup(post({ action: "setCollectionItem", collectionId: id, packageKey: "skillbrew:skill:alpha", include: true }), service, "tester");

  const testerState = await (await handleFollowup(new Request(origin + "/api/followup"), service, "tester")).json();
  assert.deepEqual(testerState.favorites, ["skillbrew:skill:alpha"]);
  assert.equal(testerState.collections.length, 1);
  assert.deepEqual(testerState.collections[0].items, ["skillbrew:skill:alpha"]);

  // Another user cannot see or mutate tester's private collection
  const secondState = await (await handleFollowup(new Request(origin + "/api/followup"), service, "second")).json();
  assert.equal(secondState.collections.length, 0);
  assert.equal(
    (await handleFollowup(post({ action: "setCollectionItem", collectionId: id, packageKey: "skillbrew:skill:beta", include: true }), service, "second")).status,
    403
  );
  assert.equal((await handleFollowup(post({ action: "deleteCollection", id }), service, "second")).status, 403);
});

test("team private registry isolates packages and enforces membership", async (t) => {
  const { db } = database(t);
  const service = new FollowupService(db);

  assert.equal((await handleFollowup(post({ action: "createTeam", slug: "core-eng", name: "Core Engineering" }), service, "tester")).status, 200);
  assert.equal((await handleFollowup(post({ action: "addTeamMember", teamSlug: "core-eng", memberUsername: "joonhoseong", role: "member" }), service, "tester")).status, 200);

  // Non-owner member cannot add members, non-member cannot publish
  assert.equal((await handleFollowup(post({ action: "addTeamMember", teamSlug: "core-eng", memberUsername: "second", role: "member" }), service, "joonhoseong")).status, 403);
  assert.equal(
    (await handleFollowup(
      post({ action: "publishTeamPackage", teamSlug: "core-eng", packageKey: "team:skill:secret-flow", title: "Secret Flow", kind: "skill", version: "1.0.0" }),
      service,
      "second"
    )).status,
    403
  );

  // Team member publishes private package; team member sees it, outsider does not
  assert.equal(
    (await handleFollowup(
      post({ action: "publishTeamPackage", teamSlug: "core-eng", packageKey: "team:skill:secret-flow", title: "Secret Flow", kind: "skill", version: "1.0.0" }),
      service,
      "joonhoseong"
    )).status,
    200
  );

  const memberState = await (await handleFollowup(new Request(origin + "/api/followup"), service, "tester")).json();
  assert.equal(memberState.teams[0].packages.length, 1);
  assert.equal(memberState.teams[0].packages[0].packageKey, "team:skill:secret-flow");

  const outsiderState = await (await handleFollowup(new Request(origin + "/api/followup"), service, "second")).json();
  assert.equal(outsiderState.teams.length, 0);
});

test("telemetry is disabled by default, requires opt-in, and supports full deletion", async (t) => {
  const { db } = database(t);
  const service = new FollowupService(db);

  const initial = await (await handleFollowup(new Request(origin + "/api/followup"), service, "tester")).json();
  assert.equal(initial.telemetry.enabled, false);
  assert.equal(initial.telemetry.eventCount, 0);

  // Ignored while disabled
  const ignored = await (await handleFollowup(post({ action: "recordEvent", eventType: "search", target: "codex" }), service, "tester")).json();
  assert.equal(ignored.recorded, false);

  // Opt-in and record
  await handleFollowup(post({ action: "setTelemetry", enabled: true }), service, "tester");
  const recorded = await (await handleFollowup(post({ action: "recordEvent", eventType: "copy_command", packageKey: "skillbrew:skill:alpha", target: "codex" }), service, "tester")).json();
  assert.equal(recorded.recorded, true);

  const afterOptIn = await (await handleFollowup(new Request(origin + "/api/followup"), service, "tester")).json();
  assert.equal(afterOptIn.telemetry.enabled, true);
  assert.equal(afterOptIn.telemetry.eventCount, 1);

  // Delete all telemetry data
  await handleFollowup(post({ action: "deleteTelemetry" }), service, "tester");
  const afterDelete = await (await handleFollowup(new Request(origin + "/api/followup"), service, "tester")).json();
  assert.equal(afterDelete.telemetry.enabled, false);
  assert.equal(afterDelete.telemetry.eventCount, 0);
});

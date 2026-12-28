import test, { after, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { database } from "./database.mts";

// Node snapshots named CommonJS exports when ESM first imports next/headers.
const headers = createRequire(import.meta.url)("next/headers");
const originalCookies = headers.cookies;
const jar = new Map<string, { value: string }>();
headers.cookies = async () => jar;
after(() => { headers.cookies = originalCookies; });

const auth = await import("../lib/auth.ts");
const { POST: login } = await import("../app/api/auth/login/route.ts");
const { POST: signup } = await import("../app/api/auth/signup/route.ts");
const { POST: logout } = await import("../app/api/auth/logout/route.ts");
const { GET: me } = await import("../app/api/auth/me/route.ts");
const { GET: session } = await import("../app/api/auth/session/route.ts");
const { POST: refresh } = await import("../app/api/auth/refresh/route.ts");
const catalog = await import("../app/api/catalog/route.ts");
const followup = await import("../app/api/followup/route.ts");
const config = await import("../app/api/ai/config/route.ts");
const assistant = await import("../app/api/ai/assistant/route.ts");

const username = "tester";
const account = { username: "new_user", password: "password-123" };
const cfg = { provider: "custom", url: "https://model.example/v1", model: "demo", apiKey: "test-secret-1234" } as const;
const summary = { provider: cfg.provider, url: cfg.url, model: cfg.model, apiKeyMasked: "****1234" };
const origin = "https://example.org";
function post(path: string, data: unknown, source = origin) {
  return new Request(origin + "/api/" + path, {
    method: "POST", headers: { origin: source, "content-type": "application/json" },
    body: JSON.stringify(data),
  });
}

function fixture(t: TestContext, name?: string) {
  const { db, sql } = database(t);
  sql.exec(readFileSync(new URL("../migrations/0004_llm_providers.sql", import.meta.url), "utf8"));
  const key = Symbol.for("__cloudflare-context__");
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Reflect.set(globalThis, key, { env: { DB: db } });
  if (name) jar.set("skpm_session", { value: auth.createSessionToken(name) });
  t.after(() => {
    jar.clear();
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
  return { db, sql };
}

async function check(res: Response, status: number, expected?: unknown) {
  assert.equal(res.status, status);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  const body = await res.json();
  if (status === 200) assert.deepEqual(body, expected);
  else {
    assert.equal(body.code, new Map([[401, "UNAUTHORIZED"], [403, "FORBIDDEN"], [422, "VALIDATION_ERROR"]]).get(status));
    assert.equal(typeof body.error, "string");
    assert.ok(body.error.length);
    assert.equal(res.headers.has("set-cookie"), false);
  }
}

function cookie(res: Response, name: string | null) {
  const [pair, ...attrs] = res.headers.get("set-cookie")!.split("; ");
  assert.ok(pair.startsWith("skpm_session="));
  for (const attr of ["HttpOnly", "Secure", "SameSite=lax", "Path=/", "Max-Age=" + (name ? 604800 : 0)]) {
    assert.ok(attrs.includes(attr), attr);
  }
  const value = pair.slice("skpm_session=".length);
  if (name) assert.equal(auth.verifySessionToken(value), name);
  else assert.equal(value, "");
  return value;
}

test("users reject invalid credentials and duplicates and verify salted passwords", async t => {
  const { sql } = fixture(t);
  const { username: name, password } = account;
  for (const invalid of ["ab", "a".repeat(21), "bad name", "bad!"]) {
    assert.equal((await auth.createUser(invalid, password)).ok, false);
  }
  assert.equal((await auth.createUser(name, "1234567")).ok, false);
  for (const user of [name, "abc"]) assert.deepEqual(await auth.createUser(user, password), { ok: true });
  assert.equal((await auth.createUser(name, "replacement")).ok, false);
  const hashes = sql.prepare("SELECT pass_hash FROM users WHERE username IN (?,?)").all(name, "abc");
  assert.notEqual(hashes[0].pass_hash, hashes[1].pass_hash);
  for (const row of hashes) assert.match(String(row.pass_hash), /^pbkdf2:[a-f0-9]{32}:[a-f0-9]{64}$/);
  assert.equal(await auth.verifyLogin(name, password), true);
  assert.equal(await auth.verifyLogin(name, "replacement"), false);
  assert.equal(await auth.verifyLogin("missing", password), false);
  assert.equal(await auth.verifyLogin(username, password), false);
});

test("only intact, unexpired sessions renew for another seven days", t => {
  assert.deepEqual(auth.SESSION_COOKIE_OPTIONS, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 604800,
  });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const token = auth.createSessionToken(username);
  const [payload, sig] = token.split(".");
  for (const value of [undefined, "", "bad", token + ".extra", "a".repeat(1025) + "." + sig,
    auth.createSessionToken("bad name"), auth.createSessionToken("second").split(".")[0] + "." + sig,
    payload + "." + (sig[0] === "A" ? "B" : "A") + sig.slice(1)]) {
    assert.equal(auth.verifySessionToken(value), null);
    assert.equal(auth.refreshSessionToken(value), null);
  }
  now += 604800000 - 1;
  assert.equal(auth.verifySessionToken(token), username);
  const renewed = auth.refreshSessionToken(token);
  assert.ok(renewed);
  now++;
  assert.equal(auth.verifySessionToken(token), null);
  assert.equal(auth.refreshSessionToken(token), null);
  assert.equal(auth.verifySessionToken(renewed), username);
});

test("signup and login validate JSON and issue secure cookies, logout clears the cookie", async t => {
  fixture(t);
  for (const handler of [login, signup]) {
    await check(await handler(new Request(origin, { method: "POST", body: "{" })), 422);
    for (const data of [null, {}, { ...account, username: " " }, { ...account, password: 3 }]) {
      await check(await handler(post("auth", data)), 422);
    }
  }
  await check(await signup(post("auth/signup", { ...account, password: "short" })), 422);
  const created = await signup(post("auth/signup", account));
  await check(created, 200, { ok: true, username: account.username });
  cookie(created, account.username);
  await check(await signup(post("auth/signup", account)), 422);
  await check(await login(post("auth/login", { ...account, password: "wrong" })), 401);
  const loggedIn = await login(post("auth/login", account));
  await check(loggedIn, 200, { ok: true, username: account.username });
  jar.set("skpm_session", { value: cookie(loggedIn, account.username) });
  const cleared = await logout();
  await check(cleared, 200, { ok: true });
  cookie(cleared, null);
});

test("me stays anonymous while session and refresh distinguish invalid tokens from missing accounts", async t => {
  fixture(t);
  for (const value of [undefined, "invalid", auth.createSessionToken("missing")]) {
    if (value) jar.set("skpm_session", { value });
    await check(await me(), 200, { loggedIn: false });
    const status = value?.includes(".") ? 403 : 401;
    await check(await session(), status);
    await check(await refresh(), status);
  }
});

test("session endpoints expose role and masked config, only refresh renews the cookie", async t => {
  fixture(t, "joonhoseong");
  const user = { username: "joonhoseong", role: "admin", isAdmin: true };
  assert.ok((await auth.setLlmConfig(user.username, cfg)).ok);
  const original = jar.get("skpm_session")!.value;
  const later = Date.now() + 1000;
  t.mock.method(Date, "now", () => later);
  const info = await me();
  await check(info, 200, { loggedIn: true, ...user, llm: summary });
  assert.equal(info.headers.has("set-cookie"), false);
  const current = await session();
  await check(current, 200, { user, llmConfig: summary });
  assert.equal(current.headers.has("set-cookie"), false);
  const renewed = await refresh();
  await check(renewed, 200, { user, llmConfig: summary });
  assert.notEqual(cookie(renewed, user.username), original);
});

test("identity skips storage with absent, configured or corrupt keys", async t => {
  const { db, sql } = fixture(t, username);
  const prepare = t.mock.method(db, "prepare");
  async function identity() {
    prepare.mock.resetCalls();
    assert.deepEqual(await auth.getSession({ identityOnly: true }), { username });
    assert.equal(prepare.mock.callCount(), 0);
  }
  await identity();
  assert.deepEqual(await auth.getSession(), { username, llmConfig: null });
  assert.ok((await auth.setLlmConfig(username, cfg)).ok);
  await identity();
  assert.deepEqual(await auth.getSession(), { username, llmConfig: cfg });
  assert.deepEqual(await auth.getLlmSummary(username), summary);
  assert.equal(await auth.getLlmConfig("second"), null);
  sql.exec("UPDATE llm_configs SET api_key_enc='corrupt'");
  await identity();
  assert.deepEqual(await auth.getSession(), { username, llmConfig: null });
});

test("anonymous callers cannot write catalog or access followup and AI routes", async t => {
  fixture(t);
  assert.equal(await auth.getSession(), null);
  assert.equal(await auth.getSession({ identityOnly: true }), null);
  for (const response of [
    await catalog.POST(post("catalog", {})), await followup.GET(new Request(origin + "/api/followup")),
    await followup.POST(post("followup", {})), await config.GET(), await config.POST(post("ai/config", cfg)),
    await config.DELETE(), await assistant.POST(post("ai/assistant", {})),
  ]) assert.equal(response.status, 401);
});

test("catalog and followup use the signed identity without reading LLM secrets", async t => {
  const { db } = fixture(t, username);
  const prepare = t.mock.method(db, "prepare");
  const workspace = await catalog.GET(new Request(origin + "/api/catalog"));
  assert.equal(workspace.status, 200);
  assert.equal((await workspace.json()).username, username);
  const favorite = await followup.POST(post("followup", { action: "toggleFavorite", packageKey: "skillbrew:skill:a" }));
  assert.equal(favorite.status, 200);
  const state = await followup.GET(new Request(origin + "/api/followup"));
  assert.equal(state.status, 200);
  assert.match(await state.text(), /skillbrew:skill:a/);
  assert.equal(prepare.mock.calls.some(call => /llm_configs/i.test(call.arguments[0])), false);
});

test("AI config masks saved keys and assistant uses the full session for streaming", async t => {
  fixture(t, username);
  const upstream = t.mock.method(globalThis, "fetch", async () =>
    new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n'));
  const chat = () => assistant.POST(post("ai/assistant", { messages: [{ role: "user", content: "Hi" }] }));
  assert.equal((await chat()).status, 501);
  assert.equal((await config.POST(post("ai/config", cfg, "https://other.example"))).status, 403);
  assert.equal(upstream.mock.callCount(), 0);
  const saved = await config.POST(post("ai/config", cfg));
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { ok: true, code: "saved", llm: summary });
  assert.deepEqual(await (await config.GET()).json(), { llm: summary });
  const stream = await chat();
  assert.equal(stream.status, 200);
  assert.match(await stream.text(), /"type":"delta","text":"OK"/);
  assert.equal(upstream.mock.callCount(), 2);
  assert.deepEqual(await (await config.DELETE()).json(), { ok: true, llm: null });
  assert.equal(await auth.getLlmConfig(username), null);
});

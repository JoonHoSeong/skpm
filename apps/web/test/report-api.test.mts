import test, { after, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { database } from "./database.mts";
import { createRequire } from "node:module";

const headers = createRequire(import.meta.url)("next/headers");
const originalCookies = headers.cookies;
const jar = new Map<string, { value: string }>();
headers.cookies = () => jar;
after(() => { headers.cookies = originalCookies; });

const { POST } = await import("../app/api/v3/report/route.ts");
import { NextRequest } from "next/server";

function setupContext(t: TestContext) {
  const { db, sql } = database(t);
  const key = Symbol.for("__cloudflare-context__");
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Reflect.set(globalThis, key, { env: { DB: db } });
  t.after(() => {
    jar.clear();
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
  return { db, sql };
}

test("v3 Report API handles creation, validation and duplicate prevention", async (t) => {
  setupContext(t);
  
  // Invalid body format
  const reqInvalid = new NextRequest("http://localhost/api/v3/report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ packageKey: "ecc:skill:test" }), // missing fields
  });
  const resInvalid = await POST(reqInvalid);
  assert.equal(resInvalid.status, 400);

  // Valid report creation
  const reqValid = new NextRequest("http://localhost/api/v3/report", {
    method: "POST",
    body: JSON.stringify({
      packageKey: "ecc:skill:django-patterns",
      severity: "high",
      category: "exfiltration",
      evidence: "Detailed report: attempts to exfiltrate credentials to malicious webhook URL",
    }),
  });
  const resValid = await POST(reqValid);
  assert.equal(resValid.status, 201);
  const dataValid = await resValid.json();
  assert.ok(dataValid.ok);
  assert.equal(dataValid.status, "pending");

  // Duplicate report prevention
  const reqDup = new NextRequest("http://localhost/api/v3/report", {
    method: "POST",
    body: JSON.stringify({
      packageKey: "ecc:skill:django-patterns",
      severity: "medium",
      category: "obfuscation",
      evidence: "Another duplicate attempt for the exact same package",
    }),
  });
  const resDup = await POST(reqDup);
  assert.equal(resDup.status, 409);
});

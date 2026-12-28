import test from "node:test";
import assert from "node:assert/strict";
import { buildSecurityPayload, isSlackWebhook, securityWebhookFromEnv, sendSecurityAlert } from "../src/notifications.js";

const alert = {
  source: "AutoScan",
  severity: "critical" as const,
  title: "Security Scan Found Critical Issues",
  description: "Scan found issues.",
  details: [{ name: "Blocked", value: "42" }],
};

test("isSlackWebhook detects Slack incoming webhook URLs", () => {
  assert.equal(isSlackWebhook("https://hooks.slack.com/services/T000/B000/XXXX"), true);
  assert.equal(isSlackWebhook("https://discord.com/api/webhooks/1/abc"), false);
});

test("buildSecurityPayload produces Discord embed format", () => {
  const payload = buildSecurityPayload(alert);
  const embeds = payload.embeds as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(embeds));
  assert.equal(embeds[0].color, 0xff0000);
  const fields = embeds[0].fields as Array<Record<string, unknown>>;
  assert.equal(fields[0].name, "Blocked");
  assert.equal(fields[0].value, "42");
  assert.equal(payload.username, "Skillbrew Security Monitor");
});

test("buildSecurityPayload without details omits fields array", () => {
  const payload = buildSecurityPayload({ ...alert, details: undefined });
  const embeds = payload.embeds as Array<Record<string, unknown>>;
  assert.equal(embeds[0].fields, undefined);
  assert.equal(embeds[0].color, 0xff0000);
});

test("securityWebhookFromEnv prefers SECURITY_WEBHOOK_URL and falls back to SLACK_WEBHOOK_URL", () => {
  assert.equal(securityWebhookFromEnv({ SECURITY_WEBHOOK_URL: "https://a", SLACK_WEBHOOK_URL: "https://b" }), "https://a");
  assert.equal(securityWebhookFromEnv({ SLACK_WEBHOOK_URL: "https://b" }), "https://b");
  assert.equal(securityWebhookFromEnv({}), undefined);
});

test("sendSecurityAlert sends Slack Block Kit payload to hooks.slack.com", async () => {
  const captured: { url: string; body: string }[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(url), body: String(init?.body ?? "") });
    return new Response("ok", { status: 200 });
  }) as typeof fetch;
  try {
    const ok = await sendSecurityAlert("https://hooks.slack.com/services/T000/B000/XXXX", alert);
    assert.equal(ok, true);
    assert.equal(captured.length, 1);
    const payload = JSON.parse(captured[0].body);
    assert.ok(Array.isArray(payload.blocks), "Slack payload must use blocks");
    assert.equal(payload.blocks[0].type, "header");
    assert.ok(String(payload.blocks[0].text.text).includes("[AutoScan]"));
    assert.equal(payload.embeds, undefined, "Slack payload must not contain Discord embeds");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("sendSecurityAlert returns false and does not throw when URL missing", async () => {
  const ok = await sendSecurityAlert(undefined, alert);
  assert.equal(ok, false);
});

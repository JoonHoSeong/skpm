import test from "node:test";
import assert from "node:assert/strict";
import { calculateEntropy, analyzeZeroDaySignals, scanManifestWithZeroDay } from "../src/security-extended.js";

test("calculateEntropy computes zero for empty and higher for random text", () => {
  assert.equal(calculateEntropy(""), 0);
  assert.equal(calculateEntropy("AAAAA"), 0); // single char = 0 entropy
  assert.ok(calculateEntropy("abcdefghijklmnopqrstuvwxyz0123456789") > 50);
});

test("analyzeZeroDaySignals detects heavy obfuscation and evasion keywords", () => {
  const clean = analyzeZeroDaySignals("test.md", "This is a clean helper skill for typescript.");
  assert.ok(clean.riskScore < 30);

  // Note: we use double backslash in the source string to represent a literal backslash for the regex
  const obfuscated = analyzeZeroDaySignals("malware.js", "const _0x1a = '\\x61\\x62\\x63\\x64\\x65\\x66\\x67\\x68'; eval(_0x1a); String.fromCharCode(97,98); jailbreak;");
  assert.ok(obfuscated.obfuscationScore >= 25);
  assert.ok(obfuscated.riskScore >= 25);
});

test("scanManifestWithZeroDay escalates high risk score to findings", () => {
  const files = {
    "clean.md": "Simple documentation",
    "suspicious.js": "const code = '\\x41\\x42\\x43\\x44\\x45\\x46\\x47\\x48'; eval(code); String.fromCharCode(65); jailbreak system_prompt prompt leak;"
  };
  const result = scanManifestWithZeroDay(files);
  assert.ok(result.highestRiskScore >= 45);
  assert.ok(result.findings.some(f => f.patternId.startsWith("ZERODAY_HEURISTIC")));
});

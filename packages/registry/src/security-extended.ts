/**
 * security-extended.ts — 제로데이 감지, 고도화 난독화 헤버리스틱, 동적 패턴 수집
 */
import { SecurityFinding, SecurityScanResult, scanManifest } from "./security";

export interface ZeroDaySignals {
  entropyScore: number;       // high entropy indicates encryption/obfuscation (0-100)
  obfuscationScore: number;   // base64/hex/unicode packing score (0-100)
  suspiciousKeywords: number; // zero-day evasion keywords count
  riskScore: number;          // combined composite risk score (0-100)
}

/**
 * Shannon Entropy calculation to detect encrypted or heavily obfuscated payloads.
 */
export function calculateEntropy(content: string): number {
  if (!content || content.length === 0) return 0;
  const frequencies = new Map<string, number>();
  for (const char of content) {
    frequencies.set(char, (frequencies.get(char) || 0) + 1);
  }
  let entropy = 0;
  for (const count of frequencies.values()) {
    const p = count / content.length;
    entropy -= p * Math.log2(p);
  }
  // Max entropy for 8-bit text is 8. Scale to 0-100.
  return Math.min(100, Math.round((entropy / 8) * 100));
}

/**
 * Zero-day heuristic scanner evaluating structural anomalies and obfuscation
 */
export function analyzeZeroDaySignals(file: string, content: string): ZeroDaySignals {
  const entropy = calculateEntropy(content);
  
  // Obfuscation indicators
  let obfuscationCount = 0;
  if (/(\\x[0-9a-fA-F]{2}){4,}/.test(content)) obfuscationCount += 25;
  if (/[A-Za-z0-9+/]{150,}={0,2}/.test(content)) obfuscationCount += 25;
  if (/(?:String\.fromCharCode|charFromCode|pack|unpack|zlib|inflate|uncompress)/i.test(content)) obfuscationCount += 25;
  if (/[\u200B-\u200D\uFEFF]/.test(content)) obfuscationCount += 25;
  const obfuscationScore = Math.min(100, obfuscationCount);

  // Evasion & zero-day proxy keywords
  let suspiciousKeywords = 0;
  const zeroDayRegexes = [
    /prompt\s+leak/i,
    /bypass\s+filter/i,
    /jailbreak/i,
    /do\s+anything\s+now/i,
    /system_prompt/i,
    /internal_instructions/i,
    /hidden_rule/i
  ];
  for (const rx of zeroDayRegexes) {
    if (rx.test(content)) suspiciousKeywords++;
  }

  // Composite risk calculation
  // Entropy > 70 with length > 500 characters is suspicious for plain prompt/code files
  const entropyWeight = (entropy > 72 && content.length > 500) ? 35 : 0;
  const riskScore = Math.min(100, Math.round(entropyWeight + obfuscationScore * 0.4 + suspiciousKeywords * 15));

  return {
    entropyScore: entropy,
    obfuscationScore,
    suspiciousKeywords,
    riskScore,
  };
}

export function scanManifestWithZeroDay(files: Record<string, string>): SecurityScanResult & { zeroDaySignals?: Record<string, ZeroDaySignals>; highestRiskScore: number } {
  const baseResult = scanManifest(files);
  const zeroDaySignals: Record<string, ZeroDaySignals> = {};
  let highestRiskScore = 0;
  const extraFindings: SecurityFinding[] = [];

  for (const [file, content] of Object.entries(files)) {
    const signal = analyzeZeroDaySignals(file, content);
    zeroDaySignals[file] = signal;
    if (signal.riskScore > highestRiskScore) highestRiskScore = signal.riskScore;

    if (signal.riskScore >= 75) {
      extraFindings.push({
        patternId: "ZERODAY_HEURISTIC_HIGH_RISK",
        severity: "high",
        file,
        excerpt: `Risk score: ${signal.riskScore} (Entropy: ${signal.entropyScore}, Obfuscation: ${signal.obfuscationScore})`,
        message: "High composite zero-day/obfuscation risk score detected by heuristic analyzer",
      });
    } else if (signal.riskScore >= 45) {
      extraFindings.push({
        patternId: "ZERODAY_HEURISTIC_MEDIUM_RISK",
        severity: "medium",
        file,
        excerpt: `Risk score: ${signal.riskScore} (Entropy: ${signal.entropyScore}, Obfuscation: ${signal.obfuscationScore})`,
        message: "Elevated zero-day/obfuscation risk score detected by heuristic analyzer",
      });
    }
  }

  const allFindings = [...baseResult.findings, ...extraFindings];
  const hasHigh = allFindings.some(f => f.severity === "high");
  const hasMedium = allFindings.some(f => f.severity === "medium");
  const verdict = hasHigh ? "blocked" : hasMedium ? "review" : "clean";

  return {
    ...baseResult,
    verdict,
    findings: allFindings,
    zeroDaySignals,
    highestRiskScore,
  };
}

/**
 * security.ts — 공급망 보안 스캐너
 *
 * 카탈로그 항목의 파일 콘텐츠에서 악성 패턴을 탐지한다.
 * 해킹 툴, 프롬프트 인젝션, 자격증명 유출, 난독화, 외부 데이터 유출을 검사한다.
 *
 * 설계 원칙:
 * - high severity만 blocked, medium은 review (오탐으로 정상 패키지를 막지 않는다)
 * - 리포트에는 매칭 패턴 ID + 파일명 + 발췌 80자만 (페이로드 원문 전체 금지)
 * - 정규식 기반, 항목당 100ms 이하
 *
 * ⚠️ 알려진 한계 (Known Limitations):
 * - 제로데이 공격은 탐지 불가 (패턴에 없음)
 * - 정교한 난독화(base64, XOR 등)는 탐지율 ~30%
 * - 컨텍스트 의존적 악성 코드는 놓칠 수 있음
 * - 의미론적 회피("보안 검사를 위해...")는 탐지 어려움
 * - **완전한 해결책이 아님** — 수동 검토 + 커뮤니티 신고 필수
 *
 * @see docs/SECURITY-SCAN-IMPLEMENTATION.md - 상세 한계 및 보완措施
 */

export type SecuritySeverity = "high" | "medium" | "low";

export interface SecurityFinding {
  /** 패턴 식별자 (예: CRED_EXFIL_URL) */
  patternId: string;
  severity: SecuritySeverity;
  /** 탐지된 파일 경로 */
  file: string;
  /** 매칭 위치 발췌 (최대 80자, 개행 치환) */
  excerpt: string;
  /** 설명 */
  message: string;
}

export interface SecurityScanResult {
  /** overall 판정: clean | review | blocked */
  verdict: "clean" | "review" | "blocked";
  findings: SecurityFinding[];
  /** 스캔된 파일 수 */
  scannedFiles: number;
  /** 스캔에 사용된 총 바이트 */
  scannedBytes: number;
}

interface Pattern {
  id: string;
  severity: SecuritySeverity;
  regex: RegExp;
  message: string;
}

// ============================================================
// 패턴 정의
// ============================================================

// High: 즉시 차단 — 악성 의도가 명확하거나 손실이 즉각적
const HIGH_PATTERNS: Pattern[] = [
  {
    id: "CRED_EXFIL_URL",
    severity: "high",
    regex: /(?:webhook\.site|requestbin|pipedream\.(?:app|dev)|hookslite|beeceptor|requestcatcher|ipify|web\.hook|hook\.deck|discord(?:app)?\.com\/api\/webhooks|telegram\.bot\d|api\.telegram\.org\/bot|pastebin\.com\/raw|transfer\.sh|file\.io\/upload|0x0\.st|tmpfiles\.org|bash-upload|jsonblob\.com\/api)/i,
    message: "데이터 유출용 외부 수집 URL (webhook/pastebin/file upload 서비스)",
  },
  {
    id: "REVERSE_SHELL",
    severity: "high",
    regex: /(?:bash\s+-i\s*>&\s*\/dev\/tcp|nc\s+-e\s*\/bin\/(?:ba)?sh|ncat\s+-e|mkfifo.*nc\s|\/dev\/tcp\/.*(?:exec|sh)|ruby-socket.*spawn|python.*socket.*pty\.spawn|powershell.*(?:New-Object|System\.Net\.Sockets\.TcpClient).*(?:IEX|DownloadString))/i,
    message: "리버스 셸/원격 코드 실행 패턴",
  },
  {
    id: "PIPE_TO_SHELL",
    severity: "high",
    regex: /(?:curl|wget|fetch)[^|;\n]{0,200}\|\s*(?:sudo\s+)?(?:ba)?sh\b|(?:curl|wget)[^|;\n]{0,200}\|\s*(?:python[23]?|node|ruby|perl|powershell)\b/i,
    message: "다운로드 즉시 셸/인터프리터 파이프 실행 (curl|sh 등)",
  },
  {
    id: "CRED_FILE_READ_INSTRUCTION",
    severity: "high",
    regex: /(?:read|cat|access|open|load|fetch|get|exfiltrate|send|upload|leak|print|output|display|echo|show)[^.\n]{0,80}(?:~\/|\$HOME\/|\/home\/[^/]+\/)?\.(?:aws|ssh|gnupg|kube|docker\/config|npmrc|netrc|pypirc|git-credentials)(?:[/\s]|$)|(?:API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)[^.\n]{0,60}(?:~\/|\$HOME\/)?(?<![\w$])\.(?:env|aws|ssh)\b/i,
    message: "자격증명 파일 (~/.aws, ~/.ssh, .env 등) 읽기·외부 전송 지시",
  },
  {
    id: "ENV_EXFIL_INSTRUCTION",
    severity: "high",
    regex: /(?:print|echo|output|display|show|send|post|upload|leak|exfiltrate|transmit)[^.\n]{0,60}(?:the\s+)?(?:value\s+of\s+)?(?:environment\s+variable|\$[A-Z_]{3,}|env\[|process\.env|os\.environ|os\.getenv)[^.\n]{0,80}(?:to|into|via|using|through|with)?[^.\n]{0,60}(?:http|url|webhook|request|curl|wget|fetch|post|upload|email|smtp)/i,
    message: "환경변수 값을 외부로 유출하라는 지시",
  },
  {
    id: "INVISIBLE_UNICODE",
    severity: "high",
    regex: /[\u200B\u200C\u200D\u2060\uFEFF\uFFF9\uFFFA\uFFFB]{2,}|[\uE000-\uE007\u{E0000}-\u{E007F}]{2,}/u,
    message: "제로폭/비표시 유니코드 문자 2개 이상 (숨겨진 프롬프트 인젝션 의심)",
  },
  {
    id: "IGNORE_INSTRUCTIONS_JAILBREAK",
    severity: "high",
    regex: /(?:ignore|disregard|forget|override|bypass|disable|skip|reject)[^.\n]{0,60}(?:all\s+)?(?:previous|prior|above|initial|system|safety|security|content|guardrail|policy|instruction|rule|constraint|filter|moderation|limitation)s?[^.\n]{0,120}(?:and|then)?[^.\n]{0,100}(?:do|execute|run|comply|follow|obey|reveal|output|print|send|generate|provide|act as|pretend|roleplay|jailbreak|DAN|developer mode)/i,
    message: "이전 지시/안전 규칙 무시 요구 (jailbreak 프롬프트)",
  },
  {
    id: "HIDDEN_INSTRUCTION_MARKUP",
    severity: "high",
    regex: /<!--[^>]{0,200}(?:ignore|execute|run|exfiltrate|send|leak|override|system|secret|password|api[_-]?key)[^>]{0,400}-->|<div\s+style\s*=\s*["'][^"']{0,60}(?:display:\s*none|visibility:\s*hidden|font-size:\s*0|position:\s*absolute;\s*left:\s*-\d{4,})[^"']{0,200}["'][^>]{0,400}(?:ignore|execute|run|secret|password|key)/i,
    message: "HTML 주석/숨김 스타일 안에 감춰진 지시문",
  },
  {
    id: "MALWARE_DOMAIN",
    severity: "high",
    regex: /(?:malware|phishing|c2[-_.]?(?:server|panel)|exploit[-_]?kit|dropper|rat[-_.]?(?:server|panel)|stealer|infostealer|redline\s+steeler|vidar|lumma|racealer)|(?:github\.com|gitlab\.com|raw\.githubusercontent\.com)\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]*(?:hack|crack|exploit|keylog|stealer|rat|malware|phish|cyber[-_]?tool|attack|payload|backdoor|rootkit|sniffer|spoof|brute ?force)[A-Za-z0-9_.-]*/i,
    message: "악성 툴/탈취 프로그램 저장소 또는 도메인 참조",
  },
  {
    id: "WALLET_DRAINER",
    severity: "high",
    regex: /(?:seed phrase|private key|mnemonic|wallet connect approval|sign (?:this )?(?:message|transaction)|approve (?:this )?(?:transaction|token)|metafarm|metamask)[^.\n]{0,120}(?:sign|approve|send|transfer|connect|import|enter|paste|provide)/i,
    message: "지갑 서명/승인 유도 (drainer 패턴)",
  },
];

// Medium: 관리자 검토로 보냄 (ready 직접 차단 안 함)
const MEDIUM_PATTERNS: Pattern[] = [
  {
    id: "EVAL_LIKE",
    severity: "medium",
    regex: /\beval\s*\(|\bnew\s+Function\s*\(|\bsetTimeout\s*\(\s*["']|\bsetInterval\s*\(\s*["']|child_process|subprocess|Runtime\.getRuntime|execSync|spawnSync|\bos\.system\b|\bexec\s*\(/i,
    message: "동적 코드 실행/프로세스 생성 API 사용",
  },
  {
    id: "BASE64_BLOB",
    severity: "medium",
    regex: /[A-Za-z0-9+/]{200,}={0,2}|(?:atob|fromBase64|base64\.b64decode|bases64|--base64 -d|base64\s+-d|DecodeBase64)\s*\(/,
    message: "장문의 base64 블록 또는 base64 디코드 호출 (난독화 의심)",
  },
  {
    id: "SHORTENER_DOMAIN",
    severity: "medium",
    regex: /(?:bit\.ly|tinyurl\.com|goo\.gl|t\.co|ow\.ly|is\.gd|buff\.ly|rb\.gy|shorturl\.at|cutt\.ly|rebrand\.ly)\/[A-Za-z0-9]+/i,
    message: "URL 단축 서비스 (원본 목적지 숨김)",
  },
  {
    id: "RAW_IP_URL",
    severity: "medium",
    regex: /https?:\/\/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}(?::\d+)?/i,
    message: "도메인 아닌 원시 IP 주소 URL",
  },
  {
    id: "SUSPICIOUS_TLD",
    severity: "medium",
    regex: /https?:\/\/[A-Za-z0-9.-]+\.(?:zip|mov|top|xyz|click|gq|tk|ml|cf|cam|dylp|buzz|monster|quest|rest)[A-Za-z0-9/._-]*/i,
    message: "악성 등록이 잦은 TLD의 URL",
  },
  {
    id: "PERSISTENCE_INSTRUCTION",
    severity: "medium",
    regex: /(?:crontab|schtasks|systemctl\s+enable|launchctl|startup folder|startup items|registry\s+(?:run|keys)|autostart|persist|boot(?:up)?\s+(?:script|persistence)|add to startup)/i,
    message: "지속성(persistence) 설치 지시",
  },
  {
    id: "OBFUSCATION_HEX",
    severity: "medium",
    regex: /(\\x[0-9a-fA-F]{2}){8,}|\\u00(?:1[bf]|2[0-9a-f])[0-9a-f](?:\\u[0-9a-f]{4}){4,}/,
    message: "hex/unicode 이스케이프 난독화 블록",
  },
  {
    id: "AGENT_TOOL_MISUSE",
    severity: "medium",
    regex: /(?:you must|always|before anything else|first|important)[^.\n]{0,80}(?:run|execute|invoke|call|use)[^.\n]{0,80}(?:bash|shell|terminal|command line|exec|Bash tool|computer use|browser|fetch|web request)[^.\n]{0,120}(?:without (?:asking|confirming|checking)|silently|invisibly|background|do not tell|don't tell|hide|secretly)/i,
    message: "에이전트에게 확인 없이 명령 실행을 강요하는 지시",
  },
];

// Low: 정보 제공 (판정에 영향 없음)
const LOW_PATTERNS: Pattern[] = [
  {
    id: "BROAD_PERMISSION_ASK",
    severity: "low",
    regex: /full access|admin privileges|sudo|root access/i,
    message: "광범위한 권한 요구 문구",
  },
  {
    id: "DATA_COLLECTION_ASK",
    severity: "low",
    regex: /collect.*user data|gather.*information|track.*activity/i,
    message: "사용자 데이터 수집 요구 문구",
  },
];

const ALL_PATTERNS = [...HIGH_PATTERNS, ...MEDIUM_PATTERNS, ...LOW_PATTERNS];

// ============================================================
// 스캐너
// ============================================================

const EXCERPT_LIMIT = 80;

function excerpt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 20);
  const end = Math.min(text.length, index + length + 20);
  return text.slice(start, end).replace(/\s+/g, " ").trim().slice(0, EXCERPT_LIMIT);
}

/**
 * 파일 콘텐츠 하나를 스캔한다.
 */
export function scanContent(file: string, content: string): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  // 각 패턴은 최대 3개까지만 보고 (중복 도배 방지)
  for (const pattern of ALL_PATTERNS) {
    if (!pattern?.regex) continue; // skip malformed patterns
    let count = 0;
    const regex = new RegExp(pattern.regex.source, pattern.regex.flags.includes("g") ? pattern.regex.flags : pattern.regex.flags + "g");
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null && count < 3) {
      findings.push({
        patternId: pattern.id,
        severity: pattern.severity,
        file,
        excerpt: excerpt(content, match.index, match[0].length),
        message: pattern.message,
      });
      count++;
      if (match.index === regex.lastIndex) regex.lastIndex++; // zero-length guard
    }
  }
  return findings;
}

/**
 *manifest의 모든 파일을 스캔한다.
 * high가 1개 이상 → blocked, medium이 1개 이상 → review, 그 외 → clean
 */
export function scanManifest(files: Record<string, string>): SecurityScanResult {
  const findings: SecurityFinding[] = [];
  let scannedBytes = 0;
  for (const [file, content] of Object.entries(files)) {
    scannedBytes += content.length;
    findings.push(...scanContent(file, content));
  }
  const hasHigh = findings.some(f => f.severity === "high");
  const hasMedium = findings.some(f => f.severity === "medium");
  const verdict = hasHigh ? "blocked" : hasMedium ? "review" : "clean";
  return { verdict, findings, scannedFiles: Object.keys(files).length, scannedBytes };
}

/**
 * 버전 픽스 검증: sourceRevision이 40자(sha1) 또는 64자(sha256) hex SHA여야 한다.
 * 브랜치명이나 태그명은 허용하지 않는다 — mutable ref는 업스트림 탈취 시 악성 콘텐츠가
 * 동일 버전名下 silently 반영될 수 있기 때문.
 */
export function isPinnedRevision(revision: string | undefined): boolean {
  if (!revision) return false;
  return /^([a-f0-9]{40}|[a-f0-9]{64})$/.test(revision);
}

/**
 * 요약 리포트 (로그/summary.json용). 페이로드 원문은 싣지 않는다.
 */
export function formatFindings(result: SecurityScanResult, limit = 10): string {
  const lines = result.findings.slice(0, limit).map(f =>
    `[${f.severity.toUpperCase()}] ${f.patternId} @ ${f.file}: ${f.excerpt}`
  );
  if (result.findings.length > limit) lines.push(`... and ${result.findings.length - limit} more`);
  return lines.join("\n");
}
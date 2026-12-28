import { z } from "zod";

/** 설치 타깃이 되는 AI 도구 목록 */
export const SUPPORTED_TARGETS = [
  "claude",
  "cursor",
  "windsurf",
  "codex",
  "antigravity",
  "gemini",
  "copilot",
  "opencode",
  "cline",
  "roo",
  "kiro",
  "pi",
  "hermes",
  "harness",
  "qwen",
  "openclaw",
  "custom",
] as const;

export const TargetSchema = z.enum(SUPPORTED_TARGETS);
export type Target = z.infer<typeof TargetSchema>;

/** SKILL.md 기반 포터블 설치를 지원하는 타깃 목록 */
export const PORTABLE_SKILL_TARGETS: readonly Exclude<Target, "custom">[] = [
  "antigravity",
  "gemini",
  "copilot",
  "opencode",
  "cline",
  "roo",
  "kiro",
  "pi",
  "hermes",
  "qwen",
  "openclaw",
];

/** 타깃 도구별 스킬 설치 표준 경로 (프로젝트 루트 기준) */
export const TARGET_PATHS: Record<Exclude<Target, "custom">, string> = {
  claude: ".claude/skills",
  cursor: ".cursor/rules",
  windsurf: ".windsurf/rules",
  codex: ".codex/skills",
  antigravity: ".agents/skills",
  gemini: ".gemini/skills",
  copilot: ".github/skills",
  opencode: ".opencode/skills",
  cline: ".cline/skills",
  roo: ".roo/skills",
  kiro: ".kiro/skills",
  pi: ".pi/skills",
  hermes: ".hermes/skills",
  qwen: ".qwen/skills",
  openclaw: "skills",
  harness: ".agents/skills",
};

/** 타깃 도구별 전역(사용자 홈) 설치 표준 경로 (~ 기준) */
export const GLOBAL_TARGET_PATHS: Record<Exclude<Target, "custom">, string> = {
  claude: ".claude/skills",
  cursor: ".cursor/rules",
  windsurf: ".windsurf/rules",
  codex: ".codex/skills",
  antigravity: ".gemini/config/skills",
  gemini: ".gemini/skills",
  copilot: ".copilot/skills",
  opencode: ".config/opencode/skills",
  cline: ".cline/skills",
  roo: ".roo/skills",
  kiro: ".kiro/skills",
  pi: ".pi/agent/skills",
  hermes: ".hermes/skills",
  qwen: ".qwen/skills",
  openclaw: ".openclaw/skills",
  harness: ".agents/skills",
};

/**
 * registry.json 의 각 스킬 엔트리 스키마
 */
export const SkillSchema = z.object({
  /** 고유 ID (kebab-case). 설치/검색 명령어에서 사용 */
  id: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "id must be kebab-case"),
  /** 표시 이름 */
  name: z.string().min(1),
  /** 한 줄 요약 (카드/검색 결과용) */
  description: z.string().min(1),
  /** 한국어 요약 (사전 번역됨 — 없으면 description 표시) */
  descriptionKo: z.string().optional(),
  /** 일본어 요약 (사전 번역 파이프라인 확장용) */
  descriptionJa: z.string().optional(),
  /** 중국어 요약 (사전 번역 파이프라인 확장용) */
  descriptionZh: z.string().optional(),
  /** 상세 설명 (info 명령, 상세 페이지용) */
  longDescription: z.string().optional(),
  /** 검색용 태그 */
  tags: z.array(z.string()).min(1),
  /** 작성자 */
  author: z.string().min(1),
  /** 원본 저장소 URL */
  repoUrl: z.string().url(),
  /** 스킬 루트(skills/<id>/) 기준 설치할 파일 경로 목록 */
  files: z.array(z.string()).min(1),
  /** 이 스킬이 지원하는 타깃 도구 목록 */
  targets: z.array(TargetSchema).min(1),
  /** 스킬 버전 (semver 문자열) */
  version: z.string().regex(/^\d+\.\d+\.\d+$/).default("0.1.0"),
  /** 출처: "curated" (수작업 관리) 또는 sources.json 의 source id */
  source: z.string().default("curated"),
  /** 업스트림 레포 내 스킬 디렉터리 경로 (curated 는 없음) */
  sourcePath: z.string().optional(),
  /** 업스트림 레포의 기본 브랜치 (원격 파일 다운로드 시 사용) */
  sourceBranch: z.string().optional(),
  /** 파일 내용 해시 — sync 시 변경 감지 및 버전 bump 판단에 사용 */
  contentHash: z.string().optional(),
  /** 업스트림 레포 스타 수 (참고용) */
  installs: z.number().int().nonnegative().optional(),
  stars: z.number().int().optional(),
  /** 마지막 추가/갱신 시각 (ISO 8601) */
  updatedAt: z.string().optional(),
});

export type Skill = z.infer<typeof SkillSchema>;

/**
 * registry.json 전체 스키마
 */
export const RegistrySchema = z.object({
  /** 레지스트리 스키마 버전 */
  schemaVersion: z.literal(1),
  /** 마지막 갱신 시각 (ISO 8601) */
  updatedAt: z.string(),
  skills: z.array(SkillSchema),
});

export type Registry = z.infer<typeof RegistrySchema>;

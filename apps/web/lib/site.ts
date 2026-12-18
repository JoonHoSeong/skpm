import type { Metadata } from "next";

export const origin = "https://skillbrew.slothprogrammer.cloud";
export const pages = {
  "/": {
    title: "Skillbrew | AI 에이전트 스킬 검색과 설치",
    description: "Claude Code, Codex, Cursor에서 사용할 AI 에이전트 스킬을 검색하세요. 스킬 원문과 출처, 지원 도구를 비교하고 Skillbrew CLI로 프로젝트에 설치할 수 있습니다.",
  },
  "/catalog": {
    title: "Skillbrew 카탈로그 | 스킬과 전문 에이전트",
    description: "프로젝트에 맞는 스킬과 전문 에이전트를 검색하고 지원 도구, 출처, 권한과 게시 버전을 비교하세요.",
  },
  "/agents": {
    title: "Skillbrew 전문 에이전트 | Agents, Rules, Commands, Hooks, MCP",
    description: "ECC와 Skillbrew의 전문 서브 에이전트, 규칙, 명령, Hook, MCP 설정을 검색하고 Claude Code, Codex 등에 설치하세요.",
  },
  "/guide": {
    title: "Skillbrew CLI와 메타 스킬 설치 가이드",
    description: "npm으로 Skillbrew CLI를 설치하고 Claude Code, Codex, Cursor에 메타 스킬을 등록하세요. 프로젝트별 설정과 전역 등록, 설치 확인, 업데이트 방법을 안내합니다.",
  },
};

export function pageMetadata(path: keyof typeof pages): Metadata {
  const { title, description } = pages[path];
  const url = new URL(path, origin);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: "Skillbrew", type: "website", locale: "ko_KR" },
    twitter: { card: "summary", title, description },
  };
}

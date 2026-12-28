import type { Skill } from "@skillbrew/registry";

const synonyms = [
  ["docker", "도커"], ["terraform", "테라폼"], ["django", "장고"],
  ["python", "파이썬"], ["test", "testing", "tests", "테스트", "테스팅"],
  ["web", "webapp", "웹", "웹앱"], ["code", "코드"], ["review", "reviewer", "리뷰"],
  ["security", "보안"], ["performance", "optimization", "성능", "최적화", "경량화"],
  ["react", "리액트"], ["typescript", "타입스크립트"], ["javascript", "자바스크립트"],
  ["kubernetes", "k8s", "쿠버네티스"], ["github", "깃허브"], ["actions", "액션"],
  ["postgres", "postgresql", "포스트그레스"], ["redis", "레디스"], ["database", "db", "sql", "데이터베이스"],
  ["image", "이미지"], ["deployment", "deploy", "배포"], ["aws", "아마존"],
  ["fastapi", "패스트에이피아이"], ["playwright", "플레이라이트"], ["nextjs", "next.js", "넥스트"],
  ["debug", "debugging", "디버깅"], ["monitoring", "모니터링"], ["frontend", "프론트엔드"],
  ["backend", "백엔드"], ["query", "쿼리"], ["infrastructure", "infra", "인프라"],
  ["git", "깃"], ["commit", "커밋"], ["pr", "pull-request", "풀리퀘"],
  ["mcp"], ["agent", "에이전트"], ["refactor", "refactoring", "리팩토링"],
  ["lint", "linting", "린트"], ["css", "tailwind", "스타일"],
  ["vue", "뷰"], ["svelte", "스벨트"], ["rust", "러스트"], ["go", "golang", "고랭"],
  ["java", "자바"], ["spring", "스프링"], ["prisma", "프리즈마"],
  ["graphql", "그래프큐엘"], ["api"], ["auth", "authentication", "인증"],
  ["ci", "cd", "pipeline", "파이프라인"], ["docs", "documentation", "문서"],
  ["pdf"], ["slack", "슬랙"], ["notion", "노션"], ["cloudflare", "클라우드플레어"],
];
const aliases = new Map(synonyms.flatMap(group => group.map(word => [word, group] as const)));
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().trim();
const filler = /^(?:please|find|skills?|for|스킬|추천|추천해줘|찾아줘|해줘|개선|구축|찾기|설치|도구|관련|작업|도와줘|알려줘|보여줘|how|to|in|with|and|or|the|a|an|of|on|my|our|best|practice|practices|way|using|use|build|create|make|set|up|setup|configure|run|check|manage|handle|improve|write|add|from|into|production|safely|automatically|help|need|want|app|project|guide|harden|optimize|audit|migrate|automate|secure|flaky|size|stage|multi|verify|verification|accessible|components|policies|bindings|modules|workflows|release)$/;
const stemExceptions = new Set([
  "aws", "css", "k8s", "postgres", "nextjs", "devops", "actions", "workers", "skills",
  "redis", "express", "nestjs", "cypress", "docs", "hooks", "mcp", "sql", "api",
]);
const tokenSplit = /[\s_.:/-]+/;
const roleSuffix = /-(expert|patterns|specialist|engineer|best-practices|pro)$/;

export function stemEn(word: string): string {
  if (word.length < 5 || stemExceptions.has(word)) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us") && !word.endsWith("is")) {
    return word.slice(0, -1);
  }
  return word;
}

export function ranker(words: string[]) {
  const raw = normalize(words.join(" ")).split(/\s+/).filter(Boolean);
  const useful = raw.filter(word => !filler.test(word));
  const terms = [...new Set(useful.length ? useful : raw)];
  const groups = terms.map(t => {
    const base = aliases.get(t) ?? [t];
    const stemmed = stemEn(t);
    return stemmed !== t && !base.includes(stemmed) ? [...base, stemmed] : base;
  });
  const phrase = terms.join("-");
  const minPartialMatches = Math.ceil(groups.length / 2);

  function score(s: Skill) {
    const id = s.id.toLowerCase();
    const name = s.name.toLowerCase();
    const idTokens = id.split(tokenSplit);
    const nameTokens = name === id ? idTokens : name.split(tokenSplit);
    const hasToken = (t: string) => idTokens.includes(t) || (nameTokens !== idTokens && nameTokens.includes(t));

    let points = id === phrase || name === phrase ? 1000 : 0;
    let details: string | undefined;
    let matched = 0;
    let idHits = 0;

    for (const group of groups) {
      if (group.some(hasToken)) {
        points += 150;
        matched++;
        idHits++;
      } else if (group.some(t => id.includes(t) || name.includes(t))) {
        points += 85;
        matched++;
        idHits++;
      } else if (group.some(t => s.tags.includes(t))) {
        points += 55;
        matched++;
      } else {
        details ??= [s.description, s.descriptionKo, s.descriptionJa, s.descriptionZh, s.source, s.repoUrl].join(" ").toLowerCase();
        if (group.some(t => details!.includes(t))) {
          points += 10;
          matched++;
        }
      }
    }

    if (matched === 0) return 0;
    if (groups.length === 1) {
      if (groups[0].some(t => id.includes(t))) points += 100;
      if (groups[0].some(t => id.startsWith(t + "-")) && roleSuffix.test(id)) points += 45;
      return points + Math.max(0, 30 - id.length);
    }

    if (matched === groups.length) {
      points += 400;
      if (groups.every(g => g.some(t => id.includes(t)))) points += 100;
    } else if (idHits >= 1 || matched >= minPartialMatches) {
      points = Math.round(points * (matched / groups.length));
    } else {
      return 0;
    }

    return points + Math.max(0, 30 - id.length);
  }

  return { terms, score };
}

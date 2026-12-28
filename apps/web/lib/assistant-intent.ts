/**
 * 웹 검색 도우미(HelpAssistant)에서 인사·일반 설명·사용법 문의 같은 비검색 질문을
 * 판별해 불필요한 키워드 필터링 및 설치 제안을 차단한다.
 */

const GREETING_RE =
  /^(?:안녕(?:하세요|하십니까)?|반가워(?:요)?|하이|헬로|hi|hello|hey|good\s+(?:morning|afternoon|evening)|thanks?(?:\s+you)?|thank\s+you|고마워(?:요)?|감사(?:합니다|해요)?|잘\s*있어|바이|bye)[!.~?\s]*$/i;

const EXPLICIT_SEARCH_RE =
  /(?:추천|찾아|검색|스킬|설치|\bfind\b|\bsearch\b|\brecommend\b|\binstall\b|\bskills?\b|\bplugins?\b|\bagents?\b|\bmcp\b|\bhooks?\b|\btools?\b|에이전트|플러그인|도구)/i;

const GENERAL_QUESTION_RE =
  /(?:뭐야|뭔가요|무엇인가요|무엇이야|어떻게\s*사용|사용법|설명해|차이점|알려줘|what\s+is|how\s+does|how\s+to\s+use|explain)/i;

export function isNonSearchPrompt(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return true;
  if (GREETING_RE.test(trimmed)) return true;
  if (GENERAL_QUESTION_RE.test(trimmed) && !EXPLICIT_SEARCH_RE.test(trimmed)) return true;
  return false;
}

export interface AssistantDirectives {
  intent: "chat" | "search";
  keywords: string[];
  picks: string[];
}

export function parseAssistantDirectives(
  content: string,
  validIds: Set<string>,
  suppressSearch = false,
): AssistantDirectives {
  const lines = content.split("\n").reverse().map(l => l.trim());
  const intentLine = lines.find(l => /^INTENT:/i.test(l));
  const declaredChat = intentLine ? /\bchat\b/i.test(intentLine.slice(7)) : false;

  if (suppressSearch || declaredChat) {
    return { intent: "chat", keywords: [], picks: [] };
  }

  const kwLine = lines.find(l => /^KEYWORDS:/i.test(l));
  const keywords = kwLine
    ? kwLine.slice(9)
        .split(/[,]/)
        .map(k => k.toLowerCase().trim())
        .filter(Boolean)
        .slice(0, 5)
    : [];

  const pickLine = lines.find(l => /^PICKS:/i.test(l));
  const picks = pickLine && validIds.size > 0
    ? pickLine.slice(6)
        .split(/[,]/)
        .map(k => k.trim())
        .filter(k => validIds.has(k))
        .slice(0, 6)
    : [];

  return { intent: "search", keywords, picks };
}

import type { ReactNode } from "react";

/** 인라인 마크다운: `code`, **bold**, *italic* */
function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const token = m[0];
    const key = `${keyPrefix}-${i++}`;
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="mono rounded bg-zinc-100 px-1 py-0.5 text-[0.85em] dark:bg-zinc-800"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = m.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/**
 * 의존성 없는 미니 마크다운 렌더러 — SKILL.md 미리보기용
 * (제목, 리스트, 코드펜스, 인용문, 문단만 지원)
 */
export function renderMarkdown(md: string): ReactNode[] {
  const lines = md.replace(/^---[\s\S]*?---\n?/, "").split("\n"); // frontmatter 제거
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 코드펜스
    if (line.startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      out.push(
        <pre
          key={key++}
          className="mono my-3 overflow-x-auto rounded-md bg-zinc-950 p-3 text-xs leading-relaxed text-zinc-200"
        >
          <code>{buf.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // 제목
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      const cls =
        level === 1
          ? "mt-5 mb-2 text-lg font-bold"
          : level === 2
            ? "mt-4 mb-2 text-base font-bold"
            : "mt-3 mb-1.5 text-sm font-semibold";
      out.push(
        <p key={key++} className={cls}>
          {inline(h[2], `h${key}`)}
        </p>
      );
      i++;
      continue;
    }

    // 인용문
    if (line.startsWith("> ")) {
      out.push(
        <blockquote
          key={key++}
          className="my-2 border-l-2 border-zinc-300 pl-3 text-xs text-zinc-500 dark:border-zinc-600 dark:text-zinc-400"
        >
          {inline(line.slice(2), `q${key}`)}
        </blockquote>
      );
      i++;
      continue;
    }

    // 리스트
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ""));
        i++;
      }
      out.push(
        <ul key={key++} className="my-2 list-disc space-y-1 pl-5 text-sm">
          {items.map((it, j) => (
            <li key={j}>{inline(it, `l${key}-${j}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // 빈 줄
    if (line.trim() === "") {
      i++;
      continue;
    }

    // 문단
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].startsWith("#") &&
      !lines[i].startsWith("```") &&
      !lines[i].startsWith("> ") &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
    ) {
      para.push(lines[i]);
      i++;
    }
    out.push(
      <p key={key++} className="my-2 text-sm leading-relaxed">
        {inline(para.join(" "), `p${key}`)}
      </p>
    );
  }

  return out;
}

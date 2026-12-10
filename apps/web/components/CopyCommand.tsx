"use client";

import { useState } from "react";

/**
 * 타깃 도구 탭 + 원클릭 복사 설치 명령어 박스
 */
export function CopyCommand({
  skillId,
  targets,
}: {
  skillId: string;
  targets: string[];
}) {
  const [active, setActive] = useState(targets[0] ?? "claude");
  const [copied, setCopied] = useState(false);

  const command = `npx @skpm/cli add ${skillId} --target ${active}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 클립보드 불가 환경 무시
    }
  }

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-3 flex flex-wrap gap-1.5">
        {targets.map((t) => (
          <button
            key={t}
            onClick={() => setActive(t)}
            className={`mono rounded-md px-2.5 py-1 text-xs transition ${
              active === t
                ? "bg-blue-600 text-white"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 rounded-md bg-zinc-950 px-3 py-2.5 dark:bg-black">
        <code className="mono flex-1 overflow-x-auto whitespace-nowrap text-sm text-emerald-400">
          <span className="select-none text-zinc-500">$ </span>
          {command}
        </code>
        <button
          onClick={copy}
          className={`mono shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition ${
            copied
              ? "bg-emerald-600 text-white"
              : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
          }`}
        >
          {copied ? "복사됨 ✓" : "복사"}
        </button>
      </div>
    </div>
  );
}

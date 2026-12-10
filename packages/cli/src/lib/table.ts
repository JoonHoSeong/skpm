/**
 * 의존성 없는 미니멀 터미널 테이블 렌더러
 */
export interface Column {
  header: string;
}

export function renderTable(columns: Column[], rows: string[][]): string {
  const widths = columns.map((c, i) =>
    Math.max(c.header.length, ...rows.map((r) => (r[i] ?? "").length), 0)
  );
  const line = (l: string, m: string, r: string) =>
    l + widths.map((w) => "─".repeat(w + 2)).join(m) + r;

  const fmt = (cells: string[]) =>
    "│" +
    cells
      .map((cell, i) => ` ${cell.slice(0, widths[i])}`.padEnd(widths[i] + 2))
      .join("│") +
    "│";

  return [
    line("┌", "┬", "┐"),
    fmt(columns.map((c) => c.header)),
    line("├", "┼", "┤"),
    ...rows.map((r) => fmt(r)),
    line("└", "┴", "┘"),
  ].join("\n");
}

/** 긴 텍스트를 지정 길이로 자르고 … 표시 */
export function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + "…";
}

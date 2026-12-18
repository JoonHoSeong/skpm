function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[b.length];
}

export function suggestSkillIds(input: string, skills: { id: string }[], limit = 3): string[] {
  const q = input.toLowerCase();
  const qTokens = q.split("-").filter(Boolean);
  const maxDist = Math.max(3, Math.floor(q.length * 0.4));

  return skills
    .map((s) => {
      const id = s.id.toLowerCase();
      const dist = levenshtein(q, id);
      const contains = id.includes(q) || q.includes(id);
      const overlap = qTokens.filter((t) => id.split("-").includes(t)).length;
      if (!contains && overlap === 0 && dist > maxDist) return null;
      const rank = (contains ? 0 : 100) - overlap * 20 + dist;
      return { id: s.id, rank };
    })
    .filter((entry): entry is { id: string; rank: number } => entry !== null)
    .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((entry) => entry.id);
}

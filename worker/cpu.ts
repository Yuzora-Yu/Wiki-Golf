import type { Article, CpuLevel } from '../shared/game';
import { article, backlinks } from './wiki';
// A bounded, sequential link search. No paid AI API and no fabricated moves.
export async function chooseCpuLink(
  current: Article,
  goal: string,
  visited: string[],
  level: CpuLevel,
): Promise<string | null> {
  const links = current.links.filter((t) => !visited.includes(t));
  if (current.links.includes(goal)) return goal;
  if (!links.length) return null;
  const incoming = new Set(await backlinks(goal).catch(() => []));
  const bridge = links.find((t) => incoming.has(t));
  if (bridge) return bridge;
  const goalChars = new Set([...goal].filter((c) => /[^\s\d（）()・]/u.test(c)));
  const score = (t: string) =>
    [...t].reduce((n, c) => n + Number(goalChars.has(c)), 0) / Math.sqrt(t.length);
  const ordered = links
    .map((title, i) => ({ title, score: score(title), i }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const budget = { easy: 0, normal: 3, hard: 6 }[level];
  for (const candidate of ordered.slice(0, budget)) {
    try {
      const next = await article(candidate.title);
      if (next.links.includes(goal) || next.links.some((t) => incoming.has(t)))
        return candidate.title;
    } catch {
      /* Try another link if a candidate cannot be read. */
    }
  }
  // Rotate through varied links when the goal gives no obvious clue.
  return (
    ordered.find((c) => c.score > 0)?.title ??
    links[(visited.length * 17 + goal.length * 7) % links.length]
  );
}

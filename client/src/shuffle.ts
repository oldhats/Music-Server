// Fisher-Yates: returns a shuffled copy, every ordering equally likely.
export function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)); // 0..i inclusive
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

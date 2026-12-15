const key = 'novel-workshop-positions';
type Position = { book: string; chapter: string };

function positions(): Position[] {
  try {
    const data: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(data)
      ? data.filter(p => typeof p?.book === 'string' && typeof p?.chapter === 'string')
      : [];
  } catch {
    return [];
  }
}

export function rememberChapter(book: string, chapter: string): void {
  const entries = positions().filter(p => p.book !== book);
  window.novelWorkshop.app.savePreference(key, JSON.stringify([{ book, chapter }, ...entries].slice(0, 36)));
}

export function lastChapter(book: string): string | undefined {
  return positions().find(p => p.book === book)?.chapter;
}

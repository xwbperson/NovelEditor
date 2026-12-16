// A bounded LCS keeps inserted paragraphs from shifting every subsequent comparison.
export function compareParagraphs(current: string, other: string) {
  const a = current.split('\n'),
    b = other.split('\n');
  const rows: { left?: string; right?: string; same: boolean }[] = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && a[i] === b[j]) {
      rows.push({ left: a[i++], right: b[j++], same: true });
      continue;
    }
    if (i === a.length) {
      rows.push({ right: b[j++], same: false });
      continue;
    }
    if (j === b.length) {
      rows.push({ left: a[i++], same: false });
      continue;
    }
    const n = Math.min(a.length - i, 96),
      m = Math.min(b.length - j, 96);
    const score = new Uint8Array((n + 1) * (m + 1));
    const at = (x: number, y: number) => score[x * (m + 1) + y]!;
    for (let x = n - 1; x >= 0; x--)
      for (let y = m - 1; y >= 0; y--)
        score[x * (m + 1) + y] =
          a[i + x] === b[j + y] ? 1 + at(x + 1, y + 1) : Math.max(at(x + 1, y), at(x, y + 1));
    let x = 0,
      y = 0;
    while (x < n && y < m && a[i + x] !== b[j + y]) {
      if (!at(x, y)) {
        x = n;
        y = m;
        break;
      }
      if (at(x + 1, y) >= at(x, y + 1)) x++;
      else y++;
    }
    for (let k = 0; k < Math.max(x, y); k++)
      rows.push({ left: k < x ? a[i + k] : undefined, right: k < y ? b[j + k] : undefined, same: false });
    i += x;
    j += y;
  }
  return rows;
}

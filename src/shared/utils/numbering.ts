export function volumePrefix(order: number): string {
  return `第${order}卷`;
}

export function chapterPrefix(order: number): string {
  return `第${order}章`;
}

export function sanitizeVolumeName(rawName?: string): string {
  return (rawName ?? '')
    .trim()
    .replace(/^第(?:\d+|[零〇一二三四五六七八九十百千万]+)卷\s*/u, '')
    .trim();
}

export function sanitizeChapterName(rawName?: string): string {
  return (rawName ?? '')
    .trim()
    .replace(/^第(?:\d+|[零〇一二三四五六七八九十百千万]+)章\s*/u, '')
    .trim();
}

export function volumeDisplayTitle(order: number, rawName?: string): string {
  const volumeName = sanitizeVolumeName(rawName);
  const prefix = volumePrefix(order);
  return volumeName ? `${prefix} ${volumeName}` : prefix;
}

export function chapterDisplayTitle(order: number, rawName?: string): string {
  const chapterName = sanitizeChapterName(rawName);
  const prefix = chapterPrefix(order);
  return chapterName ? `${prefix} ${chapterName}` : prefix;
}

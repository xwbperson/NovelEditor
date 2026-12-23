import type { TiptapDoc } from '../types/domain';

export const EMPTY_TIPTAP_DOC: TiptapDoc = {
  type: 'doc',
  content: [
    {
      type: 'paragraph'
    }
  ]
};

type TiptapNode = {
  type?: string;
  text?: string;
  content?: TiptapNode[];
  [key: string]: unknown;
};

const BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'listItem',
  'hardBreak',
  'codeBlock',
  'horizontalRule'
]);

export function normalizeTiptapDoc(contentJson: unknown): TiptapDoc {
  if (!contentJson || typeof contentJson !== 'object') {
    return EMPTY_TIPTAP_DOC;
  }

  const candidate = contentJson as Partial<TiptapDoc>;
  if (candidate.type !== 'doc') {
    return EMPTY_TIPTAP_DOC;
  }

  return {
    type: 'doc',
    content: Array.isArray(candidate.content) ? candidate.content : []
  };
}

export function extractPlainText(contentJson: unknown): string {
  const doc = normalizeTiptapDoc(contentJson);
  const lines: string[] = [];
  let currentLine = '';

  const flushLine = (): void => {
    if (currentLine.length > 0) {
      lines.push(currentLine);
      currentLine = '';
    }
  };

  const walk = (node: TiptapNode): void => {
    if (typeof node.text === 'string') {
      currentLine += node.text;
    }

    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child);
      }
    }

    if (node.type && BLOCK_TYPES.has(node.type)) {
      flushLine();
    }
  };

  for (const node of (doc.content ?? []) as TiptapNode[]) {
    walk(node);
  }
  flushLine();

  return lines.join('\n').trim();
}

export function countWritingCharacters(text: string): number {
  let count=0;
  for(const char of text)if(!/\s/u.test(char))count++;
  return count;
}

export function countTiptapWords(contentJson: unknown): number {
  return countWritingCharacters(extractPlainText(contentJson));
}

export function countTiptapTextMatches(
  contentJson: unknown,
  query: string,
  caseSensitive = false
): number {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) {
    return 0;
  }

  let count = 0;
  visitRuns(normalizeTiptapDoc(contentJson) as TiptapNode, text => {
    count += findStringMatchIndexes(text, normalizedQuery, caseSensitive).length;
  });
  return count;
}

// Adjacent text nodes can carry different marks. A break or block always ends a run.
function visitRuns(node: TiptapNode, visit: (text: string, leaves: TiptapNode[]) => void): void {
  let leaves: TiptapNode[] = [];
  const flush = () => {
    if (leaves.length) visit(leaves.map(leaf => leaf.text).join(''), leaves);
    leaves = [];
  };
  for (const child of node.content ?? []) {
    if (typeof child.text === 'string') leaves.push(child);
    else {
      flush();
      if (child.content) visitRuns(child, visit);
    }
  }
  flush();
}

export function replaceTiptapText(
  contentJson: unknown,
  query: string,
  replacement: string,
  caseSensitive = false
): { content: TiptapDoc; replacementCount: number } {
  const target = query.trim();
  const content = structuredClone(normalizeTiptapDoc(contentJson));
  let replacementCount = 0;
  if (!target) return { content, replacementCount };
  visitRuns(content as TiptapNode, (text, leaves) => {
    const hits = findStringMatchIndexes(text, target, caseSensitive);
    if (!hits.length) return;
    replacementCount += hits.length;
    // Emit the replacement in the first leaf of each hit, keeping both untouched ends.
    let offset = 0;
    let hit = 0;
    let cursor = 0;
    for (const leaf of leaves) {
      const end = offset + leaf.text!.length;
      const pieces: string[] = [];
      while (hit < hits.length && hits[hit]! < end) {
        const start = hits[hit++]!;
        pieces.push(text.slice(cursor, start), replacement);
        cursor = start + target.length;
      }
      if (cursor < end) pieces.push(text.slice(cursor, end));
      leaf.text = pieces.join('');
      cursor = Math.max(cursor, end);
      offset = end;
    }
  });
  const prune = (node: TiptapNode) => {
    if (!node.content) return;
    node.content = node.content.filter(child => child.text !== '');
    node.content.forEach(prune);
  };
  if (replacementCount) prune(content as TiptapNode);
  return { content, replacementCount };
}

export function createTextMatchSnippets(
  source: string,
  query: string,
  caseSensitive = false,
  maximum = 3
): string[] {
  const normalizedQuery = query.trim();
  if (!normalizedQuery || maximum <= 0) {
    return [];
  }

  const text = source.replace(/\s+/g, ' ').trim();
  return findStringMatchIndexes(text, normalizedQuery, caseSensitive)
    .slice(0, maximum)
    .map((index) => {
      const start = Math.max(0, index - 28);
      const end = Math.min(text.length, index + normalizedQuery.length + 52);
      return `${start > 0 ? '...' : ''}${text.slice(start, end)}${end < text.length ? '...' : ''}`;
    });
}

export function findStringMatchIndexes(
  source: string,
  query: string,
  caseSensitive = false
): number[] {
  if (!query) {
    return [];
  }

  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Keep offsets in the original string, even when lowercasing would change its length.
  const pattern = new RegExp(literal, caseSensitive ? 'gu' : 'giu');
  return Array.from(source.matchAll(pattern), match => match.index!);
}

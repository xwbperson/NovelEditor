import type { TiptapDoc } from '../types/domain';
import { countTiptapWords } from './tiptap';

type Inline = { type: string; text?: string };
type Block = { type: string; content?: Inline[] };

export type SplitPoint = { block: number; offset: number };

// Both preview and commit split the saved tree, never reconstructed plain text.
export function splitChapter(content: unknown, { block, offset }: SplitPoint) {
  const doc = content as TiptapDoc;
  const blocks = doc?.content as Block[];
  if (doc?.type !== 'doc' || !Array.isArray(blocks) || !Number.isSafeInteger(block) ||
      !Number.isSafeInteger(offset) || offset < 0) throw new Error('拆章位置无效');
  const paragraph = blocks[block];
  if (!paragraph || !['paragraph', 'heading'].includes(paragraph.type)) {
    throw new Error('请将光标放在普通段落或标题中，列表和引用将整体保留');
  }
  const before = blocks.slice(0, block);
  const after = blocks.slice(block + 1);
  const left: Inline[] = [];
  const right: Inline[] = [];
  let remaining = offset;
  for (const node of paragraph.content ?? []) {
    if (node.type !== 'hardBreak' && (node.type !== 'text' || typeof node.text !== 'string')) {
      throw new Error('当前段落含不支持拆分的内容');
    }
    const length = node.text?.length ?? 1;
    if (remaining <= 0) right.push(node);
    else if (remaining >= length) left.push(node);
    else if (node.text) {
      if (/[\uD800-\uDBFF]/.test(node.text[remaining - 1]!)) throw new Error('请将光标移到完整字符之后');
      left.push({ ...node, text: node.text.slice(0, remaining) });
      right.push({ ...node, text: node.text.slice(remaining) });
    }
    remaining -= length;
  }
  if (remaining > 0) throw new Error('正文位置已变化，请重新选择');
  if (left.length) before.push({ ...paragraph, content: left });
  if (right.length || !left.length) after.unshift({ ...paragraph, content: right });
  const first: TiptapDoc = { ...doc, content: before };
  const second: TiptapDoc = { ...doc, content: after };
  if (!countTiptapWords(first) || !countTiptapWords(second)) throw new Error('请在正文中间拆分，前后两章都需要有文字');
  return { first, second };
}

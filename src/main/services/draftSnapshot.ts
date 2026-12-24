import type { DraftInput } from '../../shared/types/recovery';
import { countWritingCharacters, extractPlainText } from '../../shared/utils/tiptap';
import { checkedContent } from './chapterHistory';

type Block = { json: string; words: number };
type Base = Pick<DraftInput, 'projectId' | 'chapterId' | 'draftId' | 'sequence'> & { blocks: Block[] };

// Only an acknowledged write can become the base of another patch. SQLite always gets a full document.
export class DraftSnapshot {
  private base?: Base;
  write(input: DraftInput, persist: (json: string, words: number) => void): boolean {
    const { projectId, chapterId, draftId, sequence, patch } = input;
    const doc = input.contentJson as { type: string; content: unknown[] };
    if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) throw new Error('草稿正文格式不正确');
    if (sequence === undefined && !patch) {
      const full = checkedContent(doc);
      persist(full.json, full.words);
      this.base = undefined;
      return true;
    }
    if (!Number.isSafeInteger(sequence) || !sequence || sequence < 1) throw new Error('草稿版本无效');
    const base = this.base;
    if (patch) {
      if (
        !base ||
        base.draftId !== draftId ||
        base.chapterId !== chapterId ||
        base.projectId !== projectId ||
        base.sequence !== sequence - 1
      )
        return false;
      if (
        !Number.isSafeInteger(patch.from) ||
        !Number.isSafeInteger(patch.remove) ||
        patch.from < 0 ||
        patch.remove < 0 ||
        patch.from + patch.remove > base.blocks.length
      )
        throw new Error('草稿范围无效');
    }
    const updated = doc.content.map((block) => {
      const words = countWritingCharacters(extractPlainText({ type: 'doc', content: [block] }));
      return { json: JSON.stringify(block), words };
    });
    const blocks =
      patch && base
        ? base.blocks.slice(0, patch.from).concat(updated, base.blocks.slice(patch.from + patch.remove))
        : updated;
    if (!blocks.length) throw new Error('草稿缺少正文段落');
    const json = '{"type":"doc","content":[' + blocks.map((block) => block.json).join(',') + ']}';
    persist(
      json,
      blocks.reduce((total, block) => total + block.words, 0)
    );
    this.base = { projectId, chapterId, draftId, sequence, blocks };
    return true;
  }
}

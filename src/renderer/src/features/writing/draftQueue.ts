import { changedBlocks } from './blockRange';
import type { Node } from '@tiptap/pm/model';
import type { DraftInput } from '@shared/types/recovery';

type Revision = { doc: Node; baseUpdatedAt: string };
type Target = Pick<DraftInput, 'projectId' | 'chapterId' | 'draftId'>;

// Immutable nodes outside the changed range retain their identity, even after an undo.
export function draftPayload(doc: Node, previous?: Node) {
  const { from, end, oldEnd } = changedBlocks(doc, previous);
  const content: unknown[] = [];
  for (let i = from; i < end; i++) content.push(doc.child(i).toJSON());
  return { contentJson: { type: 'doc', content }, patch: previous ? { from, remove: oldEnd - from } : undefined };
}

export class DraftQueue {
  private pending?: Revision;
  private running?: Promise<void>;
  private confirmed?: Node;
  private sequence = 0;
  constructor(
    private target: Target,
    private send: (input: DraftInput) => Promise<boolean>,
    private failed: (error: unknown) => void
  ) {}

  stage(doc: Node, baseUpdatedAt: string) {
    this.pending = { doc, baseUpdatedAt };
    if (!this.running) this.running = Promise.resolve().then(() => this.drain());
  }
  async flush() {
    while (this.running) await this.running;
  }
  private async drain() {
    while (this.pending) {
      const { doc, baseUpdatedAt } = this.pending;
      this.pending = undefined;
      const header = { ...this.target, baseUpdatedAt, sequence: ++this.sequence };
      try {
        const payload = draftPayload(doc, this.confirmed);
        let accepted = await this.send({ ...header, ...payload });
        if (!accepted && payload.patch) accepted = await this.send({ ...header, ...draftPayload(doc) });
        if (!accepted) throw new Error('无法确认草稿版本，请手动保存');
        this.confirmed = doc;
      } catch (error) {
        this.confirmed = undefined;
        this.failed(error);
      }
    }
    this.running = undefined;
  }
}

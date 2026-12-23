// One queue per chapter. A pending revision always supersedes a failed, older write.
export class SaveQueue<T> {
  private pending?: { content: T };
  private running?: Promise<void>;

  constructor(private readonly write: (content: T) => Promise<void>) {}

  stage(content: T): void {
    this.pending = { content };
  }

  async flush(): Promise<void> {
    while (this.pending || this.running) {
      if (!this.running) {
        const revision = this.pending!;
        this.pending = undefined;
        this.running = Promise.resolve().then(() => this.write(revision.content)).catch(error => {
          this.pending ??= revision;
          throw error;
        }).finally(() => { this.running = undefined; });
      }
      await this.running;
    }
  }
}

// The section queue owns retries. An intervening edit has already queued its own revision.
export async function saveAfterBody(
  flushBody: () => Promise<void>,
  isLatest: () => boolean,
  commit: () => Promise<void>
) {
  await flushBody();
  if (isLatest()) await commit();
}

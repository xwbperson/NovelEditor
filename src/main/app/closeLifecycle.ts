type CloseLifecycleCoordinatorOptions = {
  initialFallbackDelayMs: number;
  workingFallbackDelayMs: number;
  onFallback: () => void | Promise<void>;
  onForceClose: () => void;
};

export class CloseLifecycleCoordinator {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private fallbackRunning = false;
  private generation = 0;

  constructor(private readonly options: CloseLifecycleCoordinatorOptions) {}

  begin(): void {
    this.schedule(this.options.initialFallbackDelayMs);
  }

  markWorking(): void {
    this.schedule(this.options.workingFallbackDelayMs);
  }

  complete(): void {
    this.cancel();
    this.options.onForceClose();
  }

  cancel(): void {
    this.generation++;
    this.clear();
    this.fallbackRunning = false;
  }

  private schedule(delayMs: number): void {
    this.cancel();
    this.timer = setTimeout(() => {
      void this.runFallback();
    }, delayMs);
  }

  private clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private async runFallback(): Promise<void> {
    if (this.fallbackRunning) {
      return;
    }
    const generation = this.generation;
    this.fallbackRunning = true;
    this.clear();
    try {
      await this.options.onFallback();
    } finally {
      if (generation === this.generation) this.options.onForceClose();
    }
  }
}

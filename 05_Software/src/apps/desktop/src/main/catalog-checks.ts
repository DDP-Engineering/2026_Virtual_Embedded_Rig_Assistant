export const CATALOG_CHECK_MS = 24 * 60 * 60 * 1000;

export class CatalogChecks {
  private timer: ReturnType<typeof setInterval> | undefined;
  private scheduled: number | undefined;
  private running = false;
  constructor(
    private readonly options: {
      check: () => Promise<unknown>;
      enabled: () => boolean;
      intervalMs?: number | (() => number);
    },
  ) {}
  private interval(): number {
    const value =
      typeof this.options.intervalMs === "function" ? this.options.intervalMs() : this.options.intervalMs;
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : CATALOG_CHECK_MS;
  }
  private schedule(): void {
    this.scheduled = this.interval();
    this.timer = setInterval(() => this.tick(), this.scheduled);
  }
  private tick(): void {
    if (this.running || !this.options.enabled()) return;
    this.running = true;
    void this.options
      .check()
      .catch(() => {})
      .finally(() => {
        this.running = false;
      });
  }
  start(): void {
    if (this.timer) return;
    this.schedule();
    this.tick();
  }
  settingsChanged(): void {
    if (!this.timer || this.interval() === this.scheduled) return;
    clearInterval(this.timer);
    this.schedule();
  }
  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}

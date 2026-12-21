import type { TurnCapacity, VeraError } from "@vera/shared";

export interface TurnSlot {
  release(): void;
}

export interface TurnAdmission {
  acquire(): TurnSlot | undefined;
  state(): TurnCapacity;
}

export function turnLimitError(limit: number): VeraError {
  return { code: "TURN_LIMIT", messageKey: "errors.TURN_LIMIT", params: { limit } };
}

export class TurnLimit implements TurnAdmission {
  private active = 0;
  private announced: number | undefined;
  constructor(
    private readonly options: {
      limit: () => number;
      changed?: (state: TurnCapacity) => void;
    },
  ) {}
  state(): TurnCapacity {
    return { active: this.active, limit: this.options.limit() };
  }
  acquire(): TurnSlot | undefined {
    if (this.active >= this.options.limit()) return undefined;
    this.active++;
    this.notify();
    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        this.active--;
        this.notify();
      },
    };
  }
  refresh(): void {
    try {
      if (this.options.limit() === this.announced) return;
    } catch {
      return;
    }
    this.notify();
  }
  private notify(): void {
    try {
      const state = this.state();
      this.announced = state.limit;
      this.options.changed?.(state);
    } catch {}
  }
}

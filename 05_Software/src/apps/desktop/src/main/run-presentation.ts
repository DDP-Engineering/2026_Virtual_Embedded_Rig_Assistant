import type { ProgramRunner } from "@vera/core";
import { type PluginProgramStatus, veraError, type WorkbenchSnapshot } from "@vera/shared";

/** A log opened in a tab is read and sent over IPC whole; a longer one shows this tail. */
const FULL_LOG_BYTES = 8 * 1024 * 1024;
/** A Runs row shows the last 12,000 characters: at most 4 bytes each in UTF-8. */
export const PREVIEW_LOG_BYTES = 48 * 1024;

/** Reads host run data for the workbench the window shows. */
export class RunPresentation {
  constructor(
    private readonly host: {
      current(): WorkbenchSnapshot;
      runner: Pick<ProgramRunner, "list" | "log">;
    },
  ) {}

  private owner(id: string) {
    let current: WorkbenchSnapshot;
    try {
      current = this.host.current();
    } catch {
      throw veraError("CONFLICT");
    }
    if (current.config.id !== id) throw veraError("CONFLICT");
    return current;
  }

  /** The owner must still be shown, at the same folder, when a read finishes. */
  private same(owner: WorkbenchSnapshot) {
    if (this.owner(owner.config.id).folder !== owner.folder) throw veraError("CONFLICT");
  }

  async list(id: string) {
    const owner = this.owner(id);
    const runs = await this.host.runner.list(owner.folder);
    this.same(owner);
    return { runs };
  }

  async log(id: string, runId: string, size?: "full" | "preview") {
    const owner = this.owner(id);
    const log = await this.host.runner.log(
      owner.folder,
      runId,
      size === "full" ? FULL_LOG_BYTES : size === "preview" ? PREVIEW_LOG_BYTES : undefined,
    );
    this.same(owner);
    return log;
  }

  async statuses(read: () => Promise<PluginProgramStatus[]>, id?: string) {
    const owner = id === undefined ? undefined : this.owner(id);
    const statuses = await read();
    if (owner) this.same(owner);
    return statuses;
  }
}

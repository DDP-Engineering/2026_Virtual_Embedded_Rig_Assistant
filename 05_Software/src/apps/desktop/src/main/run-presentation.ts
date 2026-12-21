import type { ProgramRunner } from "@vera/core";
import { type PluginProgramStatus, veraError, type WorkbenchSnapshot } from "@vera/shared";

const FULL_LOG_BYTES = 8 * 1024 * 1024;
export const PREVIEW_LOG_BYTES = 48 * 1024;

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

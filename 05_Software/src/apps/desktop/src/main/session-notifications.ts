import { randomUUID } from "node:crypto";
import type { LiveSessionActivity } from "@vera/core";
import {
  type ActivitySessionTarget,
  type HelpLanguage,
  type NotificationSample,
  type Settings,
  sessionIdSchema,
  workbenchIdSchema,
} from "@vera/shared";
import type { NotificationConstructorOptions } from "electron";
import { notificationOptions } from "./session-notification-copy.js";

type Workbench = { folder: string; config: { id: string } };
type NativeNotice = {
  on(event: "show" | "click" | "close" | "failed", listener: () => void): unknown;
  show(): void;
  close(): void;
};

type WindowState = { minimized: boolean; visible: boolean; focused: boolean };
type NotificationKind = Parameters<typeof notificationOptions>[0];

export interface NotificationTarget {
  folder: string;
  workbenchId: string;
  sessionId: string;
  pending?: () => boolean;
  questionId?: string;
  aboutPlan?: true;
}

const inForeground = (window: WindowState) => window.visible && !window.minimized && window.focused;

const MAX_SEEN = 2000;
const MAX_LIVE = 100;
function trim<T>(set: Set<T>, max: number, drop?: (value: T) => void): void {
  for (const value of set) {
    if (set.size <= max) return;
    set.delete(value);
    drop?.(value);
  }
}

export class SessionNotifications {
  private readonly seen = new Set<string>();
  private readonly requests = new Map<string, (() => void) | undefined>();
  private readonly live = new Set<NativeNotice>();
  private activation?: { token: string; key: string; target: NotificationTarget } | undefined;
  constructor(
    private readonly host: {
      platform: string;
      portable: boolean;
      preferences: () => Settings["notifications"];
      language: () => HelpLanguage;
      window: () => WindowState | undefined;
      shownSession?: () => ActivitySessionTarget | undefined;
      supported: () => boolean;
      create: (options: NotificationConstructorOptions) => NativeNotice;
      /** Shows the window. The token stands for what the clicked notification opens, if anything. */
      activate: (token?: string) => void;
      playSound: (sound: NotificationSample) => void;
      failed: () => void;
    },
  ) {}

  observe(workbench: Workbench, sessionId: string, event: LiveSessionActivity): void {
    if (this.host.platform === "win32" && this.host.portable) return;
    const workbenchId = workbench.config.id;
    if (!workbenchIdSchema.safeParse(workbenchId).success || !sessionIdSchema.safeParse(sessionId).success)
      return;
    const kind =
      event.type === "turn.completed" ? "completion" : "questionId" in event ? "question" : "approval";
    const id =
      "questionId" in event ? event.questionId : "approvalId" in event ? event.approvalId : event.turnId;
    const key = JSON.stringify([workbench.folder, workbenchId, sessionId, kind, id]);
    if (event.type === "approval.decided" || event.type === "question.settled") {
      this.seen.add(key);
      trim(this.seen, MAX_SEEN);
      if (this.activation?.key === key) this.activation = undefined;
      const settle = this.requests.get(key);
      this.requests.delete(key);
      settle?.();
      return;
    }
    if (!this.isNew(key)) return;
    const target: NotificationTarget = {
      folder: workbench.folder,
      workbenchId,
      sessionId,
      ...("pending" in event && { pending: event.pending }),
      ...(event.type === "question.requested" && { questionId: event.questionId }),
      ...(event.type === "question.requested" && event.aboutPlan && { aboutPlan: event.aboutPlan }),
    };
    if (target.pending) this.requests.set(key, undefined);
    queueMicrotask(() => {
      if (target.pending && !this.requests.delete(key)) return;
      try {
        const window = this.host.window();
        if (!window) return;
        const shown = target.aboutPlan ? this.host.shownSession?.() : undefined;
        const awayFromPlan =
          target.aboutPlan &&
          (shown?.sessionId !== sessionId ||
            shown.workbenchId !== workbenchId ||
            shown.folder !== workbench.folder);
        const preferences = this.host.preferences();
        const eligible =
          kind === "completion"
            ? this.announcesEnds(window)
            : (!inForeground(window) || awayFromPlan) &&
              (kind === "question" ? preferences.questionRequests : preferences.approvalRequests) &&
              target.pending?.();
        if (eligible && this.host.supported()) this.show(target.aboutPlan ? "plan" : kind, key, target);
      } catch {
        this.reportFailure();
      }
    });
  }

  /** Announces a scheduled run that failed, by the preference for finished replies. */
  runFailed(runId: string, session?: NotificationTarget): void {
    if (this.host.platform === "win32" && this.host.portable) return;
    const key = JSON.stringify(["run", runId]);
    if (!this.isNew(key)) return;
    try {
      const window = this.host.window();
      if (window && this.announcesEnds(window) && this.host.supported()) this.show("failure", key, session);
    } catch {
      this.reportFailure();
    }
  }

  private isNew(key: string): boolean {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    trim(this.seen, MAX_SEEN);
    return true;
  }

  private announcesEnds(window: WindowState): boolean {
    const { turnCompletion } = this.host.preferences();
    return turnCompletion === "always" || (turnCompletion === "background" && !inForeground(window));
  }

  takeActivation(token: string): NotificationTarget | undefined {
    const activation = this.activation;
    if (!activation || activation.token !== token) return undefined;
    this.activation = undefined;
    return activation.target.pending?.() === false ? undefined : activation.target;
  }

  private show(kind: NotificationKind, key: string, target?: NotificationTarget): void {
    const token = randomUUID();
    const notice = this.host.create(
      notificationOptions(kind, this.host.language(), token.replaceAll("-", ""), this.host.platform),
    );
    let shown = false;
    let resolved = false;
    let clicked = false;
    const release = () => {
      this.live.delete(notice);
      this.requests.delete(key);
    };
    const dismiss = () => {
      release();
      try {
        notice.close();
      } catch {
        this.reportFailure();
      }
    };
    if (target?.pending) {
      this.requests.set(key, () => {
        resolved = true;
        if (shown) queueMicrotask(dismiss);
      });
    }
    this.live.add(notice);
    trim(this.live, MAX_LIVE);
    try {
      notice.on("show", () => {
        if (shown || !this.live.has(notice)) return;
        shown = true;
        if (resolved) {
          queueMicrotask(dismiss);
          return;
        }
        try {
          const { sound } = this.host.preferences();
          if (sound && sound !== "off" && target?.pending?.() !== false) this.host.playSound(sound);
        } catch {
          this.reportFailure();
        }
      });
      notice.on("failed", () => {
        if (!this.live.has(notice)) return;
        release();
        this.reportFailure();
      });
      notice.on("close", () => {
        if (this.host.platform !== "win32") release();
      });
      notice.on("click", () => {
        if (clicked || resolved || !this.live.has(notice)) return;
        clicked = true;
        if (!target?.pending) release();
        try {
          if (!this.host.window() || target?.pending?.() === false) return;
          if (target) this.activation = { token, key, target };
          this.host.activate(target && token);
        } catch {
          this.activation = undefined;
          this.reportFailure();
        }
      });
      notice.show();
    } catch (error) {
      release();
      throw error;
    }
  }

  private reportFailure(): void {
    try {
      this.host.failed();
    } catch {}
  }
}

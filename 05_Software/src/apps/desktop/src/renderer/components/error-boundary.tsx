import { Component, type ErrorInfo, type ReactNode } from "react";
import { api } from "../api/index.js";
import i18next from "../i18n.js";

export function stackComponents(stack: string | null | undefined): string[] {
  const names: string[] = [];
  for (const line of (stack ?? "").split(/\r?\n/)) {
    const name = /^\s*(?:at|in)\s+([\w$.]{1,80})(?:\s|$)/.exec(line)?.[1];
    if (name && names.length < 20) names.push(name);
  }
  return names;
}

export class ErrorBoundary extends Component<{ children?: ReactNode; panel?: boolean }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    const failure = error instanceof Error ? error : undefined;
    void api
      .invoke("app.renderError", {
        ...(failure && /^[\w.-]{1,80}$/.test(failure.name) && { name: failure.name }),
        message:
          String(failure?.message ?? error)
            .split(/[\r\n]/, 1)[0]
            ?.slice(0, 512) ?? "",
        components: stackComponents(info.componentStack),
        panel: this.props.panel === true,
      })
      .catch(() => {});
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.panel)
      return (
        <div className="render-error render-error-panel" role="alert">
          <p>{i18next.t("renderError.panel")}</p>
          <button type="button" onClick={() => this.setState({ failed: false })}>
            {i18next.t("renderError.retry")}
          </button>
        </div>
      );
    return (
      <div className="render-error" role="alert">
        <p>{i18next.t("renderError.message")}</p>
        <button type="button" className="primary" onClick={() => window.location.reload()}>
          {i18next.t("renderError.reload")}
        </button>
      </div>
    );
  }
}

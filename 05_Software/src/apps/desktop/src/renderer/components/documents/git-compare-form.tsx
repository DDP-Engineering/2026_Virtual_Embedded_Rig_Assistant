import { useQuery } from "@tanstack/react-query";
import type { Request } from "@vera/shared";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { dateLocale } from "../../lib/date-locale.js";
import { ErrorMessage } from "../error-message.js";

export type GitSelection =
  | { kind: "branches"; branchId: string; refId: string }
  | { kind: "commits"; baseId: string; targetId: string };

export function GitCompareForm({
  scope,
  previous,
  close,
  compare,
}: {
  scope: Request<"git.branchTips">;
  previous: GitSelection | undefined;
  close: () => void;
  compare: (selection: GitSelection) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [kind, setKind] = useState<GitSelection["kind"]>(previous?.kind ?? "branches");
  const [refId, setBranch] = useState(previous?.kind === "branches" ? previous.refId : "");
  const [baseId, setBase] = useState(previous?.kind === "commits" ? previous.baseId : "");
  const [targetId, setTarget] = useState(previous?.kind === "commits" ? previous.targetId : "");
  const tips = useQuery({
    queryKey: ["git.compare", scope.workbenchId, scope.indexLease, id, kind],
    queryFn: async () =>
      kind === "branches" ? api.invoke("git.branchTips", scope) : api.invoke("git.commitTips", scope),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const catalog = tips.data;
  const branches = catalog?.state === "ready" && "branches" in catalog ? catalog : undefined;
  const commits = catalog?.state === "ready" && "commits" in catalog ? catalog.commits : undefined;
  const branch = branches?.branches.find((entry) => entry.refId === refId);
  const base = commits?.find((entry) => entry.commitId === baseId);
  const target = targetId ? commits?.find((entry) => entry.commitId === targetId) : commits?.[0];
  const selection: GitSelection | undefined =
    kind === "branches"
      ? branch && { kind, branchId: branch.branchId, refId: branch.refId }
      : base && target && base.commitId !== target.commitId
        ? { kind, baseId: base.commitId, targetId: target.commitId }
        : undefined;
  const date = new Intl.DateTimeFormat(dateLocale(i18n.language), { dateStyle: "medium" });
  const status =
    catalog?.state === "unavailable"
      ? t("gitReview.unavailable")
      : catalog?.state === "truncated"
        ? t("gitReview.truncated")
        : catalog?.state === "empty"
          ? t("gitReview.noBranches")
          : catalog?.state === "unborn"
            ? t("gitReview.noCommits")
            : undefined;

  return (
    <form
      className="git-compare-form"
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => {
        event.preventDefault();
        if (selection && !tips.isFetching) compare(selection);
      }}
    >
      <h3 id={`${id}-title`}>{t("gitReview.compareTitle")}</h3>
      <div className="git-compare-field">
        <label htmlFor={`${id}-kind`}>{t("gitReview.comparisonType")}</label>
        <select
          id={`${id}-kind`}
          value={kind}
          onChange={(event) => setKind(event.target.value === "commits" ? "commits" : "branches")}
        >
          <option value="branches">{t("gitReview.branches")}</option>
          <option value="commits">{t("gitReview.commits")}</option>
        </select>
      </div>
      {tips.isFetching && <p role="status">{t("home.loading")}</p>}
      {tips.isError && <ErrorMessage error={tips.error} />}
      {status && <p role="status">{status}</p>}
      {branches && (
        <>
          <div className="git-compare-field">
            <label htmlFor={`${id}-base`}>{t("gitReview.base")}</label>
            <select
              id={`${id}-base`}
              value={branch?.refId ?? ""}
              onChange={(event) => setBranch(event.target.value)}
            >
              <option value="">{t("gitReview.selectBranch")}</option>
              {branches.branches.map(({ refId: value, label, remote }) => (
                <option key={value} value={value}>
                  {remote ? t("gitReview.cachedRef", { label }) : label}
                </option>
              ))}
            </select>
          </div>
          <p>
            {t("gitReview.head")} · <bdi>{branches.head.label}</bdi>{" "}
            <code>{branches.head.oid.slice(0, 7)}</code>
          </p>
        </>
      )}
      {commits &&
        [
          { role: "base", label: t("gitReview.baseCommit"), value: base?.commitId, set: setBase },
          { role: "target", label: t("gitReview.targetCommit"), value: target?.commitId, set: setTarget },
        ].map(({ role, label, value, set }) => (
          <div className="git-compare-field" key={role}>
            <label htmlFor={`${id}-${role}`}>{label}</label>
            <select id={`${id}-${role}`} value={value ?? ""} onChange={(event) => set(event.target.value)}>
              <option value="">{t("gitReview.selectCommit")}</option>
              {commits.map(({ commitId, oid, subject, date: timestamp }) => (
                <option key={commitId} value={commitId}>
                  {[subject, date.format(new Date(timestamp)), oid.slice(0, 7)].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </div>
        ))}
      <footer>
        <button type="button" onClick={close}>
          {t("workbench.cancel")}
        </button>
        <button type="submit" className="primary" disabled={!selection || tips.isFetching}>
          {t("gitReview.compare")}
        </button>
      </footer>
    </form>
  );
}

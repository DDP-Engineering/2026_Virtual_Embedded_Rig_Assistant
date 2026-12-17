import type { Response } from "@vera/shared";
import { useTranslation } from "react-i18next";
import { PatchDocument } from "./patch-document.js";

/** Use only the currently Display-projected comparison tips in tab labels. */
export function gitComparisonLabel(
  { base, head }: Pick<Response<"git.branchPatch">, "base" | "head">,
  commits: boolean,
) {
  const short = (label: string) => label.replace(/^refs\/(?:heads|remotes)\//, "");
  return commits
    ? `${base.oid.slice(0, 7)} → ${head.oid.slice(0, 7)}`
    : `${short(base.label)} → ${short(head.label)}`;
}

/** A pinned tree comparison uses the same central patch layout as local diffs. */
export function GitBranchPatchView({
  response,
  identity,
}: {
  response: Response<"git.branchPatch">;
  identity: string;
}) {
  const { t } = useTranslation();
  const { base, head, result } = response;
  const commits = response.comparison === "commits";
  const notice =
    result.state === "too-large"
      ? t("gitReview.truncated")
      : result.state === "binary"
        ? t("gitReview.binary")
        : result.state === "empty"
          ? t("gitReview.noPatch")
          : t("gitReview.unavailable");
  return (
    <PatchDocument
      path={response.displayPath}
      identity={identity}
      comparison={commits ? t("gitReview.commits") : t("gitReview.branches")}
      detail={
        <dl className="git-review-tips">
          <dt>{commits ? t("gitReview.baseCommit") : t("gitReview.base")}</dt>
          <dd>
            {!commits && (
              <>
                <bdi>{base.label}</bdi>{" "}
              </>
            )}
            <code>{base.oid}</code>
          </dd>
          <dt>{commits ? t("gitReview.targetCommit") : t("gitReview.head")}</dt>
          <dd>
            {!commits && (
              <>
                <bdi>{head.label}</bdi>{" "}
              </>
            )}
            <code>{head.oid}</code>
          </dd>
        </dl>
      }
      patch={result.state === "patch" ? result.patch : undefined}
      notice={notice}
    />
  );
}

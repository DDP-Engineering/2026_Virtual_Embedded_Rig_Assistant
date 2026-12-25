import { useTranslation } from "react-i18next";

const TITLE = "\0";

/** The line where a branch begins. The title is a link while the original session exists. */
export function BranchOrigin({ title, open }: { title: string; open?: (() => void) | undefined }) {
  const { t } = useTranslation();
  const name = title || t("chat.untitled");
  const [before, after] = t("chat.branchedFrom", { title: TITLE }).split(TITLE);
  return (
    <p className="branch-origin" data-branch-origin>
      <span>
        {before}
        {open ? (
          <button type="button" className="markdown-link" onClick={open}>
            {name}
          </button>
        ) : (
          name
        )}
        {after}
      </span>
    </p>
  );
}

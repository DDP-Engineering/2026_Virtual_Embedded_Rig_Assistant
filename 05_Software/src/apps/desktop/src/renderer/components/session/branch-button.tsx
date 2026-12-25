import { LoaderCircle, Split } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { previewText } from "./transcript-navigation.js";

export interface Branching {
  /** Branches before a turn, or at the end with null. Resolves with whether the branch was opened. */
  create: (beforeTurnId: string | null, takeMessage: boolean) => Promise<boolean>;
  disabled: boolean;
  /** A session operation runs. */
  busy: boolean;
}
/** Without a value there are no buttons. A context, so that a change redraws the buttons and not the messages. */
export const BranchingContext = createContext<Branching | undefined>(undefined);

export function BranchButton({
  beforeTurnId,
  takeMessage,
  text,
}: {
  beforeTurnId: string | null;
  takeMessage: boolean;
  text: string;
}) {
  const { t } = useTranslation();
  const branching = useContext(BranchingContext);
  const [creating, setCreating] = useState(false);
  if (!branching) return null;
  const { create, disabled, busy } = branching;
  const action = takeMessage ? t("chat.branchHere") : t("chat.branchAfterReply");
  const message = previewText(text);
  const Icon = creating ? LoaderCircle : Split;
  return (
    <>
      <button
        type="button"
        className="message-action branch-button"
        data-branch={takeMessage ? "message" : "reply"}
        title={action}
        aria-label={message ? t("chat.branchNamed", { action, message }) : action}
        aria-disabled={busy || undefined}
        aria-busy={creating || undefined}
        disabled={disabled}
        onClick={(event) => {
          // The second click of a double click can land on a button of the branch that the first one opened.
          if (busy || creating || event.detail > 1) return;
          setCreating(true);
          void create(beforeTurnId, takeMessage).finally(() => setCreating(false));
        }}
      >
        <Icon aria-hidden="true" className={creating ? "activity-spinner" : undefined} />
      </button>
      {creating && (
        <span className="sr-only" role="status" data-branch-status>
          {t("chat.creatingBranch")}
        </span>
      )}
    </>
  );
}

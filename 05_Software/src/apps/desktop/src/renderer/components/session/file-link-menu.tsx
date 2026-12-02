import { useQuery } from "@tanstack/react-query";
import { veraError } from "@vera/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { useDescribeDocument, useFileActions } from "../documents/file-actions.js";
import { TreeMenu } from "../documents/tree-menu.js";
import { TreeProperties } from "../documents/tree-properties.js";
import { ErrorMessage } from "../error-message.js";

/**
 * The context menu of a workbench file a message links to: the Files tree's own actions (Attach, Open in, Show in
 * Explorer, Copy, Properties), run through the same channels and checks. While a menu, its Properties dialog or the
 * last action's message is shown, this stays mounted beside the link.
 */
export function FileLinkMenu({
  workbenchId,
  path,
  at,
  close,
  restore,
}: {
  workbenchId: string;
  path: string;
  /** Where the menu opens; undefined once it closed (the message or dialog may still show). */
  at: { x: number; y: number } | undefined;
  close: () => void;
  /** Gives focus back to the link. */
  restore: () => void;
}) {
  const { t } = useTranslation();
  const [properties, setProperties] = useState(false);
  const actions = useFileActions(workbenchId, at ? path : undefined);
  const describe = useDescribeDocument();
  const documents = useQuery({
    queryKey: ["docs.list", workbenchId],
    enabled: properties,
    queryFn: async () => {
      const result = await api.invoke("docs.list", { workbenchId });
      if (result.workbenchId !== workbenchId) throw veraError("CONFLICT");
      return result.documents;
    },
  });
  // A link names a file the agent wrote about; whether VERA ignores it is checked where each action runs.
  const items = actions.items({ path, type: "file", ignored: false }, () => setProperties(true));
  return (
    <>
      {actions.error !== undefined && <ErrorMessage error={actions.error} />}
      {actions.notice && (
        <span role="status" className="file-link-status">
          {actions.notice}
        </span>
      )}
      {at && (
        <TreeMenu
          label={t("chat.fileLinkActions", { path })}
          x={at.x}
          y={at.y}
          items={items}
          close={(back) => {
            close();
            if (back) restore();
          }}
        />
      )}
      {properties && (
        <TreeProperties
          workbenchId={workbenchId}
          path={path}
          type="file"
          ignored={false}
          doc={documents.data?.find((doc) => doc.path === path)}
          count={0}
          describe={describe}
          close={() => {
            setProperties(false);
            restore();
          }}
        />
      )}
    </>
  );
}

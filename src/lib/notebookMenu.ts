import type { ActionMenuItem } from "./actionMenu";

export type NotebookMenuAction = "create" | "rename" | "move" | "share" | "archive" | "delete";

export type NotebookMenuItem = ActionMenuItem<NotebookMenuAction>;

/** What a notebook must expose for its sidebar menu to be built. */
export interface NotebookMenuSubject {
  owner_id: string;
}

/**
 * Sidebar actions for a notebook. Archive and unarchive are bulk note actions:
 * the notebook itself is never changed. Shared notebooks stay owner-controlled,
 * so their rows get no menu.
 */
export function notebookMenuItems(
  notebook: NotebookMenuSubject,
  currentUserId: string
): NotebookMenuItem[] {
  if (notebook.owner_id !== currentUserId) return [];

  return [
    { id: "create", label: "New sub-notebook…" },
    { id: "rename", label: "Rename…" },
    { id: "move", label: "Move to…" },
    { id: "share", label: "Share…" },
    { id: "archive", label: "Archive or restore…" },
    { id: "delete", label: "Delete notebook…", tone: "danger" },
  ];
}

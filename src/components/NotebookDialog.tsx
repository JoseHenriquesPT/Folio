import { useState, type FormEvent } from "react";
import { useSession } from "../auth/session";
import { useSupabase } from "../db/SupabaseProvider";
import {
  createNotebook, deleteNotebook, renameNotebook, reorderNotebooks,
  setNotebookArchived, type Notebook,
} from "../db/notebooks";
import { toMessage } from "../lib/errors";
import { formatNoteCount } from "../lib/format";
import { notebookBreadcrumb, notebookDescendantIds, ownedNotebooks, planNotebookDrop } from "../lib/notebooks";
import type { NotebookMenuAction } from "../lib/notebookMenu";
import Modal from "./Modal";
import ShareDialog from "./ShareDialog";
import { useToast } from "./ToastProvider";
import { useWorkspace } from "./WorkspaceProvider";

export type NotebookDialogRequest =
  | { action: "create"; target: Notebook | null }
  | { action: Exclude<NotebookMenuAction, "create">; target: Notebook };

const TITLES = {
  create: "New notebook", rename: "Rename notebook", move: "Move notebook",
  archive: "Archive or restore", delete: "Delete notebook",
};
const SUBMIT_LABELS = {
  create: "Create notebook", rename: "Save name", move: "Move notebook",
  delete: "Delete notebook",
};

export default function NotebookDialog({
  request, onClose, onCreated, onMoved, onDeleted,
}: {
  request: NotebookDialogRequest;
  onClose: () => void;
  onCreated: (notebook: Notebook) => void;
  onMoved: (parentId: string | null) => void;
  onDeleted: (id: string) => void;
}) {
  const { action, target } = request;
  const userId = useSession().user.id;
  const client = useSupabase();
  const toast = useToast();
  const { notebooks, refreshNotebooks } = useWorkspace();
  const [name, setName] = useState(action === "rename" ? target.name : "");
  const [destination, setDestination] = useState(target?.parent_id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (target && target.owner_id !== userId) return null;
  if (action === "share") {
    return (
      <ShareDialog
        open kind="notebook" targetId={target.id} targetName={target.name}
        ownerId={target.owner_id} currentUserId={userId} version={0}
        onClose={onClose} onChanged={refreshNotebooks}
      />
    );
  }

  const title = action === "create" && target ? "New sub-notebook" : TITLES[action];
  const owned = ownedNotebooks(notebooks, userId);
  const excluded = action === "move" ? notebookDescendantIds(owned, target.id) : null;
  const movePlan = action === "move" && destination !== (target.parent_id ?? "")
    ? planNotebookDrop(owned, target.id, destination || null, "inside")
    : null;
  const cleanName = name.trim();

  async function run(write: () => Promise<() => void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const finish = await write();
      await refreshNotebooks();
      onClose();
      finish();
    } catch (failure) {
      setError(toMessage(failure));
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (action === "create" && cleanName) {
      void run(async () => {
        const parentId = target?.id ?? null;
        const position = owned.reduce(
          (max, item) => item.parent_id === parentId ? Math.max(max, item.position) : max,
          -1,
        ) + 1;
        const created = await createNotebook(client, { name: cleanName, parentId, position });
        return () => {
          toast.push("Notebook created.", "success");
          onCreated(created);
        };
      });
    } else if (action === "rename" && cleanName && cleanName !== target.name) {
      void run(async () => {
        await renameNotebook(client, target.id, cleanName);
        return () => toast.push("Notebook renamed.", "success");
      });
    } else if (action === "move" && movePlan) {
      void run(async () => {
        await reorderNotebooks(client, movePlan.parentId, movePlan.orderedIds);
        return () => {
          toast.push(`Notebook moved ${movePlan.label}.`, "success");
          onMoved?.(movePlan.parentId);
        };
      });
    } else if (action === "delete") {
      void run(async () => {
        await deleteNotebook(client, target.id);
        return () => {
          toast.push("Notebook deleted. Its notes are in Unfiled.", "success");
          onDeleted(target.id);
        };
      });
    }
  }

  function archiveNotes(archived: boolean) {
    if (!target) return;
    void run(async () => {
      const count = await setNotebookArchived(client, target.id, archived);
      return () => toast.push(
        count
          ? `${archived ? "Archived" : "Restored"} ${formatNoteCount(count)} in “${target.name}”.`
          : `No ${archived ? "active notes to archive" : "archived notes to restore"} in “${target.name}”.`,
        count ? "success" : "info",
      );
    });
  }

  /** The form has nothing to submit until its own field says so. */
  function submitDisabled(): boolean {
    if (busy) return true;
    switch (action) {
      case "move": return !movePlan;
      case "create": return !cleanName;
      case "rename": return !cleanName || cleanName === target.name;
      default: return false;
    }
  }

  return (
    <Modal open title={title} onClose={busy ? undefined : onClose} manageFocus>
      <form className="notebook-form" onSubmit={submit} aria-busy={busy}>
        {target && (
          <p className="notebook-form-context">
            {action === "create" ? "Inside " : ""}
            <strong>{target.name}</strong>
          </p>
        )}
        {(action === "create" || action === "rename") && (
          <label>
            Notebook name
            <input data-initial-focus value={name} maxLength={120}
              onFocus={(event) => {
                if (action === "rename") event.currentTarget.select();
              }}
              onChange={(event) => setName(event.target.value)} required />
          </label>
        )}
        {action === "move" && (
          <>
            <label>
              Destination
              <select data-initial-focus value={destination}
                onChange={(event) => setDestination(event.target.value)}>
                <option value="">Top level</option>
                {owned.filter((item) => !excluded?.has(item.id))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {notebookBreadcrumb(owned, item.id).map((part) => part.name).join(" / ")}
                    </option>
                  ))}
              </select>
            </label>
            <p className="muted">Moving a notebook can change who has access through its parent.</p>
          </>
        )}
        {action === "delete" && (
          <p>Notes in this notebook move to Unfiled. Its direct sub-notebooks become top-level notebooks. No notes are deleted.</p>
        )}
        {action === "archive" && (
          <p>This affects this notebook and its sub-notebooks. Trashed notes are left alone, and the notebook stays in the sidebar.</p>
        )}
        {error && <p role="alert" className="danger-text">{error}</p>}
        <div className="notebook-form-actions">
          <button type="button" className="button ghost" data-initial-focus
            onClick={onClose} disabled={busy}>Cancel</button>
          {action === "archive" ? (
            <>
              <button type="button" className="button" disabled={busy}
                onClick={() => archiveNotes(false)}>Restore archived notes</button>
              <button type="button" className="button primary" disabled={busy}
                onClick={() => archiveNotes(true)}>Archive active notes</button>
            </>
          ) : (
            <button type="submit" className={`button ${action === "delete" ? "danger" : "primary"}`}
              disabled={submitDisabled()}>
              {busy ? "Working…" : SUBMIT_LABELS[action]}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

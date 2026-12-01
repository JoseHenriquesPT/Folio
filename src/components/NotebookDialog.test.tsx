import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Session } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { SessionContext } from "../auth/session";
import type { Notebook } from "../db/notebooks";
import { SupabaseProvider } from "../db/SupabaseProvider";
import { createFakeDb, methodCalls } from "../test/fakeDb";
import { TEST_ENV } from "../test/fakeSupabase";
import { ConfirmProvider } from "./ConfirmProvider";
import NotebookDialog, { type NotebookDialogRequest } from "./NotebookDialog";
import { ToastProvider } from "./ToastProvider";
import { WorkspaceProvider } from "./WorkspaceProvider";

const session = { user: { id: "owner" } } as unknown as Session;
const root: Notebook = {
  id: "work", owner_id: "owner", parent_id: null, name: "Work",
  position: 0, created_at: "", updated_at: "",
};
const child = { ...root, id: "child", name: "Projects", parent_id: root.id };
const other = { ...root, id: "personal", name: "Personal", position: 1 };
const shared = { ...root, id: "shared", name: "Shared", owner_id: "partner" };

function setup(request: NotebookDialogRequest) {
  const db = createFakeDb();
  db.queue("notebooks", { data: [root, child, other, shared] });
  db.queue("tag_summaries", { data: [] });
  db.queue("notebook_shares", { data: [] });
  db.queue("public_profiles", { data: [] });
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const onMoved = vi.fn();
  const onDeleted = vi.fn();
  return {
    db, onClose, onCreated, onMoved, onDeleted,
    open: () => render(
      <SupabaseProvider client={db.client} env={TEST_ENV}>
        <ToastProvider><ConfirmProvider><SessionContext.Provider value={session}>
          <WorkspaceProvider>
            <NotebookDialog request={request} onClose={onClose} onCreated={onCreated}
              onMoved={onMoved} onDeleted={onDeleted} />
          </WorkspaceProvider>
        </SessionContext.Provider></ConfirmProvider></ToastProvider>
      </SupabaseProvider>,
    ),
    queueRefresh: () => {
      db.queue("notebooks", { data: [root, child, other] });
      db.queue("notebook_shares", { data: [] });
    },
  };
}

describe("NotebookDialog", () => {
  it.each([null, root])("creates a notebook only where requested (%j)", async (target) => {
    const { db, open, queueRefresh, onCreated } = setup({ action: "create", target });
    const created = { ...root, id: "new", name: "Ideas", parent_id: target?.id ?? null };
    const query = db.queue("notebooks", { data: created });
    queueRefresh();
    open();
    const user = userEvent.setup();
    const input = screen.getByRole("textbox", { name: "Notebook name" });
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole("combobox")).toBeNull();
    await user.type(input, "  Ideas  {Enter}");
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(methodCalls(query, "insert")).toEqual([[{
      name: "Ideas", parent_id: target?.id ?? null, position: target ? 1 : 2,
    }]]);
  });

  it("renames one notebook and keeps the typed name if saving fails", async () => {
    const { db, open, onClose } = setup({ action: "rename", target: root });
    const query = db.queue("notebooks", { error: { message: "Not saved" } });
    open();
    const input = screen.getByRole("textbox", { name: "Notebook name" });
    expect(input).toHaveProperty("value", "Work");
    fireEvent.change(input, { target: { value: "Studio" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not saved");
    expect(input).toHaveProperty("value", "Studio");
    expect(methodCalls(query, "update")).toEqual([[{ name: "Studio" }]]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("only moves after confirmation and excludes descendants and shared destinations", async () => {
    const { db, open, queueRefresh, onClose, onMoved } = setup({ action: "move", target: root });
    db.queueRpc("reorder_notebooks", { data: [] });
    queueRefresh();
    open();
    await screen.findByRole("option", { name: "Personal" });
    const select = screen.getByRole("combobox", { name: "Destination" });
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Top level", "Personal"]);
    const move = screen.getByRole("button", { name: "Move notebook" });
    expect(move).toHaveProperty("disabled", true);
    fireEvent.change(select, { target: { value: other.id } });
    expect(db.rpc).not.toHaveBeenCalled();
    fireEvent.click(move);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(db.rpc).toHaveBeenCalledWith("reorder_notebooks", { p_parent_id: other.id, p_ordered_ids: [root.id] });
    expect(onMoved).toHaveBeenCalledWith(other.id);
  });

  it.each([true, false])("applies the explicit archive choice (%s)", async (archived) => {
    const { db, open, queueRefresh, onClose } = setup({ action: "archive", target: root });
    db.queueRpc("set_notebook_archived", { data: 2 });
    queueRefresh();
    open();
    expect(screen.getByText(/this notebook and its sub-notebooks/i)).toBeTruthy();
    expect(db.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: archived ? "Archive active notes" : "Restore archived notes" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(db.rpc).toHaveBeenCalledWith("set_notebook_archived", { p_notebook_id: root.id, p_archived: archived });
  });

  it("names the notebook being shared and refuses a shared notebook as an action target", async () => {
    const owned = setup({ action: "share", target: root });
    owned.db.queue("notebook_shares", { data: [] });
    const view = owned.open();
    expect(screen.getByRole("dialog", { name: "Share notebook" }).textContent).toContain("Work");
    await screen.findByText("Only you can open this notebook.");
    view.unmount();
    setup({ action: "share", target: shared }).open();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("describes deletion, defaults to Cancel, and deletes only on explicit request", async () => {
    const { db, open, queueRefresh, onDeleted } = setup({ action: "delete", target: root });
    const query = db.queue("notebooks", { data: null });
    queueRefresh();
    open();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText(/no notes are deleted/i)).toBeTruthy();
    expect(methodCalls(query, "delete")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Delete notebook" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(root.id));
    expect(methodCalls(query, "eq")).toEqual([["id", root.id]]);
  });
});

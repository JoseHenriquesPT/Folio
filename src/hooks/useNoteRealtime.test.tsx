import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { SupabaseProvider } from "../db/SupabaseProvider";
import { createFakeDb } from "../test/fakeDb";
import { TEST_ENV } from "../test/fakeSupabase";
import { useNoteRealtime } from "./useNoteRealtime";

function wrapperFor(client: ReturnType<typeof createFakeDb>["client"]) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <SupabaseProvider client={client} env={TEST_ENV}>
        {children}
      </SupabaseProvider>
    );
  };
}

describe("useNoteRealtime", () => {
  it("subscribes to note, note-share and notebook-share changes and forwards payloads", () => {
    const db = createFakeDb();
    const onNoteChange = vi.fn();
    const onShareChange = vi.fn();
    const onNotebookShareChange = vi.fn();

    const { unmount } = renderHook(
      () =>
        useNoteRealtime("user-1", "note-1", {
          onNoteChange,
          onShareChange,
          onNotebookShareChange,
          onRevalidate: vi.fn(),
        }),
      { wrapper: wrapperFor(db.client) }
    );

    const channel = db.channels[0];
    expect(db.channel).toHaveBeenCalledWith(
      "folio:notes:user-1", { config: { private: true } }
    );
    expect(channel.bindings).toHaveLength(3);
    expect(channel.bindings.map(({ filter, type }) => [type, filter])).toEqual([
      ["broadcast", { event: "note" }],
      ["broadcast", { event: "note_share" }],
      ["broadcast", { event: "notebook_share" }],
    ]);

    const notePayload = {
      eventType: "UPDATE",
      new: { id: "note-1", version: 2 },
      old: {},
    };
    const sharePayload = {
      eventType: "DELETE",
      new: {},
      old: { note_id: "note-1", shared_with: "user-2" },
    };
    const notebookPayload = {
      eventType: "UPDATE",
      new: { notebook_id: "nb-1", shared_with: "user-2", permission: "edit" },
      old: {},
    };

    act(() => channel.bindings[0].callback({ payload: notePayload }));
    act(() => channel.bindings[0].callback({
      payload: { ...notePayload, new: { id: "another-note" } },
    }));
    act(() => channel.bindings[1].callback({ payload: sharePayload }));
    act(() => channel.bindings[2].callback({ payload: notebookPayload }));

    expect(onNoteChange).toHaveBeenCalledWith(notePayload);
    expect(onNoteChange).toHaveBeenCalledTimes(1);
    expect(onShareChange).toHaveBeenCalledWith(sharePayload);
    expect(onNotebookShareChange).toHaveBeenCalledTimes(1);

    unmount();
    expect(db.removeChannel).toHaveBeenCalledWith(channel);
  });

  it("does nothing without a note id", () => {
    const db = createFakeDb();
    renderHook(() => useNoteRealtime("user-1", null, {
      onNoteChange: vi.fn(),
      onShareChange: vi.fn(),
      onNotebookShareChange: vi.fn(),
      onRevalidate: vi.fn(),
    }), { wrapper: wrapperFor(db.client) });

    expect(db.channel).not.toHaveBeenCalled();
  });

  it("revalidates access on reconnect and window focus", () => {
    const db = createFakeDb();
    const onRevalidate = vi.fn();
    const { unmount } = renderHook(() => useNoteRealtime("user-1", "note-1", {
      onNoteChange: vi.fn(),
      onShareChange: vi.fn(),
      onNotebookShareChange: vi.fn(),
      onRevalidate,
    }), { wrapper: wrapperFor(db.client) });

    const onStatus = db.channels[0].subscribe.mock.calls[0][0];
    act(() => {
      onStatus("SUBSCRIBED");
      onStatus("CHANNEL_ERROR");
      onStatus("SUBSCRIBED");
      window.dispatchEvent(new Event("focus"));
    });
    expect(onRevalidate).toHaveBeenCalledTimes(3);
    unmount();
    window.dispatchEvent(new Event("focus"));
    expect(onRevalidate).toHaveBeenCalledTimes(3);
  });
});

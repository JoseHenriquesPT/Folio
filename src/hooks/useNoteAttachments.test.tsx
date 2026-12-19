import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttachmentRow } from "../db/database.types";
import { ATTACHMENT_BUCKET } from "../db/attachments";
import { attachmentRef } from "../lib/attachments";
import { createFakeDb } from "../test/fakeDb";
import { useNoteAttachments } from "./useNoteAttachments";

const toast = { push: vi.fn() };

const revokeObjectURL = vi.fn();

beforeEach(() => {
  toast.push.mockClear();
  revokeObjectURL.mockClear();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:https://example.test/one");
    static revokeObjectURL = revokeObjectURL;
  });
});

afterEach(() => vi.unstubAllGlobals());

function attachment(overrides: Partial<AttachmentRow> = {}): AttachmentRow {
  return {
    id: "attachment-1",
    note_id: "note-1",
    owner_id: "user-1",
    storage_path: "note-1/attachment-1.png",
    file_name: "photo.png",
    mime_type: "image/png",
    size_bytes: 1024,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

const options = (db: ReturnType<typeof createFakeDb>, overrides = {}) => ({
  client: db.client,
  noteId: "note-1" as string | null,
  canEdit: true,
  isOwner: true,
  toast,
  ...overrides,
});

describe("useNoteAttachments", () => {
  it("loads a note's attachment images with authenticated downloads", async () => {
    const db = createFakeDb();
    db.queue("attachments", {
      data: [
        attachment(),
        attachment({
          id: "attachment-2",
          storage_path: "note-1/attachment-2.pdf",
          file_name: "file.pdf",
          mime_type: "application/pdf",
        }),
      ],
    });
    const bucket = db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: new Blob(["pixels"], { type: "image/png" }), error: null },
    });

    const { result } = renderHook(() => useNoteAttachments(options(db)));

    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.items[0]?.url).toBe("blob:https://example.test/one");
    expect(result.current.items[0]?.isImage).toBe(true);
    expect(result.current.items[1]?.url).toBeNull();
    expect(result.current.items[1]?.isImage).toBe(false);
    expect(result.current.loadedNoteId).toBe("note-1");
    expect(bucket.calls).toContainEqual({
      method: "download",
      args: ["note-1/attachment-1.png", { cacheNonce: expect.any(String) }, { cache: "no-store", signal: expect.any(AbortSignal) }],
    });
  });

  it("starts empty when there is no saved note", () => {
    const db = createFakeDb();
    const { result } = renderHook(() =>
      useNoteAttachments(options(db, { noteId: null }))
    );

    expect(result.current.items).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.loadedNoteId).toBeNull();
    expect(db.from).not.toHaveBeenCalled();
  });

  it("releases private image URLs when the note can no longer be displayed", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [attachment()] });
    db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: new Blob(["pixels"], { type: "image/png" }), error: null },
    });

    const { result, rerender } = renderHook(
      ({ noteId }: { noteId: string | null }) => useNoteAttachments({ ...options(db), noteId }),
      { initialProps: { noteId: "note-1" as string | null } }
    );
    await waitFor(() => expect(result.current.items[0]?.url).toBe("blob:https://example.test/one"));
    rerender({ noteId: null });
    expect(result.current.items).toEqual([]);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:https://example.test/one");
  });

  it("rejects a file over the limit without calling the database", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [] });
    const { result } = renderHook(() => useNoteAttachments(options(db)));
    await waitFor(() => expect(result.current.loading).toBe(false));

    const huge = new File(["x"], "huge.zip", { type: "application/zip" });
    Object.defineProperty(huge, "size", { value: 21 * 1024 * 1024 });

    await act(async () => {
      await result.current.upload([huge]);
    });

    expect(result.current.items).toEqual([]);
    expect(toast.push).toHaveBeenCalledWith(
      "huge.zip is larger than the 20 MB limit.",
      "error"
    );
    expect(db.from).toHaveBeenCalledTimes(1);
  });

  it("uploads accepted files and refreshes the list", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [] });
    const { result } = renderHook(() => useNoteAttachments(options(db)));
    await waitFor(() => expect(result.current.loading).toBe(false));

    db.queue("attachments", { data: attachment() });
    db.queueStorage(ATTACHMENT_BUCKET, {
      upload: { data: { path: "note-1/attachment-1.png" }, error: null },
    });
    db.queue("attachments", { data: [attachment()] });
    db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: new Blob(["pixels"], { type: "image/png" }), error: null },
    });

    const file = new File(["hello"], "photo.png", { type: "image/png" });
    let uploaded: Awaited<ReturnType<typeof result.current.upload>> = [];

    await act(async () => {
      uploaded = await result.current.upload([file]);
    });

    expect(uploaded).toHaveLength(1);
    expect(uploaded[0]?.file_name).toBe("photo.png");
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]?.url).toBe("blob:https://example.test/one");
  });

  it("does not let a non-owner delete an attachment", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [attachment()] });
    db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: null, error: null },
    });
    const { result } = renderHook(() =>
      useNoteAttachments(options(db, { isOwner: false }))
    );
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    let removed = true;
    await act(async () => {
      removed = await result.current.remove(result.current.items[0]!);
    });

    expect(removed).toBe(false);
    expect(result.current.items).toHaveLength(1);
  });

  it("deletes the object before the record", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [attachment()] });
    db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: null, error: null },
    });
    const { result } = renderHook(() => useNoteAttachments(options(db)));
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    const bucket = db.queueStorage(ATTACHMENT_BUCKET, {
      remove: { data: [], error: null },
    });
    db.queue("attachments", { data: null });

    await act(async () => {
      await result.current.remove(result.current.items[0]!);
    });

    expect(bucket.calls).toContainEqual({
      method: "remove",
      args: [["note-1/attachment-1.png"]],
    });
    expect(result.current.items).toEqual([]);
  });

  it("keeps the record when the object cannot be removed", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [attachment()] });
    db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: null, error: null },
    });
    const { result } = renderHook(() => useNoteAttachments(options(db)));
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    db.queueStorage(ATTACHMENT_BUCKET, {
      remove: { data: null, error: { message: "storage down" } },
    });

    await act(async () => {
      await result.current.remove(result.current.items[0]!);
    });

    expect(toast.push).toHaveBeenCalledWith("storage down", "error");
    expect(result.current.items).toHaveLength(1);
  });

  it("reports cleanup results for permanent note deletion", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [] });
    const { result } = renderHook(() => useNoteAttachments(options(db)));
    await waitFor(() => expect(result.current.loading).toBe(false));

    db.queue("attachments", {
      data: [
        attachment(),
        attachment({ id: "attachment-2", storage_path: "note-1/two.png" }),
      ],
    });
    const bucket = db.queueStorage(ATTACHMENT_BUCKET, {
      remove: { data: [], error: null },
    });

    let cleanup: Awaited<ReturnType<typeof result.current.removeAll>> | null = null;
    await act(async () => {
      cleanup = await result.current.removeAll();
    });

    expect(cleanup).toEqual({ ok: true, removed: 2 });
    expect(bucket.calls).toContainEqual({
      method: "remove",
      args: [["note-1/attachment-1.png", "note-1/two.png"]],
    });
  });

  it("resolves refs for display and restores them before saving", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [attachment()] });
    db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: new Blob(["pixels"], { type: "image/png" }), error: null },
    });
    const { result } = renderHook(() => useNoteAttachments(options(db)));
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    const html = `<img src="${attachmentRef("attachment-1")}">`;
    expect(result.current.resolveHtml(html)).toBe(
      '<img src="blob:https://example.test/one">'
    );
    expect(
      result.current.restoreHtml('<img src="blob:https://example.test/one">')
    ).toBe(html);
    expect(result.current.imageSrcFor(attachmentRef("attachment-1"))).toBe(
      "blob:https://example.test/one"
    );
  });

  it("finds the attachment behind an object URL or a ref", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [attachment()] });
    db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: new Blob(["pixels"], { type: "image/png" }), error: null },
    });
    const { result } = renderHook(() => useNoteAttachments(options(db)));
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    expect(result.current.idForSrc("blob:https://example.test/one")).toBe(
      "attachment-1"
    );
    expect(result.current.idForSrc(attachmentRef("attachment-1"))).toBe(
      "attachment-1"
    );
    expect(result.current.idForSrc("https://elsewhere.test/photo.png")).toBe(
      null
    );
  });

  it("downloads an attachment's bytes for local editing", async () => {
    const db = createFakeDb();
    db.queue("attachments", { data: [attachment()] });
    db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: null, error: null },
    });
    const { result } = renderHook(() => useNoteAttachments(options(db)));
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    const bytes = new Blob(["pixels"], { type: "image/png" });
    const bucket = db.queueStorage(ATTACHMENT_BUCKET, {
      download: { data: bytes, error: null },
    });

    await expect(result.current.loadBlob(result.current.items[0]!)).resolves.toBe(
      bytes
    );
    expect(bucket.calls).toContainEqual({
      method: "download",
      args: ["note-1/attachment-1.png", { cacheNonce: expect.any(String) }, { cache: "no-store", signal: undefined }],
    });
  });
});

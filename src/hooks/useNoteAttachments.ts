import { useCallback, useEffect, useRef, useState } from "react";
import type { DbClient } from "../db/supabase";
import {
  deleteAttachment,
  downloadAttachmentObject,
  listAttachments,
  removeAttachmentObject,
  removeAttachmentsForNote,
  uploadAttachment,
  type Attachment,
} from "../db/attachments";
import {
  attachmentIdForSrc,
  attachmentRejection,
  isInlineImage,
  nextAttachmentSrc,
  resolveAttachmentRefs,
  restoreAttachmentRefs,
} from "../lib/attachments";
import { toMessage } from "../lib/errors";

interface ToastLike {
  push: (message: string, tone: "success" | "error" | "info") => void;
}

export interface NoteAttachment extends Attachment {
  url: string | null;
  isImage: boolean;
}

interface Options {
  client: DbClient;
  noteId: string | null;
  canEdit: boolean;
  isOwner: boolean;
  toast: ToastLike;
}

export type CleanupResult =
  | { ok: true; removed: number }
  | { ok: false; error: unknown };

export function useNoteAttachments({
  client,
  noteId,
  canEdit,
  isOwner,
  toast,
}: Options) {
  const [items, setItems] = useState<NoteAttachment[]>([]);
  const [loading, setLoading] = useState(Boolean(noteId));
  const [loadedNoteId, setLoadedNoteId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const activeNote = useRef(noteId);
  activeNote.current = noteId;
  const request = useRef<AbortController | null>(null);
  const currentUrls = useRef<Record<string, string>>({});
  const previousUrls = useRef<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!noteId || activeNote.current !== noteId) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const downloaded: Record<string, string> = {};
    setLoading(true);
    try {
      const rows = await listAttachments(client, noteId);
      if (signal.aborted) return;
      const images = rows.filter(
        (row) => isInlineImage(row.mime_type) && !currentUrls.current[row.id]
      );
      for (let offset = 0; offset < images.length && !signal.aborted; offset += 6) {
        await Promise.all(images.slice(offset, offset + 6).map(async (row) => {
          try {
            const blob = await downloadAttachmentObject(client, row.storage_path, signal);
            if (!signal.aborted) downloaded[row.id] = URL.createObjectURL(blob);
          } catch {
            // A missing image should not hide the rest of the attachment list.
          }
        }));
      }
      if (signal.aborted) return;

      previousUrls.current = currentUrls.current;
      const urls: Record<string, string> = {};
      for (const row of rows) {
        const url = currentUrls.current[row.id] ?? downloaded[row.id];
        if (url) urls[row.id] = url;
      }
      for (const [id, url] of Object.entries(currentUrls.current)) {
        if (!urls[id]) URL.revokeObjectURL(url);
      }
      currentUrls.current = urls;
      setItems(rows.map((row) => ({
        ...row,
        isImage: isInlineImage(row.mime_type),
        url: urls[row.id] ?? null,
      })));
    } catch (error) {
      if (!signal.aborted) toast.push(toMessage(error), "error");
    } finally {
      if (signal.aborted) {
        Object.values(downloaded).forEach((url) => URL.revokeObjectURL(url));
      } else {
        setLoading(false);
        setLoadedNoteId(noteId);
      }
    }
  }, [client, noteId, toast]);

  const refresh = useCallback(() => void load(), [load]);
  useEffect(() => {
    setItems([]);
    setLoadedNoteId(null);
    setLoading(Boolean(noteId));
    return () => {
      request.current?.abort();
      Object.values(currentUrls.current).forEach((url) => URL.revokeObjectURL(url));
      currentUrls.current = {};
      previousUrls.current = {};
    };
  }, [client, noteId]);
  useEffect(refresh, [refresh]);

  const upload = useCallback(
    async (files: File[]): Promise<Attachment[]> => {
      if (!noteId || !canEdit || files.length === 0) return [];

      const accepted: File[] = [];
      const problems: string[] = [];
      for (const file of files) {
        const problem = attachmentRejection(file);
        if (problem) problems.push(problem);
        else accepted.push(file);
      }

      if (problems.length > 0) toast.push(problems.join(" "), "error");
      if (accepted.length === 0) return [];

      setUploading(true);
      try {
        const created: Attachment[] = [];
        for (const file of accepted) {
          created.push(await uploadAttachment(client, { noteId, file }));
        }
        await load();
        return activeNote.current === noteId ? created : [];
      } catch (nextError) {
        toast.push(toMessage(nextError), "error");
        return [];
      } finally {
        setUploading(false);
      }
    },
    [canEdit, client, load, noteId, toast]
  );

  const remove = useCallback(
    async (attachment: NoteAttachment): Promise<boolean> => {
      if (!isOwner) return false;

      try {
        await removeAttachmentObject(client, [attachment.storage_path]);
        await deleteAttachment(client, attachment.id);
        setItems((current) => current.filter((item) => item.id !== attachment.id));
        const url = currentUrls.current[attachment.id];
        if (url) URL.revokeObjectURL(url);
        delete currentUrls.current[attachment.id];
        delete previousUrls.current[attachment.id];
        return true;
      } catch (nextError) {
        toast.push(toMessage(nextError), "error");
        return false;
      }
    },
    [client, isOwner, toast]
  );

  const removeAll = useCallback(async (): Promise<CleanupResult> => {
    if (!noteId) return { ok: true, removed: 0 };

    try {
      const removed = await removeAttachmentsForNote(client, noteId);
      return { ok: true, removed };
    } catch (error) {
      return { ok: false, error };
    }
  }, [client, noteId]);

  const resolveHtml = useCallback(
    (html: string) => resolveAttachmentRefs(html, currentUrls.current),
    []
  );

  const restoreHtml = useCallback(
    (html: string) =>
      restoreAttachmentRefs(html, {
        ...previousUrls.current,
        ...currentUrls.current,
      }),
    []
  );

  const imageSrcFor = useCallback(
    (src: string) =>
      nextAttachmentSrc(src, currentUrls.current, previousUrls.current),
    []
  );

  const idForSrc = useCallback(
    (src: string) =>
      attachmentIdForSrc(src, currentUrls.current, previousUrls.current),
    []
  );

  const loadBlob = useCallback(
    (attachment: NoteAttachment) =>
      downloadAttachmentObject(client, attachment.storage_path),
    [client]
  );

  return {
    items,
    loading,
    loadedNoteId,
    uploading,
    upload,
    remove,
    removeAll,
    refresh,
    resolveHtml,
    restoreHtml,
    imageSrcFor,
    idForSrc,
    loadBlob,
  };
}

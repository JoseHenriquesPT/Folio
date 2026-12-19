import { useEffect, useRef } from "react";
import type { NoteRow, NoteShareRow } from "../db/database.types";
import { useSupabase } from "../db/SupabaseProvider";
import type { RealtimeEventType } from "../lib/realtime";

export interface PostgresChange<T> {
  eventType: RealtimeEventType;
  new: Partial<T>;
  old: Partial<T>;
}

export interface NoteRealtimeHandlers {
  onNoteChange: (change: PostgresChange<NoteRow>) => void;
  onShareChange: (change: PostgresChange<NoteShareRow>) => void;
  onNotebookShareChange: () => void;
  onRevalidate: () => void;
}

export function useNoteRealtime(
  userId: string,
  noteId: string | null,
  handlers: NoteRealtimeHandlers
) {
  const client = useSupabase();
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const activeNote = useRef(noteId);
  activeNote.current = noteId;
  const enabled = noteId !== null;

  useEffect(() => {
    if (!enabled) return;

    const revalidate = () => handlersRef.current.onRevalidate();
    const channel = client
      .channel(`folio:notes:${userId}`, { config: { private: true } })
      .on("broadcast", { event: "note" }, ({ payload }) => {
        const change = payload as PostgresChange<NoteRow>;
        if ((change.new.id ?? change.old.id) === activeNote.current) {
          handlersRef.current.onNoteChange(change);
        }
      })
      .on("broadcast", { event: "note_share" }, ({ payload }) => {
        const change = payload as PostgresChange<NoteShareRow>;
        if ((change.new.note_id ?? change.old.note_id) === activeNote.current) {
          handlersRef.current.onShareChange(change);
        }
      })
      .on("broadcast", { event: "notebook_share" }, () => {
        handlersRef.current.onNotebookShareChange();
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") revalidate();
      });
    window.addEventListener("focus", revalidate);

    return () => {
      window.removeEventListener("focus", revalidate);
      void client.removeChannel(channel);
    };
  }, [client, enabled, userId]);
}

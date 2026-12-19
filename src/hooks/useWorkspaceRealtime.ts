import { useEffect, useRef } from "react";
import type { NoteRow } from "../db/database.types";
import { useSupabase } from "../db/SupabaseProvider";
import { shouldRefreshList } from "../lib/realtime";
import type { PostgresChange } from "./useNoteRealtime";

export function useWorkspaceRealtime(
  userId: string,
  onChange: () => void,
  enabled = true
) {
  const client = useSupabase();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!enabled) return;

    const refresh = () => onChangeRef.current();
    let connected = false;
    const channel = client
      .channel(`folio:workspace:${userId}`, { config: { private: true } })
      .on("broadcast", { event: "note" }, ({ payload }) => {
        const change = payload as PostgresChange<NoteRow>;
        const row = change.eventType === "DELETE" ? change.old : change.new;
        if (shouldRefreshList(change.eventType, row.last_edited_by, userId)) {
          refresh();
        }
      })
      .on("broadcast", { event: "note_share" }, refresh)
      .on("broadcast", { event: "notebook_share" }, refresh)
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (connected) refresh();
        connected = true;
      });
    window.addEventListener("focus", refresh);

    return () => {
      window.removeEventListener("focus", refresh);
      void client.removeChannel(channel);
    };
  }, [client, enabled, userId]);
}

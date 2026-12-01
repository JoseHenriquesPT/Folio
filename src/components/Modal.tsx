import { useEffect, useRef, type ReactNode } from "react";

export default function Modal({
  open,
  title,
  onClose,
  manageFocus = false,
  children,
}: {
  open: boolean;
  title: string;
  onClose?: () => void;
  manageFocus?: boolean;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const previous = document.activeElement;
    (manageFocus ? panel.querySelector<HTMLElement>("[data-initial-focus]") ?? panel : panel).focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      // A confirm dialog can sit above this one; only the topmost dialog reacts.
      const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      if (event.defaultPrevented || dialogs[dialogs.length - 1] !== panel) return;
      if (event.key === "Escape") closeRef.current?.();
      if (!manageFocus || event.key !== "Tab") return;
      const controls = panel.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]"
      );
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first) {
        event.preventDefault();
        panel.focus();
        return;
      }
      if ((event.shiftKey && document.activeElement === first) ||
        (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (manageFocus && previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [open, manageFocus]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            onClick={onClose}
            disabled={!onClose}
          >
            ×
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

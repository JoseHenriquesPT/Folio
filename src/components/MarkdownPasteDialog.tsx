import { useState, type FormEvent } from "react";
import Modal from "./Modal";

export default function MarkdownPasteDialog({
  onClose,
  onInsert,
}: {
  onClose: () => void;
  onInsert: (markdown: string) => boolean;
}) {
  const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!markdown.trim()) return;
    if (!onInsert(markdown)) setError("Enter Markdown that can be inserted into the note.");
  }

  return (
    <Modal open title="Paste as Markdown" onClose={onClose} manageFocus>
      <form className="markdown-paste-form" onSubmit={submit}>
        <label htmlFor="markdown-paste-input">Markdown</label>
        <textarea
          id="markdown-paste-input"
          rows={6}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          data-initial-focus
          value={markdown}
          onPaste={(event) => event.stopPropagation()}
          onChange={(event) => {
            setMarkdown(event.target.value);
            setError("");
          }}
        />
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={!markdown.trim()}>
            Insert
          </button>
        </div>
      </form>
    </Modal>
  );
}

import { isInTable, selectedRect } from "@tiptap/pm/tables";
import { useEditorState, type Editor } from "@tiptap/react";
import { useState, type ReactNode } from "react";
import type { LinkChoice } from "../lib/linkUrl";
import { insertMarkdown } from "../lib/markdownPaste";
import LinkDialog from "./LinkDialog";
import MarkdownPasteDialog from "./MarkdownPasteDialog";
import TableDialog from "./TableDialog";

function ToolButton({
  label,
  active = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`toolbar-button${active ? " active" : ""}`}
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export default function EditorToolbar({
  editor,
  disabled,
}: {
  editor: Editor | null;
  disabled: boolean;
}) {
  const [linkPromptOpen, setLinkPromptOpen] = useState(false);
  const [linkInitialValue, setLinkInitialValue] = useState("");
  const [tableDialogOpen, setTableDialogOpen] = useState(false);
  const [markdownDialogOpen, setMarkdownDialogOpen] = useState(false);

  const state = useEditorState({
    editor,
    selector: (context) => {
      const instance = context.editor;
      if (!instance) return null;
      const inTable = isInTable(instance.state);
      const tableSelection = inTable ? selectedRect(instance.state) : null;
      return {
        bold: instance.isActive("bold"),
        italic: instance.isActive("italic"),
        strike: instance.isActive("strike"),
        code: instance.isActive("code"),
        h1: instance.isActive("heading", { level: 1 }),
        h2: instance.isActive("heading", { level: 2 }),
        h3: instance.isActive("heading", { level: 3 }),
        bulletList: instance.isActive("bulletList"),
        orderedList: instance.isActive("orderedList"),
        taskList: instance.isActive("taskList"),
        blockquote: instance.isActive("blockquote"),
        codeBlock: instance.isActive("codeBlock"),
        link: instance.isActive("link"),
        inTable,
        canDeleteRow: tableSelection !== null &&
          tableSelection.bottom - tableSelection.top < tableSelection.map.height,
        canUndo: instance.can().undo(),
        canRedo: instance.can().redo(),
      };
    },
  });

  function setLink() {
    if (!editor) return;
    const previous = editor.getAttributes("link").href as string | undefined;
    setLinkInitialValue(previous ?? "");
    setLinkPromptOpen(true);
  }

  function applyLink(choice: LinkChoice) {
    setLinkPromptOpen(false);
    if (!editor || choice.action === "cancel") return;

    if (choice.action === "clear") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }

    editor.chain().focus().extendMarkRange("link").setLink({ href: choice.href }).run();
  }

  function insertTable(rows: number, columns: number) {
    setTableDialogOpen(false);
    editor
      ?.chain()
      .focus()
      .insertTable({ rows, cols: columns, withHeaderRow: true })
      .run();
  }

  function applyMarkdown(markdown: string): boolean {
    if (!editor || editor.isDestroyed || disabled || !insertMarkdown(editor.view, markdown)) {
      return false;
    }
    setMarkdownDialogOpen(false);
    editor.commands.focus();
    return true;
  }

  const disabledAll = disabled || !editor || !state;

  return (
    <>
      <div className="editor-toolbar" role="toolbar" aria-label="Formatting">
        <div className="toolbar-group">
          <ToolButton
            label="Heading 1"
            active={state?.h1}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
          >
            H1
          </ToolButton>
          <ToolButton
            label="Heading 2"
            active={state?.h2}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            H2
          </ToolButton>
          <ToolButton
            label="Heading 3"
            active={state?.h3}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
          >
            H3
          </ToolButton>
        </div>

        <span className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group">
          <ToolButton
            label="Paste as Markdown"
            disabled={disabledAll}
            onClick={() => setMarkdownDialogOpen(true)}
          >
            Paste as Markdown
          </ToolButton>
        </div>

        <span className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group">
          <ToolButton
            label="Bold"
            active={state?.bold}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleBold().run()}
          >
            <strong>B</strong>
          </ToolButton>
          <ToolButton
            label="Italic"
            active={state?.italic}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
          >
            <em>I</em>
          </ToolButton>
          <ToolButton
            label="Strikethrough"
            active={state?.strike}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleStrike().run()}
          >
            <s>S</s>
          </ToolButton>
          <ToolButton
            label="Inline code"
            active={state?.code}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleCode().run()}
          >
            {"</>"}
          </ToolButton>
          <ToolButton
            label="Link"
            active={state?.link}
            disabled={disabledAll}
            onClick={setLink}
          >
            Link
          </ToolButton>
        </div>

        <span className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group">
          <ToolButton
            label="Bullet list"
            active={state?.bulletList}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
          >
            • List
          </ToolButton>
          <ToolButton
            label="Numbered list"
            active={state?.orderedList}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          >
            1. List
          </ToolButton>
          <ToolButton
            label="Task list"
            active={state?.taskList}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleTaskList().run()}
          >
            ☑ List
          </ToolButton>
          <ToolButton
            label="Quote"
            active={state?.blockquote}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleBlockquote().run()}
          >
            Quote
          </ToolButton>
          <ToolButton
            label="Code block"
            active={state?.codeBlock}
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
          >
            Code
          </ToolButton>
        </div>

        <span className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group">
          <ToolButton
            label="Horizontal rule"
            disabled={disabledAll}
            onClick={() => editor?.chain().focus().setHorizontalRule().run()}
          >
            —
          </ToolButton>
          <ToolButton
            label="Insert table"
            disabled={disabledAll}
            onClick={() => setTableDialogOpen(true)}
          >
            Table
          </ToolButton>
          {state?.inTable && (
            <>
              <ToolButton
                label="Add row below"
                disabled={disabledAll}
                onClick={() => editor?.chain().focus().addRowAfter().run()}
              >
                + Row
              </ToolButton>
              <ToolButton
                label="Delete current row"
                disabled={disabledAll || !state.canDeleteRow}
                onClick={() => editor?.chain().focus().deleteRow().run()}
              >
                − Row
              </ToolButton>
            </>
          )}
        </div>

        <span className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group">
          <ToolButton
            label="Undo"
            disabled={disabledAll || !state?.canUndo}
            onClick={() => editor?.chain().focus().undo().run()}
          >
            ↶
          </ToolButton>
          <ToolButton
            label="Redo"
            disabled={disabledAll || !state?.canRedo}
            onClick={() => editor?.chain().focus().redo().run()}
          >
            ↷
          </ToolButton>
        </div>
      </div>

      <LinkDialog
        open={linkPromptOpen}
        initialValue={linkInitialValue}
        onDecide={applyLink}
      />
      <TableDialog
        open={tableDialogOpen}
        onClose={() => setTableDialogOpen(false)}
        onInsert={insertTable}
      />
      {markdownDialogOpen && (
        <MarkdownPasteDialog
          onClose={() => setMarkdownDialogOpen(false)}
          onInsert={applyMarkdown}
        />
      )}
    </>
  );
}

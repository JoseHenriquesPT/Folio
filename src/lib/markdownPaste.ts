import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { DOMParser, Slice } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { marked, type Token, type Tokens } from "marked";
import { markdownToHtml } from "./markdown";
import { sanitizeHtml } from "./sanitize";

function isMarkdownBlock(token: Token): boolean {
  switch (token.type) {
    case "heading":
    case "blockquote":
    case "table":
      return true;
    case "code":
      return (token as Tokens.Code).codeBlockStyle !== "indented";
    case "list": {
      const { items } = token as Tokens.List;
      return items.length > 1 || items.some((item) => item.task || item.tokens.some(isMarkdownBlock));
    }
    default:
      return false;
  }
}

export function insertMarkdown(view: EditorView, markdown: string): boolean {
  if (!view.editable || !markdown.trim()) return false;

  const template = view.dom.ownerDocument.createElement("template");
  template.innerHTML = sanitizeHtml(markdownToHtml(markdown));
  const { schema, selection, tr } = view.state;
  const { content, firstChild } = DOMParser.fromSchema(schema).parse(template.content);
  const singleParagraph = content.childCount === 1 && firstChild?.type === schema.nodes.paragraph;
  if (singleParagraph && !firstChild.content.size) return false;

  // A snippet like **bold** belongs inside the current paragraph. Keep real
  // blocks closed so a pasted heading keeps its type at the insertion point.
  const fragment = singleParagraph && !selection.$from.parent.type.spec.code
    ? firstChild.content
    : content;
  closeHistory(tr).replaceSelection(new Slice(fragment, 0, 0));
  if (!tr.docChanged) return false;
  view.dispatch(tr.scrollIntoView());
  view.dispatch(closeHistory(view.state.tr));
  return true;
}

export const MarkdownPaste = Extension.create({
  name: "markdownPaste",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handlePaste(view, event) {
            const clipboard = event.clipboardData;
            const { $from, $to } = view.state.selection;
            if (
              !clipboard ||
              clipboard.files.length ||
              clipboard.getData("text/html") ||
              $from.parent.type.spec.code ||
              $to.parent.type.spec.code
            ) {
              return false;
            }

            const text = clipboard.getData("text/plain");
            return marked.lexer(text, { gfm: true }).some(isMarkdownBlock) &&
              insertMarkdown(view, text);
          },
        },
      }),
    ];
  },
});

import { closeHistory } from "@tiptap/pm/history";
import { DOMParser, Slice } from "@tiptap/pm/model";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { markdownToHtml } from "./markdown";
import { sanitizeHtml } from "./sanitize";

export function formatMarkdown(view: EditorView): "formatted" | "selectMarkdown" | "noMarkdown" {
  if (!view.editable) return "noMarkdown";

  const { doc, selection, schema, tr } = view.state;
  const target = selection.empty ? new AllSelection(doc) : selection;
  const { from, to } = target;
  const { paragraph, hardBreak } = schema.nodes;

  let plain = true;
  doc.nodesBetween(from, to, (node) => {
    plain &&= node.marks.length === 0 &&
      (node.isText || node.type === paragraph || node.type === hardBreak);
    return plain;
  });
  if (!plain) return "selectMarkdown";

  // In a raw note each original Markdown line may be stored as its own
  // paragraph. Preserve those line breaks so table and list rows stay adjacent.
  const markdown = doc.textBetween(from, to, "\n", (node) =>
    node.type === hardBreak ? "\n" : ""
  );
  if (!markdown.trim()) return "noMarkdown";

  const template = view.dom.ownerDocument.createElement("template");
  template.innerHTML = sanitizeHtml(markdownToHtml(markdown, { breaks: true }));
  const parsed = DOMParser.fromSchema(schema).parse(template.content);
  let hasFormatting = false;
  parsed.descendants((node) => {
    hasFormatting ||= node.marks.length > 0 ||
      (!node.isText && node.type !== paragraph && node.type !== hardBreak);
    return !hasFormatting;
  });
  if (!hasFormatting) return "noMarkdown";

  const inline = target instanceof TextSelection && target.$from.sameParent(target.$to) &&
    parsed.childCount === 1 && parsed.firstChild?.type === paragraph;
  const content = inline ? parsed.firstChild.content : parsed.content;
  closeHistory(tr).setSelection(target).replaceSelection(new Slice(content, 0, 0));
  if (!tr.docChanged || tr.doc.eq(doc)) return "noMarkdown";
  view.dispatch(tr.scrollIntoView());
  view.dispatch(closeHistory(view.state.tr));
  return "formatted";
}

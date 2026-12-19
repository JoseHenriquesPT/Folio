import { describe, expect, it } from "vitest";
import { cssRule } from "../test/cssRule";
import editorCss from "./editor.css?raw";
import indexHtml from "../../index.html?raw";

// Guards the phone layout: the keyboard must squeeze only the note, the title
// rows scroll away with the note while the formatting toolbar stays pinned
// above the text, and the attachment bar gets out of the way while typing.

describe("editor keyboard layout", () => {
  it("asks the browser to resize content when the keyboard opens", () => {
    const viewport = indexHtml.match(
      /<meta\s+name="viewport"\s+content="([^"]+)"/s
    )?.[1];
    expect(viewport).toBeDefined();
    expect(viewport).toContain("interactive-widget=resizes-content");
  });

  it("keeps the formatting toolbar pinned instead of letting it compress", () => {
    const rule = cssRule(editorCss, ".editor-toolbar");
    expect(rule).toContain("position: sticky");
    expect(rule).toContain("top: 0");
    expect(rule).toContain("min-height:");
  });

  it("hides the attachment bar while the keyboard is open", () => {
    const rule = cssRule(editorCss, ".editor-pane.keyboard-open .attachment-area");
    expect(rule).toContain("display: none");
  });

  it("caps inline images to a modest width instead of native size", () => {
    const imageRule = cssRule(editorCss, ".editor-body .tiptap img");
    expect(imageRule).toContain("max-width: min(480px, 100%)");
    expect(imageRule).toContain("height: auto");
  });

  // The title rows live inside the scroller, so the scroller must not inset
  // them: the note's text padding belongs to the content wrapper instead.
  it("scrolls the note inside a bare scroller and pads only its content", () => {
    const body = cssRule(editorCss, ".editor-body");
    expect(body).toContain("overflow-anchor: none");
    expect(body).toContain("overscroll-behavior: contain");
    expect(body).not.toContain("padding");
    expect(cssRule(editorCss, ".editor-content")).toContain("padding:");
  });
});

describe("note content width", () => {
  it("uses the available width with modest responsive gutters", () => {
    const content = cssRule(editorCss, ".editor-content");
    const text = cssRule(editorCss, ".editor-body .tiptap");
    expect(content).toContain("padding: 24px clamp(16px, 2vw, 32px) 90px");
    expect(text).not.toContain("max-width");
    expect(text).not.toContain("margin: 0 auto");
  });

  it("preserves list, task-list and blockquote indentation", () => {
    for (const body of [".editor-body .tiptap", ".conflict-body"]) {
      for (const tag of ["ul", "ol"]) {
        expect(cssRule(editorCss, `${body} ${tag}`)).toContain("padding-inline-start: 1.5em");
        expect(cssRule(editorCss, `${body} li ${tag}`)).toContain("margin-block: 0");
      }
      expect(cssRule(editorCss, `${body} ul[data-type="taskList"]`))
        .toContain("padding-inline-start: 0");
    }
    expect(cssRule(editorCss, ".editor-body .tiptap blockquote"))
      .toContain("padding-left: 1em");
  });

  it("removes paragraph margins inside bullet and checklist rows", () => {
    expect(cssRule(editorCss, ".editor-body .tiptap li > p")).toContain(
      "margin: 0"
    );
    expect(
      cssRule(
        editorCss,
        '.editor-body .tiptap ul[data-type="taskList"] > li > div > p'
      )
    ).toContain("margin: 0");
    expect(
      cssRule(
        editorCss,
        '.conflict-body ul[data-type="taskList"] > li > div > p'
      )
    ).toContain("margin: 0");
  });
});

// Task items are laid out as label + text on one row. The selectors must key
// on the list wrapper: TipTap's live node view builds the li without
// data-type, so an li-level selector matches nothing in the editor.
describe("task list layout", () => {
  it("lays task items out in a row in the editor", () => {
    const item = cssRule(
      editorCss,
      '.editor-body .tiptap ul[data-type="taskList"] > li'
    );
    expect(item).toContain("display: flex");
    expect(item).toContain("align-items: flex-start");
    const label = cssRule(
      editorCss,
      '.editor-body .tiptap ul[data-type="taskList"] > li > label'
    );
    expect(label).toContain("flex: 0 0 1.5em");
    const content = cssRule(
      editorCss,
      '.editor-body .tiptap ul[data-type="taskList"] > li > div'
    );
    expect(content).toContain("flex: 1");
  });

  it("lays task items out in a row in the conflict review", () => {
    const item = cssRule(
      editorCss,
      '.conflict-body ul[data-type="taskList"] > li'
    );
    expect(item).toContain("display: flex");
    const label = cssRule(
      editorCss,
      '.conflict-body ul[data-type="taskList"] > li > label'
    );
    expect(label).toContain("flex: 0 0 1.5em");
    const content = cssRule(
      editorCss,
      '.conflict-body ul[data-type="taskList"] > li > div'
    );
    expect(content).toContain("flex: 1");
  });
});

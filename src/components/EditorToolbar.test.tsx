import { Editor } from "@tiptap/core";
import { EditorContent } from "@tiptap/react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createEditorExtensions } from "../lib/editor";
import EditorToolbar from "./EditorToolbar";

const TWO_BY_TWO_TABLE =
  "<table><tbody>" +
  "<tr><th><p>A</p></th><th><p>B</p></th></tr>" +
  "<tr><td><p>C</p></td><td><p>D</p></td></tr>" +
  "</tbody></table>";

let editor: Editor | null = null;
const rangeMethods = {
  getClientRects: Object.getOwnPropertyDescriptor(
    Range.prototype,
    "getClientRects"
  ),
  getBoundingClientRect: Object.getOwnPropertyDescriptor(
    Range.prototype,
    "getBoundingClientRect"
  ),
};

beforeAll(() => {
  // ProseMirror scrolls selections into view; jsdom has no layout geometry.
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [],
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      width: 0,
      height: 0,
    }),
  });
});

function setup(content = "<p>Start</p>") {
  editor = new Editor({
    extensions: createEditorExtensions(),
    content,
  });
  const instance = editor;

  render(
    <>
      <EditorToolbar editor={instance} disabled={false} />
      <EditorContent editor={instance} />
    </>
  );

  return instance;
}

afterEach(() => {
  cleanup();
  editor?.destroy();
  editor = null;
});

afterAll(() => {
  if (rangeMethods.getClientRects) {
    Object.defineProperty(
      Range.prototype,
      "getClientRects",
      rangeMethods.getClientRects
    );
  } else {
    delete (Range.prototype as Partial<Range>).getClientRects;
  }

  if (rangeMethods.getBoundingClientRect) {
    Object.defineProperty(
      Range.prototype,
      "getBoundingClientRect",
      rangeMethods.getBoundingClientRect
    );
  } else {
    delete (Range.prototype as Partial<Range>).getBoundingClientRect;
  }
});

function tableDimensions(instance: Editor) {
  const table = instance.view.dom.querySelector("table");
  if (!table) return { rows: 0, columns: 0 };
  return {
    rows: table.querySelectorAll("tr").length,
    columns: table.querySelector("tr")?.children.length ?? 0,
  };
}

describe("EditorToolbar tables", () => {
  it("inserts a table with the requested row and column counts", async () => {
    const instance = setup();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Insert table" }));
    await user.clear(screen.getByRole("spinbutton", { name: "Rows" }));
    await user.type(screen.getByRole("spinbutton", { name: "Rows" }), "8");
    await user.clear(screen.getByRole("spinbutton", { name: "Columns" }));
    await user.type(screen.getByRole("spinbutton", { name: "Columns" }), "12");
    await user.click(screen.getByRole("button", { name: "Create table" }));

    await waitFor(() => {
      expect(tableDimensions(instance)).toEqual({ rows: 8, columns: 12 });
    });
  });

  it("adds a row below and removes the selected row", async () => {
    const instance = setup(TWO_BY_TWO_TABLE);
    const user = userEvent.setup();

    instance.commands.setTextSelection(5);

    await user.click(screen.getByRole("button", { name: "Add row below" }));
    expect(tableDimensions(instance).rows).toBe(3);

    await user.click(screen.getByRole("button", { name: "Delete current row" }));
    expect(tableDimensions(instance).rows).toBe(2);
  });

  it("rejects oversized tables and restores keyboard focus when dismissed", async () => {
    const instance = setup();
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Insert table" });
    trigger.focus();
    await user.keyboard("{Enter}");

    const rows = screen.getByRole("spinbutton", { name: "Rows" });
    expect(document.activeElement).toBe(rows);
    await user.clear(rows);
    await user.type(rows, "51");
    await user.click(screen.getByRole("button", { name: "Create table" }));
    expect(screen.getByRole("alert").textContent).toContain("1–50 rows");
    expect(tableDimensions(instance).rows).toBe(0);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("keeps the final row and enables deletion after adding a row", async () => {
    const instance = setup("<table><tbody><tr><th><p>A</p></th></tr></tbody></table>");
    const user = userEvent.setup();
    instance.commands.setTextSelection(4);
    const deleteRow = await screen.findByRole("button", { name: "Delete current row" });
    expect((deleteRow as HTMLButtonElement).disabled).toBe(true);

    await user.click(screen.getByRole("button", { name: "Add row below" }));
    expect((deleteRow as HTMLButtonElement).disabled).toBe(false);
    await user.click(deleteRow);
    expect(tableDimensions(instance).rows).toBe(1);
    expect((deleteRow as HTMLButtonElement).disabled).toBe(true);
  });

  it("does not expose row actions when the cursor is outside a table", () => {
    setup();

    expect(screen.queryByRole("button", { name: "Add row below" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete current row" })).toBeNull();
  });
});

function paste(instance: Editor, plain: string, html = "", files: File[] = []) {
  fireEvent.paste(instance.view.dom, {
    clipboardData: {
      files,
      getData: (type: string) => {
        if (type === "text/plain") return plain;
        if (type === "text/html") return html;
        return "";
      },
    },
  });
}

describe("Markdown paste", () => {
  it("formats Markdown blocks and undoes the paste separately from typing", () => {
    const instance = setup("<p></p><p></p><p>Keep this</p>");
    instance.commands.insertContent("Intro");
    instance.commands.setTextSelection(8);
    const before = instance.getHTML();
    paste(instance, [
      "## Plan",
      "",
      "- [x] Done",
      "- [ ] Next",
      "",
      "| Key | Value |",
      "| --- | --- |",
      "| A | B |",
      "",
      "```js",
      "const value = 1;",
      "```",
    ].join("\n"));

    expect(instance.getHTML()).toContain("<h2>Plan</h2>");
    expect(instance.getHTML()).toContain('data-checked="true"');
    expect(instance.getHTML()).toContain('data-checked="false"');
    expect(instance.getHTML()).toContain("<table");
    expect(instance.getHTML()).toContain("<pre><code");
    expect(instance.getHTML()).toContain("<p>Keep this</p>");
    instance.commands.undo();
    expect(instance.getHTML()).toBe(before);
  });

  it("preserves rich HTML and leaves ambiguous plain text alone", () => {
    const instance = setup("<p></p>");
    paste(instance, "# Heading", '<p data-pm-slice="1 1 []"><em>Rich text</em></p>');
    expect(instance.getHTML()).toBe("<p><em>Rich text</em></p>");
    instance.commands.setContent("<p></p>");
    paste(instance, "#1234");
    expect(instance.getHTML()).toBe("<p>#1234</p>");
  });

  it("keeps Markdown literal in code blocks", () => {
    const instance = setup("<pre><code></code></pre>");
    paste(instance, "# Literal");
    expect(instance.view.dom.querySelector("pre")?.textContent).toBe("# Literal");
  });

  it("keeps nested checklists inside an ordinary bullet", () => {
    const instance = setup("<p></p>");
    paste(instance, "- Section\n  - [x] Done\n  - [ ] Next");
    const section = instance.view.dom.querySelector(".tiptap > ul > li");
    expect(section?.getAttribute("data-type")).toBeNull();
    expect(section?.querySelector("p")?.textContent).toBe("Section");
    expect(section?.querySelectorAll('ul[data-type="taskList"] input')).toHaveLength(2);
    expect(section?.querySelector<HTMLInputElement>("input")?.checked).toBe(true);
  });

  it("keeps the order and checked state when bullets and tasks are mixed", () => {
    const instance = setup("<p></p>");
    paste(instance, "- Before\n- [x] Done\n- [ ] Next\n- After");
    const lists = Array.from(instance.view.dom.querySelectorAll(".tiptap > ul"));
    const items = lists.map((list) =>
      Array.from(list.querySelectorAll("li p"), (paragraph) => paragraph.textContent)
    );
    expect(items).toEqual([["Before"], ["Done", "Next"], ["After"]]);
    expect(lists[1]?.querySelector<HTMLInputElement>("input")?.checked).toBe(true);
  });

  const copiedTableLines = [
    "## Plan",
    "",
    "| Key | Value |",
    "| --- | --- |",
    "| A | B |",
  ];
  function copyExistingMarkdown(instance: Editor) {
    instance.commands.selectAll();
    const { dom, text } = instance.view.serializeForClipboard(instance.state.selection.content());
    return { html: `<meta charset="utf-8">${dom.innerHTML}`, text };
  }

  it("formats raw Markdown copied from a Folio note without splitting its table", () => {
    const instance = setup(copiedTableLines.map((line) => `<p>${line}</p>`).join(""));
    const { html, text } = copyExistingMarkdown(instance);
    instance.commands.deleteSelection();
    paste(instance, text, html);
    expect(instance.view.dom.querySelector("h2")?.textContent).toBe("Plan");
    expect(tableDimensions(instance)).toEqual({ rows: 2, columns: 2 });
  });

  it("preserves table rows when existing Markdown is pasted into the dialog", async () => {
    const instance = setup(copiedTableLines.map((line) => `<p>${line}</p>`).join(""));
    const { html, text } = copyExistingMarkdown(instance);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Paste as Markdown" }));
    fireEvent.paste(screen.getByRole("textbox", { name: "Markdown" }), {
      clipboardData: {
        files: [],
        getData: (type: string) => {
          if (type === "text/plain") return text;
          if (type === "text/html") return html;
          return "";
        },
      },
    });
    await user.click(screen.getByRole("button", { name: "Insert" }));
    expect(instance.view.dom.querySelector("h2")?.textContent).toBe("Plan");
    expect(tableDimensions(instance)).toEqual({ rows: 2, columns: 2 });
    expect(instance.getText()).not.toContain("| --- |");
  });

  it("lets a clipboard file reach the attachment paste handler", () => {
    const instance = setup("<p></p>");
    const image = new File(["image"], "photo.png", { type: "image/png" });
    const onPaste = vi.fn();
    instance.view.dom.parentElement?.addEventListener("paste", onPaste);
    paste(instance, "# Image caption", "", [image]);
    expect(onPaste).toHaveBeenCalledOnce();
    expect(instance.view.dom.querySelector("h1")).toBeNull();
  });

  it("focuses the paste field and inserts inline Markdown over the selection", async () => {
    const instance = setup("<p>Before plain after</p>");
    instance.commands.setTextSelection({ from: 8, to: 13 });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Paste as Markdown" }));
    const input = screen.getByRole("textbox", { name: "Markdown" });
    expect(document.activeElement).toBe(input);
    expect((screen.getByRole("button", { name: "Insert" }) as HTMLButtonElement).disabled)
      .toBe(true);
    await user.paste('**bold** <script>bad()</script>');
    await user.click(screen.getByRole("button", { name: "Insert" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(instance.getHTML()).toBe("<p>Before <strong>bold</strong> after</p>");
  });
});

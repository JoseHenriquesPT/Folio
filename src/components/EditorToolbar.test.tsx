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

function setup(content = "<p>Start</p>", onMarkdownMessage = vi.fn()) {
  editor = new Editor({
    extensions: createEditorExtensions(),
    content,
  });
  const instance = editor;

  render(
    <>
      <EditorToolbar editor={instance} disabled={false} onMarkdownMessage={onMarkdownMessage} />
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

describe("Format Markdown", () => {
  const button = () => screen.getByRole("button", { name: "Format Markdown" });

  it("formats a raw Markdown note in place and undoes the change in one step", async () => {
    const raw = "<p>## Plan</p><p></p><p>- [x] Done</p><p>- [ ] Next</p>" +
      "<p></p><p>| Key | Value |</p><p>| --- | --- |</p><p>| A | B |</p>";
    const instance = setup(raw);
    const user = userEvent.setup();
    await user.click(button());

    expect(instance.view.dom.querySelector("h2")?.textContent).toBe("Plan");
    const tasks = [...instance.view.dom.querySelectorAll<HTMLInputElement>("ul input")];
    expect(tasks.map((task) => task.checked)).toEqual([true, false]);
    expect(tableDimensions(instance)).toEqual({ rows: 2, columns: 2 });
    instance.commands.undo();
    expect(instance.getHTML()).toBe(raw);
  });

  it("formats a raw selection and preserves rich text around it", async () => {
    const instance = setup("<p><em>Before</em> **bold** <em>after</em></p>");
    instance.commands.setTextSelection({ from: 8, to: 16 });
    await userEvent.setup().click(button());
    expect(instance.getHTML()).toBe("<p><em>Before</em> <strong>bold</strong> <em>after</em></p>");
  });

  it("keeps a mixed note intact and asks for a raw selection", async () => {
    const raw = "<h2>Existing heading</h2><p>**bold**</p>";
    const onMarkdownMessage = vi.fn();
    const instance = setup(raw, onMarkdownMessage);
    await userEvent.setup().click(button());
    expect(instance.getHTML()).toBe(raw);
    expect(onMarkdownMessage).toHaveBeenCalledWith(
      "Select the raw Markdown you want to format."
    );
  });

  it("keeps ordinary paragraphs intact and reports when there is no Markdown", async () => {
    const raw = "<p>First line</p><p>Second line</p>";
    const onMarkdownMessage = vi.fn();
    const instance = setup(raw, onMarkdownMessage);
    await userEvent.setup().click(button());
    expect(instance.getHTML()).toBe(raw);
    expect(onMarkdownMessage).toHaveBeenCalledWith("No Markdown formatting found.");
  });

  it("leaves Markdown literal during normal paste", () => {
    const instance = setup("<p></p>");
    fireEvent.paste(instance.view.dom, {
      clipboardData: {
        files: [],
        getData: (type: string) => type === "text/plain" ? "## Plan" : "",
      },
    });
    expect(instance.getHTML()).toBe("<p>## Plan</p>");
  });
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

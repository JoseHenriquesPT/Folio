import { Editor } from "@tiptap/core";
import { EditorContent } from "@tiptap/react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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

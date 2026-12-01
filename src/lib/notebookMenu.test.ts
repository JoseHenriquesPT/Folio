import { describe, expect, it } from "vitest";
import { notebookMenuItems } from "./notebookMenu";

describe("notebookMenuItems", () => {
  it("offers only actions specific to the owned notebook", () => {
    const items = notebookMenuItems({ owner_id: "user-1" }, "user-1");

    expect(items.map((item) => item.label)).toEqual([
      "New sub-notebook…",
      "Rename…",
      "Move to…",
      "Share…",
      "Archive or restore…",
      "Delete notebook…",
    ]);
    expect(items.map((item) => item.id)).toEqual([
      "create",
      "rename",
      "move",
      "share",
      "archive",
      "delete",
    ]);
  });

  it("offers nothing on a notebook shared with the viewer", () => {
    expect(notebookMenuItems({ owner_id: "user-2" }, "user-1")).toEqual([]);
  });
});

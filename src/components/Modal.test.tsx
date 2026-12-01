import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import Modal from "./Modal";

function Form({ onClose }: { onClose?: () => void }) {
  return (
    <Modal open title="Test dialog" onClose={onClose} manageFocus>
      <input data-initial-focus aria-label="Name" />
      <button type="button">Last action</button>
    </Modal>
  );
}

describe("Modal", () => {
  it("focuses the requested control and keeps Tab inside the dialog", () => {
    render(<Form onClose={vi.fn()} />);

    const input = screen.getByRole("textbox", { name: "Name" });
    const close = screen.getByRole("button", { name: "Close" });
    const last = screen.getByRole("button", { name: "Last action" });

    expect(document.activeElement).toBe(input);

    last.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(close);

    close.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("closes on Escape, but not while a confirm dialog is above it", () => {
    const onClose = vi.fn();
    const view = render(<Form onClose={onClose} />);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();

    view.rerender(
      <>
        <Form onClose={onClose} />
        <div role="alertdialog" aria-label="Confirm" />
      </>
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("returns focus to the control that opened it", () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          <Modal
            open={open}
            title="Test dialog"
            onClose={() => setOpen(false)}
            manageFocus
          >
            <button type="button" data-initial-focus onClick={() => setOpen(false)}>
              Done
            </button>
          </Modal>
        </>
      );
    }

    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open" });
    opener.focus();
    fireEvent.click(opener);

    const done = screen.getByRole("button", { name: "Done" });
    expect(document.activeElement).toBe(done);
    fireEvent.click(done);

    expect(document.activeElement).toBe(opener);
  });

  it("stays open when the caller withholds onClose", () => {
    render(<Form onClose={undefined} />);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Test dialog" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toHaveProperty(
      "disabled",
      true
    );
  });
});

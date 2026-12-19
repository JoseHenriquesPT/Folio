import { useEffect, useState, type FormEvent } from "react";
import Modal from "./Modal";

const MAX_ROWS = 50;
const MAX_COLUMNS = 20;

export default function TableDialog({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (rows: number, columns: number) => void;
}) {
  const [rows, setRows] = useState("3");
  const [columns, setColumns] = useState("3");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setRows("3");
    setColumns("3");
    setError("");
  }, [open]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const rowCount = Number(rows);
    const columnCount = Number(columns);
    if (
      !Number.isSafeInteger(rowCount) ||
      rowCount < 1 ||
      rowCount > MAX_ROWS ||
      !Number.isSafeInteger(columnCount) ||
      columnCount < 1 ||
      columnCount > MAX_COLUMNS
    ) {
      setError(`Enter 1–${MAX_ROWS} rows and 1–${MAX_COLUMNS} columns as whole numbers.`);
      return;
    }

    onInsert(rowCount, columnCount);
  }

  return (
    <Modal open={open} title="Insert table" onClose={onClose} manageFocus>
      <form className="table-form" onSubmit={submit} noValidate>
        <p>Up to {MAX_ROWS} rows and {MAX_COLUMNS} columns.</p>
        <div className="table-dimensions">
          <label>
            Rows
            <input
              type="number"
              min="1"
              max={MAX_ROWS}
              step="1"
              required
              data-initial-focus
              value={rows}
              onChange={(event) => setRows(event.target.value)}
            />
          </label>
          <label>
            Columns
            <input
              type="number"
              min="1"
              max={MAX_COLUMNS}
              step="1"
              required
              value={columns}
              onChange={(event) => setColumns(event.target.value)}
            />
          </label>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="button ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary">
            Create table
          </button>
        </div>
      </form>
    </Modal>
  );
}

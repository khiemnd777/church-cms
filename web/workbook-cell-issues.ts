import { useRef, useState } from "react";
import type { ApiError } from "./api";

interface CellIssue<Value> {
  value: Value;
  original: string;
  version: number;
  message: string;
}

export const workbookCellKey = (path: string, row: string, column: string) =>
  `${path}/${row}/${column}`;

export function workbookCellError(error: ApiError, field: string) {
  return error.code === "VERSION_CONFLICT"
    ? "Dòng đã thay đổi. Hoàn tác để xem giá trị mới nhất."
    : (error.fieldErrors?.[field] ?? error.message);
}

export function useWorkbookCellIssues<Value>() {
  const [issues, setIssues] = useState<Record<string, CellIssue<Value>>>({});
  const [restoring, setRestoring] = useState(false);
  const restoreBusy = useRef(false);

  function record(key: string, issue: CellIssue<Value>) {
    setIssues((previous) => ({ ...previous, [key]: issue }));
  }

  function clear(key: string) {
    setIssues((previous) => {
      if (!previous[key]) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }

  async function restore(
    key: string,
    reload: () => Promise<void>,
    errorText: (e: unknown) => string,
  ) {
    if (restoreBusy.current) return;
    restoreBusy.current = true;
    setRestoring(true);
    try {
      await reload();
      clear(key);
    } catch (error) {
      const message = errorText(error);
      setIssues((previous) => {
        const issue = previous[key];
        return issue ? { ...previous, [key]: { ...issue, message } } : previous;
      });
    } finally {
      restoreBusy.current = false;
      setRestoring(false);
    }
  }

  return { issues, record, clear, restoring, restore };
}

export type WorkbookCellIssues<Value> = ReturnType<typeof useWorkbookCellIssues<Value>>;

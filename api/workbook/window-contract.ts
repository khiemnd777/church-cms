export const workbookWindowHeader = "x-workbook-window";
export const workbookWindowContentType = "application/x-ndjson";
export const maxWorkbookWindow = 2000;

export interface WorkbookWindowArea {
  first: number;
  last: number;
  travel: 0 | 1 | 2;
  pinned: number;
  rowHeight: number;
}

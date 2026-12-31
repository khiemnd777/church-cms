import {
  type FocusEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import type { WorkbookWindowArea } from "../api/workbook/window-contract";

const mobileQuery = "(max-width: 900px)";
export const workbookWindowedRowCount = 50;

export function isWorkbookMobile() {
  return window.matchMedia(mobileQuery).matches;
}

function subscribe(listener: () => void) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

export function useWorkbookMobile() {
  return useSyncExternalStore(subscribe, isWorkbookMobile, () => false);
}

export type WorkbookScroll = {
  top: number;
  at: number;
  travel: WorkbookWindowArea["travel"];
  speed: number;
};

export function workbookScroll(previous: WorkbookScroll, top: number, at: number): WorkbookScroll {
  const distance = top - previous.top;
  if (!distance) return previous;
  return {
    top,
    at,
    travel: distance < 0 ? 1 : 2,
    speed: Math.abs(distance) / Math.max(at - previous.at, 16),
  };
}

export function workbookRecordScroller(root: HTMLElement): HTMLElement | Window {
  const body = root.closest<HTMLElement>(".profile-workbook-body");
  return body ?? window;
}

export function workbookScrollTop(scroller: HTMLElement | Window) {
  return scroller instanceof HTMLElement ? scroller.scrollTop : scroller.scrollY;
}

const workbookAreaReaders = new WeakMap<HTMLElement, () => WorkbookWindowArea | undefined>();
const workbookViewport = ".workbook-grid-scroll, [data-workbook-record-list]";

export function registerWorkbookViewport(
  element: HTMLElement,
  read: () => WorkbookWindowArea | undefined,
) {
  workbookAreaReaders.set(element, read);
  return () => workbookAreaReaders.delete(element);
}

export function workbookWindowArea(root: HTMLElement | null) {
  const viewport =
    root?.closest<HTMLElement>(workbookViewport) ??
    root?.querySelector<HTMLElement>(workbookViewport);
  return viewport ? workbookAreaReaders.get(viewport)?.() : undefined;
}

export function useWorkbookEditorFocus(
  root: RefObject<HTMLElement | null>,
  mobile: boolean,
  editing: boolean,
  field?: string,
) {
  const previousMobile = useRef(mobile);
  const lastField = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const switched = previousMobile.current !== mobile;
    previousMobile.current = mobile;
    const previous = lastField.current;
    if (!editing) lastField.current = null;
    if (!switched || !editing || (!mobile && field)) return;

    const fieldId = previous?.dataset.workbookEditor ?? field;
    const controls = root.current?.querySelectorAll<HTMLElement>(
      "[data-workbook-editor]:not(:disabled)",
    );
    const target = Array.from(controls ?? []).find((control) =>
      fieldId ? control.dataset.workbookEditor === fieldId : true,
    );
    target?.focus();
    if (target instanceof HTMLTextAreaElement && previous instanceof HTMLTextAreaElement)
      target.setSelectionRange(
        previous.selectionStart,
        previous.selectionEnd,
        previous.selectionDirection,
      );
  }, [root, mobile, editing, field]);

  return (event: FocusEvent<HTMLElement>) => {
    if (
      editing &&
      event.target instanceof HTMLElement &&
      event.target.hasAttribute("data-workbook-editor")
    )
      lastField.current = event.target;
  };
}

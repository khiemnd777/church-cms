import {
  type Dispatch,
  type SetStateAction,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { TenantMutationConfirmation } from "./tenant-mutation";

interface WorkbookRowVersion {
  id: string;
  version: number;
}

export function isConfirmedWorkbookCell(
  { intent, checking }: TenantMutationConfirmation,
  path: string,
  row: WorkbookRowVersion,
  receipt?: WorkbookRowVersion,
) {
  return (
    !checking &&
    intent.method === "PATCH" &&
    intent.path === `${path}/${row.id}` &&
    intent.version === row.version &&
    receipt?.id === row.id &&
    receipt.version === row.version + 1
  );
}

export function useWorkbookRowConfirmation<
  Row extends WorkbookRowVersion,
  Page extends { items: Row[] },
>(scope: string, setPage: Dispatch<SetStateAction<Page | null>>) {
  const view = useMemo(() => ({ scope, controller: null as AbortController | null }), [scope]);
  const current = useRef<typeof view | null>(null);
  const [waitingView, setWaitingView] = useState<typeof view | null>(null);

  useLayoutEffect(() => {
    current.current = view;
    return () => {
      view.controller?.abort();
      current.current = null;
    };
  }, [view]);

  const isCurrent = () => current.current === view;

  function confirm(
    row: WorkbookRowVersion,
    read: (signal: AbortSignal) => Promise<Row | undefined>,
    merge: (loaded: Row, confirmed: Row) => Row,
    reload: (error?: unknown) => void,
  ) {
    if (!isCurrent()) return;
    view.controller?.abort();
    const controller = new AbortController();
    view.controller = controller;
    setWaitingView(view);
    const active = () => isCurrent() && !controller.signal.aborted;
    void read(controller.signal)
      .then((confirmed) => {
        if (!active()) return;
        if (confirmed?.id !== row.id || confirmed.version !== row.version + 1) {
          reload();
          return;
        }
        setPage((page) => {
          const index = page?.items.findIndex((item) => item.id === row.id) ?? -1;
          const loaded = page?.items[index];
          if (!page || !loaded || loaded.version !== row.version) return page;
          const items = [...page.items];
          items[index] = merge(loaded, confirmed);
          return { ...page, items };
        });
      })
      .catch((error: unknown) => {
        if (active()) reload(error);
      })
      .finally(() => {
        if (view.controller === controller) view.controller = null;
        if (active()) setWaitingView(null);
      });
  }

  return { confirm, isCurrent, waiting: waitingView === view };
}

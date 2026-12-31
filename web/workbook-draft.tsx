import {
  type ReactNode,
  type SetStateAction,
  useCallback,
  useState,
  useSyncExternalStore,
} from "react";

function createDraftStore<T>() {
  let draft: T | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => draft,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update(change: SetStateAction<T | null>) {
      const next =
        typeof change === "function" ? (change as (old: T | null) => T | null)(draft) : change;
      if (next !== draft) {
        draft = next;
        for (const listener of listeners) listener();
      }
      return next;
    },
  };
}

export function useWorkbookDraft<T>() {
  const [store] = useState(createDraftStore<T>);
  const [draft, setVisibleDraft] = useState<T | null>(null);
  const setDraft = useCallback(
    (change: SetStateAction<T | null>) => setVisibleDraft(store.update(change)),
    [store],
  );
  return { draft, setDraft, draftStore: store };
}

export function WorkbookDraftField<T, Value>({
  store,
  select,
  children,
}: {
  store: ReturnType<typeof createDraftStore<T>>;
  select: (draft: T | null) => Value;
  children: (value: Value) => ReactNode;
}) {
  const read = () => select(store.read());
  return children(useSyncExternalStore(store.subscribe, read, read));
}

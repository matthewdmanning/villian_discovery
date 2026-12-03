import { useCallback, useEffect, useRef } from "react";

/**
 * Gives a full-screen sheet one history entry, so the system back gesture comes here instead of leaving the app.
 * With unsaved edits, back (and leaving the page) is intercepted: the entry is restored and `onUnsaved` asks first.
 * Returns `leave`, which exits through history so the entry is consumed and `onClose` runs.
 */
export function useSheetHistory({ dirty, onClose, onUnsaved }: { dirty: boolean; onClose(): void; onUnsaved(): void }) {
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const closing = useRef(false);
  const onUnsavedRef = useRef(onUnsaved);
  onUnsavedRef.current = onUnsaved;

  useEffect(() => {
    history.pushState({ playerSheet: true }, "");
    const onPop = () => {
      if (closing.current || !dirtyRef.current) {
        onClose();
        return;
      }
      // Unsaved edits: restore the entry and ask.
      history.pushState({ playerSheet: true }, "");
      onUnsavedRef.current();
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    addEventListener("popstate", onPop);
    addEventListener("beforeunload", onUnload);
    return () => {
      removeEventListener("popstate", onPop);
      removeEventListener("beforeunload", onUnload);
    };
  }, [onClose]);

  return useCallback(() => {
    closing.current = true;
    history.back();
  }, []);
}

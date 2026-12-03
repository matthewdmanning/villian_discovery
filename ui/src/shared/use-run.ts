import { useCallback, useState } from "react";

export type Run = {
  /** True while a run is in progress. */
  busy: boolean;
  /** Failure message of the latest run; undefined while running or after success. */
  error: string | undefined;
  /** Run `task`, tracking `busy` and `error`. A rejection becomes `error` instead of propagating. */
  run(task: () => Promise<void>): Promise<void>;
};

/** Busy and error state for a request started by a button. */
export function useRun(): Run {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = useCallback(async (task: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await task();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run };
}

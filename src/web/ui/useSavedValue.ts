import { useEffect, useRef, useState } from 'react';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * For a control that shows a stored setting and saves it on change (a checkbox, a select).
 *
 * Binding such a control straight to the server value makes it snap back: React restores the old
 * value right after the event, and mutation state only updates a tick later. This hook shows the
 * value being saved at once, keeps it until the stored value catches up (so it never flickers
 * back while the data refreshes), and returns to the stored value if saving fails.
 */
export function useSavedValue<T>(stored: T, save: (value: T) => Promise<unknown>) {
  const [pending, setPending] = useState<{ value: T; settled: boolean } | null>(null);
  const [error, setError] = useState<Error>();
  const latestStored = useRef(stored);

  useEffect(() => {
    latestStored.current = stored;
    // A saved value is released as soon as the stored value moves (normally to that same value).
    setPending((current) => (current?.settled ? null : current));
  }, [stored]);

  const set = (value: T) => {
    setError(undefined);
    setPending({ value, settled: false });
    save(value).then(
      () => setPending((current) => (current && same(current.value, value) ? (same(latestStored.current, value) ? null : { value, settled: true }) : current)),
      (reason: unknown) => {
        setPending(null);
        setError(reason instanceof Error ? reason : new Error(String(reason)));
      },
    );
  };

  return { value: pending ? pending.value : stored, set, saving: pending !== null && !pending.settled, error };
}

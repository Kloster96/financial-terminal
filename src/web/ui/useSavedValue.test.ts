// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSavedValue } from './useSavedValue';

/** A save the test resolves or rejects by hand, like a slow request. */
function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useSavedValue: a control bound to a stored setting never snaps back while saving', () => {
  it('shows the new value at once and keeps it until the stored value catches up', async () => {
    const save = deferred();
    const { result, rerender } = renderHook(({ stored }) => useSavedValue(stored, () => save.promise), { initialProps: { stored: false } });

    act(() => result.current.set(true));
    expect(result.current).toMatchObject({ value: true, saving: true });

    await act(async () => save.resolve());
    expect(result.current.value).toBe(true); // the server answered, but the stored value is still the old one
    rerender({ stored: true });
    expect(result.current).toMatchObject({ value: true, saving: false });
    rerender({ stored: false }); // later changes come from the server again
    expect(result.current.value).toBe(false);
  });

  it('lets go at once when the stored value was refreshed before the save settled', async () => {
    const save = deferred();
    const { result, rerender } = renderHook(({ stored }) => useSavedValue(stored, () => save.promise), { initialProps: { stored: 30 } });
    act(() => result.current.set(120));
    rerender({ stored: 120 });
    await act(async () => save.resolve());
    expect(result.current).toMatchObject({ value: 120, saving: false });
  });

  it('goes back to the stored value and reports the error when saving fails', async () => {
    const save = deferred();
    const { result } = renderHook(() => useSavedValue('status', () => save.promise));
    act(() => result.current.set('goal'));
    await act(async () => save.reject(new Error('Sin conexión')));
    expect(result.current).toMatchObject({ value: 'status', saving: false });
    expect(result.current.error?.message).toBe('Sin conexión');
  });

  it('compares lists and objects by content (e.g. the order of the home modules)', async () => {
    const save = deferred();
    const { result, rerender } = renderHook(({ stored }) => useSavedValue(stored, () => save.promise), { initialProps: { stored: ['a', 'b'] } });
    act(() => result.current.set(['b', 'a']));
    await act(async () => save.resolve());
    rerender({ stored: ['b', 'a'] });
    expect(result.current).toMatchObject({ value: ['b', 'a'], saving: false });
  });
});

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNow } from './useNow.ts';

// MH-21, MH-22: a page left open follows the clock, so its hikes move between states.

const START = new Date(2026, 10, 26, 7, 59, 30);

describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts from the current time', () => {
    const { result } = renderHook(() => useNow());
    expect(result.current).toEqual(START);
  });

  it('refreshes the time every 30 seconds by default', () => {
    const { result } = renderHook(() => useNow());

    act(() => {
      vi.advanceTimersByTime(29_999);
    });
    expect(result.current).toEqual(START);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toEqual(new Date(2026, 10, 26, 8, 0, 0));
  });

  it('follows the given interval', () => {
    const { result } = renderHook(() => useNow(1_000));
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current).toEqual(new Date(2026, 10, 26, 7, 59, 31));
  });

  it('restarts the timer when the interval changes', () => {
    const { result, rerender } = renderHook(({ every }) => useNow(every), {
      initialProps: { every: 60_000 },
    });
    rerender({ every: 1_000 });
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current).toEqual(new Date(2026, 10, 26, 7, 59, 31));
    // The old timer of one minute is gone: only the new one is left.
    expect(vi.getTimerCount()).toBe(1);
  });

  it('stops the timer when the page goes away', () => {
    const { unmount } = renderHook(() => useNow());
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

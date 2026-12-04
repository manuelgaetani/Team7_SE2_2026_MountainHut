import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNow } from './useNow.ts';

// MH-21: the current time, refreshed so an open page moves a hike to Past at its return.
describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts from the current time', () => {
    const { result } = renderHook(() => useNow());
    expect(result.current).toEqual(new Date(2026, 10, 26, 10, 0, 0));
  });

  it('refreshes every 30 seconds by default, not before', () => {
    const { result } = renderHook(() => useNow());
    act(() => vi.advanceTimersByTime(29_999));
    expect(result.current).toEqual(new Date(2026, 10, 26, 10, 0, 0));
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toEqual(new Date(2026, 10, 26, 10, 0, 30));
    act(() => vi.advanceTimersByTime(30_000));
    expect(result.current).toEqual(new Date(2026, 10, 26, 10, 1, 0));
  });

  it('refreshes at the interval it is given', () => {
    const { result } = renderHook(() => useNow(1_000));
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current).toEqual(new Date(2026, 10, 26, 10, 0, 1));
  });

  it('restarts the timer when the interval changes', () => {
    const { result, rerender } = renderHook(({ every }) => useNow(every), {
      initialProps: { every: 30_000 },
    });
    rerender({ every: 5_000 });
    act(() => vi.advanceTimersByTime(5_000));
    expect(result.current).toEqual(new Date(2026, 10, 26, 10, 0, 5));
    expect(vi.getTimerCount()).toBe(1);
  });

  it('stops the timer when the page goes away', () => {
    const { unmount } = renderHook(() => useNow());
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

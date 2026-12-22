import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePersistentState } from './usePersistentState';

describe('usePersistentState', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('저장된 값이 없으면 fallback으로 시작한다', () => {
    const { result } = renderHook(() => usePersistentState('k', 'init'));
    expect(result.current[0]).toBe('init');
  });

  it('저장된 값이 있으면 그 값으로 시작한다', () => {
    localStorage.setItem('k', JSON.stringify('saved'));
    const { result } = renderHook(() => usePersistentState('k', 'init'));
    expect(result.current[0]).toBe('saved');
  });

  it('값을 바꾸면 localStorage에도 저장한다', () => {
    const { result } = renderHook(() => usePersistentState('k', 'init'));
    act(() => result.current[1]('changed'));
    expect(JSON.parse(localStorage.getItem('k')!)).toBe('changed');
  });

  it('다시 마운트해도 마지막 값이 유지된다', () => {
    const first = renderHook(() => usePersistentState('k', 'init'));
    act(() => first.result.current[1]('changed'));
    first.unmount();

    const second = renderHook(() => usePersistentState('k', 'init'));
    expect(second.result.current[0]).toBe('changed');
  });

  it('parse가 거부한 저장값은 무시하고 fallback으로 시작한다', () => {
    localStorage.setItem('k', JSON.stringify(42));
    const { result } = renderHook(() =>
      usePersistentState('k', 'init', (raw) => (typeof raw === 'string' ? raw : undefined)),
    );
    expect(result.current[0]).toBe('init');
  });
});

describe('usePersistentState 저장 영역과 용량 초과', () => {
  const LIMIT = 16;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (value.length > LIMIT) throw new DOMException('quota', 'QuotaExceededError');
      original.call(this, key, value);
    });
  });

  it('area가 session이면 sessionStorage에만 저장한다', () => {
    const { result } = renderHook(() => usePersistentState('k', 'a', undefined, { area: 'session' }));
    act(() => result.current[1]('b'));
    expect(sessionStorage.getItem('k')).toBe('"b"');
    expect(localStorage.getItem('k')).toBeNull();
  });

  it('용량을 넘으면 shrink로 줄여서 다시 저장하고 trimmed를 알린다', () => {
    const onSaveIssue = vi.fn();
    const { result } = renderHook(() =>
      usePersistentState<string[]>('k', [], undefined, {
        shrink: (list) => (list.length > 1 ? list.slice(0, -1) : undefined),
        onSaveIssue,
      }),
    );
    act(() => result.current[1](['aaaa', 'bbbb', 'cccc']));
    expect(result.current[0]).toEqual(['aaaa', 'bbbb']);
    expect(JSON.parse(localStorage.getItem('k')!)).toEqual(['aaaa', 'bbbb']);
    expect(onSaveIssue).toHaveBeenCalledWith('trimmed');
  });

  it('더 줄일 수 없으면 값은 유지하고 failed를 알린다', () => {
    const onSaveIssue = vi.fn();
    const { result } = renderHook(() =>
      usePersistentState<string[]>('k', [], undefined, {
        shrink: (list) => (list.length > 1 ? list.slice(0, -1) : undefined),
        onSaveIssue,
      }),
    );
    act(() => result.current[1](['x'.repeat(30)]));
    expect(result.current[0]).toEqual(['x'.repeat(30)]);
    expect(onSaveIssue).toHaveBeenCalledWith('failed');
  });

  it('shrink가 없으면 저장 실패를 failed로 알린다', () => {
    const onSaveIssue = vi.fn();
    const { result } = renderHook(() =>
      usePersistentState('k', '', undefined, { onSaveIssue }),
    );
    act(() => result.current[1]('x'.repeat(30)));
    expect(onSaveIssue).toHaveBeenCalledWith('failed');
  });
});

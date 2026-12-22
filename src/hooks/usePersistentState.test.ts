import { describe, it, expect, beforeEach } from 'vitest';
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

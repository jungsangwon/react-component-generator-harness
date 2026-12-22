import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useApiKeys } from './useApiKeys';
import { STORAGE_KEYS } from '../utils/storage';

const keys = { anthropic: '', google: 'g-key' };

describe('useApiKeys', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('기본값에서는 키를 sessionStorage에만 저장한다', () => {
    const { result } = renderHook(() => useApiKeys());
    act(() => result.current.setApiKeys(keys));
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEYS.apiKeys)!)).toEqual(keys);
    expect(localStorage.getItem(STORAGE_KEYS.apiKeys)).toBeNull();
  });

  it('키 유지를 켜면 localStorage에도 저장하고 선택 자체도 기억한다', () => {
    const { result } = renderHook(() => useApiKeys());
    act(() => result.current.setApiKeys(keys));
    act(() => result.current.setRemember(true));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.apiKeys)!)).toEqual(keys);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.rememberKey)!)).toBe(true);
  });

  it('키 유지를 끄면 localStorage의 키를 지우고 세션 값은 남긴다', () => {
    const { result } = renderHook(() => useApiKeys());
    act(() => result.current.setApiKeys(keys));
    act(() => result.current.setRemember(true));
    act(() => result.current.setRemember(false));
    expect(localStorage.getItem(STORAGE_KEYS.apiKeys)).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEYS.apiKeys)!)).toEqual(keys);
  });

  it('키 유지가 켜져 있으면 localStorage에서 복원한다', () => {
    localStorage.setItem(STORAGE_KEYS.rememberKey, 'true');
    localStorage.setItem(STORAGE_KEYS.apiKeys, JSON.stringify(keys));
    const { result } = renderHook(() => useApiKeys());
    expect(result.current.remember).toBe(true);
    expect(result.current.apiKeys).toEqual(keys);
  });

  it('키 유지가 꺼져 있으면 sessionStorage에서 복원한다', () => {
    sessionStorage.setItem(STORAGE_KEYS.apiKeys, JSON.stringify(keys));
    const { result } = renderHook(() => useApiKeys());
    expect(result.current.apiKeys).toEqual(keys);
  });

  it('키 유지가 꺼져 있으면 localStorage에 남은 이전 키는 읽지 않고 지운다', () => {
    localStorage.setItem(STORAGE_KEYS.apiKeys, JSON.stringify(keys));
    const { result } = renderHook(() => useApiKeys());
    expect(result.current.apiKeys).toEqual({ anthropic: '', google: '' });
    expect(localStorage.getItem(STORAGE_KEYS.apiKeys)).toBeNull();
  });
});

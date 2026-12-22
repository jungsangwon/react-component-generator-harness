import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useComponentGenerator } from './useComponentGenerator';
import { STORAGE_KEYS } from '../utils/storage';

const stored = [
  { id: 'a', prompt: '첫 번째', code: 'const A = 1;', createdAt: '2026-01-02T03:04:05.000Z' },
  { id: 'b', prompt: '두 번째', code: 'const B = 2;', createdAt: '2026-01-02T03:05:05.000Z' },
];

describe('useComponentGenerator 영속성', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('저장된 컴포넌트 목록을 불러오고 createdAt을 Date로 복원한다', () => {
    localStorage.setItem(STORAGE_KEYS.components, JSON.stringify(stored));
    const { result } = renderHook(() => useComponentGenerator());
    expect(result.current.components).toHaveLength(2);
    expect(result.current.components[0].createdAt).toBeInstanceOf(Date);
  });

  it('컴포넌트를 삭제하면 저장소에서도 사라진다', () => {
    localStorage.setItem(STORAGE_KEYS.components, JSON.stringify(stored));
    const { result } = renderHook(() => useComponentGenerator());
    act(() => result.current.removeComponent('a'));
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.components)!);
    expect(saved.map((c: { id: string }) => c.id)).toEqual(['b']);
  });

  it('전체 삭제하면 저장소도 비어 있다', () => {
    localStorage.setItem(STORAGE_KEYS.components, JSON.stringify(stored));
    const { result } = renderHook(() => useComponentGenerator());
    act(() => result.current.clearAll());
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.components)!)).toEqual([]);
  });
});

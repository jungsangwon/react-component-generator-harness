import { describe, it, expect, beforeEach, vi } from 'vitest';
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

describe('useComponentGenerator 생성 결과와 저장 공간', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('생성에 성공하면 true를 반환한다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'const A = 1;' })));
    const { result } = renderHook(() => useComponentGenerator());
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.generate('p', 'key', 'google');
    });
    expect(ok).toBe(true);
  });

  it('생성에 실패하면 false를 반환하고 에러를 설정한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: '키가 잘못됐어요' }, { status: 401 })),
    );
    const { result } = renderHook(() => useComponentGenerator());
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.generate('p', 'key', 'google');
    });
    expect(ok).toBe(false);
    expect(result.current.error).toBe('키가 잘못됐어요');
  });

  it('저장 공간이 부족하면 오래된 컴포넌트를 덜어내고 안내 문구를 노출한다', async () => {
    const big = (id: string) => ({
      id,
      prompt: 'p',
      code: 'x'.repeat(100),
      createdAt: '2026-01-02T03:04:05.000Z',
    });
    localStorage.setItem(STORAGE_KEYS.components, JSON.stringify([big('old1'), big('old2')]));

    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (value.length > 500) throw new DOMException('quota', 'QuotaExceededError');
      original.call(this, key, value);
    });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'x'.repeat(100) })));

    const { result } = renderHook(() => useComponentGenerator());
    await act(async () => {
      await result.current.generate('새 프롬프트', 'key', 'google');
    });

    expect(result.current.components).toHaveLength(2);
    expect(result.current.components.map((c) => c.id)).not.toContain('old2');
    expect(result.current.storageNotice).toMatch(/저장 공간/);
  });
});

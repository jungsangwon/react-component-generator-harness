import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadStored, saveStored } from './storage';

describe('storage', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('저장한 값을 그대로 불러온다', () => {
    expect(saveStored('k', { a: 1 })).toBe(true);
    expect(loadStored('k', null)).toEqual({ a: 1 });
  });

  it('저장된 값이 없으면 fallback을 반환한다', () => {
    expect(loadStored('missing', 'fallback')).toBe('fallback');
  });

  it('JSON이 깨져 있으면 fallback을 반환한다', () => {
    localStorage.setItem('k', '{broken');
    expect(loadStored('k', 'fallback')).toBe('fallback');
  });

  it('parse가 undefined를 반환하면 fallback을 반환한다', () => {
    saveStored('k', 123);
    expect(loadStored('k', 'fallback', () => undefined)).toBe('fallback');
  });

  it('parse가 반환한 값을 사용한다', () => {
    saveStored('k', 2);
    expect(loadStored('k', 0, (raw) => (raw as number) * 10)).toBe(20);
  });

  it('저장 중 예외(용량 초과 등)가 나도 던지지 않고 false를 반환한다', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    expect(saveStored('k', 1)).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import { parseProvider, parseApiKeys, parseStringList, parseComponents } from './parsers';

describe('parseProvider', () => {
  it('유효한 provider만 통과시킨다', () => {
    expect(parseProvider('google')).toBe('google');
    expect(parseProvider('anthropic')).toBe('anthropic');
  });

  it('알 수 없는 값은 undefined를 반환한다', () => {
    expect(parseProvider('openai')).toBeUndefined();
    expect(parseProvider(1)).toBeUndefined();
  });
});

describe('parseApiKeys', () => {
  it('provider별 문자열 키를 읽는다', () => {
    expect(parseApiKeys({ anthropic: 'a', google: 'g' })).toEqual({ anthropic: 'a', google: 'g' });
  });

  it('누락되었거나 문자열이 아닌 키는 빈 문자열로 채운다', () => {
    expect(parseApiKeys({ google: 5 })).toEqual({ anthropic: '', google: '' });
  });

  it('객체가 아니면 undefined를 반환한다', () => {
    expect(parseApiKeys('x')).toBeUndefined();
    expect(parseApiKeys(null)).toBeUndefined();
  });
});

describe('parseStringList', () => {
  it('문자열만 남긴다', () => {
    expect(parseStringList(['a', 1, 'b', null])).toEqual(['a', 'b']);
  });

  it('배열이 아니면 undefined를 반환한다', () => {
    expect(parseStringList('a')).toBeUndefined();
  });
});

describe('parseComponents', () => {
  const valid = { id: '1', prompt: 'p', code: 'c', createdAt: '2026-01-02T03:04:05.000Z' };

  it('createdAt 문자열을 Date로 복원한다', () => {
    const result = parseComponents([valid]);
    expect(result).toHaveLength(1);
    expect(result![0].createdAt).toBeInstanceOf(Date);
    expect(result![0].createdAt.toISOString()).toBe(valid.createdAt);
  });

  it('필드가 잘못된 항목은 걸러낸다', () => {
    const result = parseComponents([valid, { id: 2 }, null, { ...valid, createdAt: 'not-a-date' }]);
    expect(result).toHaveLength(1);
  });

  it('배열이 아니면 undefined를 반환한다', () => {
    expect(parseComponents({})).toBeUndefined();
  });
});

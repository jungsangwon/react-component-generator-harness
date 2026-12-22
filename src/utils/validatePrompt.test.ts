import { describe, it, expect } from 'vitest';
import { validatePrompt, MAX_PROMPT_LENGTH } from './validatePrompt';

describe('validatePrompt', () => {
  it('최대 길이는 500자다', () => {
    expect(MAX_PROMPT_LENGTH).toBe(500);
  });

  it('500자 프롬프트는 유효하다', () => {
    const result = validatePrompt('가'.repeat(500));
    expect(result).toEqual({ valid: true, length: 500 });
  });

  it('501자 프롬프트는 유효하지 않고 오류 메시지를 반환한다', () => {
    const result = validatePrompt('가'.repeat(501));
    expect(result.valid).toBe(false);
    expect(result.length).toBe(501);
    expect(result.error).toBe('프롬프트는 500자 이하로 입력해주세요.');
  });

  it('빈 프롬프트는 길이 검증을 통과한다', () => {
    expect(validatePrompt('')).toEqual({ valid: true, length: 0 });
  });

  it('앞뒤 공백은 글자 수에서 제외한다', () => {
    const result = validatePrompt(`  ${'a'.repeat(500)}  `);
    expect(result).toEqual({ valid: true, length: 500 });
  });

  it('이모지는 한 글자로 센다', () => {
    const result = validatePrompt('😀'.repeat(500));
    expect(result).toEqual({ valid: true, length: 500 });
  });
});

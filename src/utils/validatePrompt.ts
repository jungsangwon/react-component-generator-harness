export const MAX_PROMPT_LENGTH = 500;

export interface PromptValidation {
  valid: boolean;
  length: number;
  error?: string;
}

/** 제출 기준(앞뒤 공백 제외, 유니코드 문자 단위)으로 프롬프트 길이를 검증한다. */
export function validatePrompt(prompt: string): PromptValidation {
  const length = Array.from(prompt.trim()).length;

  if (length > MAX_PROMPT_LENGTH) {
    return {
      valid: false,
      length,
      error: `프롬프트는 ${MAX_PROMPT_LENGTH}자 이하로 입력해주세요.`,
    };
  }

  return { valid: true, length };
}

import { stripCodeFences, ensureRenderCall } from './generator';

// 업스트림 SSE 스트림 파싱과 프로바이더별 델타 추출 (순수 로직).

/** SSE 스트림에서 `data:` 줄의 페이로드를 순서대로 내보낸다. */
export async function* readSseData(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const parseLine = (line: string): string | null => {
    const trimmed = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (!trimmed.startsWith('data:')) return null;
    return trimmed.slice(5).replace(/^ /, '');
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const data = parseLine(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 1);
        if (data !== null) yield data;
      }
    }
    buffer += decoder.decode();
    const rest = parseLine(buffer);
    if (rest !== null && rest !== '') yield rest;
  } finally {
    reader.releaseLock();
  }
}

const TRUNCATED_MESSAGE = '생성된 코드가 너무 길어 잘렸습니다. 더 간단한 컴포넌트를 요청해주세요.';

function safeParse(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

/** Anthropic 스트림 이벤트에서 텍스트 델타를 뽑는다. 에러 이벤트와 max_tokens 잘림은 던진다. */
export function anthropicDelta(data: string): string {
  const event = safeParse(data) as {
    type?: string;
    error?: { type?: string };
    delta?: { type?: string; text?: string; stop_reason?: string };
  } | null;
  if (!event) return '';
  if (event.type === 'error') {
    // 스트림 도중 에러는 HTTP 200으로 오므로, describeError가 매핑할 수 있게 상태 코드를 메시지에 넣는다.
    const status = event.error?.type === 'rate_limit_error' ? 429 : 503;
    throw new Error(`Claude API error: ${status}`);
  }
  if (event.type === 'message_delta' && event.delta?.stop_reason === 'max_tokens') {
    throw new Error(TRUNCATED_MESSAGE);
  }
  if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
    return event.delta.text ?? '';
  }
  return '';
}

/** Gemini 스트림 청크에서 텍스트를 뽑는다. MAX_TOKENS 잘림은 던진다. */
export function googleDelta(data: string): string {
  const chunk = safeParse(data) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
  } | null;
  const candidate = chunk?.candidates?.[0];
  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw new Error(TRUNCATED_MESSAGE);
  }
  return candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
}

/**
 * 에러를 사용자용 문구와 HTTP 상태로 바꾼다. 라우터의 503/429 매핑과 스트림 error 이벤트가 함께 쓴다.
 * 상태 코드 문자열(`API error: 401`)과 한국어 문구만 통과시키고, 그 외는 URL·키가 새지 않도록 고정 문구로 바꾼다.
 */
export function describeError(err: unknown): { status: number; message: string } {
  const message = err instanceof Error ? err.message : '';

  if (message.includes('503')) {
    return { status: 503, message: 'API 서버가 일시적으로 과부하 상태입니다. 잠시 후 다시 시도해주세요.' };
  }
  if (message.includes('429')) {
    return { status: 429, message: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.' };
  }
  if (/API error: \d+/.test(message) || /[\uAC00-\uD7A3]/.test(message)) {
    return { status: 500, message };
  }
  return { status: 500, message: '컴포넌트를 생성하는 중 오류가 발생했어요.' };
}

export type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; code: string }
  | { type: 'error'; message: string };

/** 업스트림 SSE 페이로드를 delta → done(보정된 최종 코드) | error 이벤트로 바꾼다. */
export async function* streamEvents(
  data: AsyncIterable<string>,
  delta: (data: string) => string,
): AsyncGenerator<StreamEvent> {
  let full = '';
  try {
    for await (const payload of data) {
      const text = delta(payload);
      if (!text) continue;
      full += text;
      yield { type: 'delta', text };
    }
    yield { type: 'done', code: ensureRenderCall(stripCodeFences(full)) };
  } catch (err) {
    yield { type: 'error', message: describeError(err).message };
  }
}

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

  let finished = false;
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
    finished = true;
  } finally {
    // 소비를 중간에 멈추면(종료 신호 이후 break, 에러 중단) 업스트림 본문을 취소해 연결을 바로 돌려준다.
    if (!finished) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export const TRUNCATED_MESSAGE = '생성된 코드가 너무 길어 잘렸습니다. 더 간단한 컴포넌트를 요청해주세요.';
export const INTERRUPTED_MESSAGE = '응답이 중단되었어요. 다시 시도해주세요.';
const BLOCKED_MESSAGE = '생성이 중간에 중단되었어요. 다른 요청으로 다시 시도해주세요.';

function safeParse(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

// Anthropic 스트림 에러 타입별 HTTP 상태. 스트림 도중 에러는 HTTP 200으로 오므로 메시지에 상태를 넣는다.
const ANTHROPIC_ERROR_STATUS: Record<string, number> = {
  overloaded_error: 503,
  rate_limit_error: 429,
  authentication_error: 401,
  permission_error: 403,
  invalid_request_error: 400,
};

/** Anthropic 스트림 이벤트에서 텍스트 델타를 뽑는다. 에러 이벤트와 max_tokens 잘림은 던진다. */
export function anthropicDelta(data: string): string {
  const event = safeParse(data) as {
    type?: string;
    error?: { type?: string };
    delta?: { type?: string; text?: string; stop_reason?: string };
  } | null;
  if (!event) return '';
  if (event.type === 'error') {
    const status = ANTHROPIC_ERROR_STATUS[event.error?.type ?? ''] ?? 500;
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

/** Anthropic 스트림의 종료 신호(message_stop)인지 확인한다. */
export function anthropicIsEnd(data: string): boolean {
  return (safeParse(data) as { type?: string } | null)?.type === 'message_stop';
}

type GoogleChunk = {
  error?: { code?: number };
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
};

/** Gemini 스트림 청크에서 텍스트를 뽑는다. 에러 청크, MAX_TOKENS 잘림, STOP 이외의 중단은 던진다. */
export function googleDelta(data: string): string {
  const chunk = safeParse(data) as GoogleChunk | null;
  if (chunk?.error) {
    throw new Error(`Gemini API error: ${chunk.error.code ?? 500}`);
  }
  const candidate = chunk?.candidates?.[0];
  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw new Error(TRUNCATED_MESSAGE);
  }
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
    throw new Error(BLOCKED_MESSAGE);
  }
  return candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
}

/** Gemini 청크에 finishReason이 있으면 정상 종료 신호로 본다. */
export function googleIsEnd(data: string): boolean {
  const chunk = safeParse(data) as GoogleChunk | null;
  return Boolean(chunk?.candidates?.[0]?.finishReason);
}

const UPSTREAM_STATUS_ERROR = /^(Claude|Gemini) API error: \d{3}$/;
const SAFE_MESSAGES = new Set([TRUNCATED_MESSAGE, INTERRUPTED_MESSAGE, BLOCKED_MESSAGE]);

/**
 * 에러를 사용자용 문구와 HTTP 상태로 바꾼다. 라우터의 503/429 매핑과 스트림 error 이벤트가 함께 쓴다.
 * 정확한 `<Provider> API error: <3자리 코드>` 형식과 서버가 정한 고정 문구만 통과시키고, 그 외는 URL·키가 새지 않도록 고정 문구로 바꾼다.
 */
export function describeError(err: unknown): { status: number; message: string } {
  const message = err instanceof Error ? err.message : '';

  if (message.includes('503')) {
    return { status: 503, message: 'API 서버가 일시적으로 과부하 상태입니다. 잠시 후 다시 시도해주세요.' };
  }
  if (message.includes('429')) {
    return { status: 429, message: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.' };
  }
  if (UPSTREAM_STATUS_ERROR.test(message) || SAFE_MESSAGES.has(message)) {
    return { status: 500, message };
  }
  return { status: 500, message: '컴포넌트를 생성하는 중 오류가 발생했어요.' };
}

export type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; code: string }
  | { type: 'error'; message: string };

/**
 * 업스트림 SSE 페이로드를 delta → done(보정된 최종 코드) | error 이벤트로 바꾼다.
 * done은 종료 신호(isEnd)를 본 뒤에만 보낸다. 신호 없이 끊기면 잘린 코드를 저장하지 않도록 error로 끝낸다.
 */
export async function* streamEvents(
  data: AsyncIterable<string>,
  delta: (data: string) => string,
  isEnd: (data: string) => boolean,
): AsyncGenerator<StreamEvent> {
  let full = '';
  let ended = false;
  try {
    for await (const payload of data) {
      const text = delta(payload);
      if (text) {
        full += text;
        yield { type: 'delta', text };
      }
      if (isEnd(payload)) {
        ended = true;
        break;
      }
    }
    if (!ended) throw new Error(INTERRUPTED_MESSAGE);
    yield { type: 'done', code: ensureRenderCall(stripCodeFences(full)) };
  } catch (err) {
    yield { type: 'error', message: describeError(err).message };
  }
}

/** 이벤트를 줄바꿈 구분 JSON(NDJSON) 바이트 스트림으로 바꾼다. 클라이언트가 끊으면 onCancel을 호출하고 이벤트 생성을 멈춘다. */
export function toNdjsonStream(
  events: AsyncGenerator<StreamEvent>,
  onCancel: () => void,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await events.next();
      if (done) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
    },
    async cancel() {
      onCancel();
      await events.return(undefined);
    },
  });
}

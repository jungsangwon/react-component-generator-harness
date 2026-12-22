export type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; code: string }
  | { type: 'error'; message: string };

function parseEvent(line: string): StreamEvent | null {
  if (!line.trim()) return null;
  try {
    const value = JSON.parse(line) as Partial<StreamEvent> & { type?: string };
    if (value.type === 'delta' && typeof (value as { text?: unknown }).text === 'string') {
      return value as StreamEvent;
    }
    if (value.type === 'done' && typeof (value as { code?: unknown }).code === 'string') {
      return value as StreamEvent;
    }
    if (value.type === 'error' && typeof (value as { message?: unknown }).message === 'string') {
      return value as StreamEvent;
    }
  } catch {
    // 형식이 맞지 않는 줄은 건너뛴다.
  }
  return null;
}

/** 서버가 보내는 줄바꿈 구분 JSON(NDJSON) 스트림을 이벤트로 읽는다. */
export async function* readStreamEvents(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<StreamEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const event = parseEvent(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 1);
        if (event) yield event;
      }
    }
    buffer += decoder.decode();
    const rest = parseEvent(buffer);
    if (rest) yield rest;
  } finally {
    reader.releaseLock();
  }
}

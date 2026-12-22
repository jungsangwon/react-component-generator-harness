import { describe, it, expect, vi } from 'vitest';
import {
  readSseData,
  anthropicDelta,
  anthropicIsEnd,
  googleDelta,
  googleIsEnd,
  describeError,
  streamEvents,
  toNdjsonStream,
  TRUNCATED_MESSAGE,
  INTERRUPTED_MESSAGE,
  type StreamEvent,
} from './stream';

function toStream(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const out: string[] = [];
  for await (const d of readSseData(stream)) out.push(d);
  return out;
}

describe('readSseData', () => {
  it('data: 줄의 페이로드를 순서대로 내보낸다', async () => {
    const out = await collect(toStream(['data: {"a":1}\n\ndata: {"a":2}\n\n']));
    expect(out).toEqual(['{"a":1}', '{"a":2}']);
  });

  it('청크 경계에서 줄이 잘려도 이어 붙여 파싱한다', async () => {
    const out = await collect(toStream(['data: {"a"', ':1}\n\nda', 'ta: {"a":2}\n\n']));
    expect(out).toEqual(['{"a":1}', '{"a":2}']);
  });

  it('event: 줄과 CRLF 줄바꿈은 무시하고 data만 뽑는다', async () => {
    const out = await collect(toStream(['event: x\r\ndata: hi\r\n\r\n']));
    expect(out).toEqual(['hi']);
  });

  it('마지막 줄에 개행이 없어도 남은 data를 내보낸다', async () => {
    const out = await collect(toStream(['data: tail']));
    expect(out).toEqual(['tail']);
  });

  it('소비를 중간에 멈추면 업스트림 스트림을 취소한다', async () => {
    const cancel = vi.fn();
    const enc = new TextEncoder();
    // 업스트림이 아직 열려 있는 중간 상태를 재현하려고 close()를 호출하지 않는다.
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode('data: a\n\ndata: b\n\n'));
      },
      cancel,
    });
    for await (const payload of readSseData(stream)) {
      expect(payload).toBe('a');
      break;
    }
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('멀티바이트 문자가 청크 경계에서 잘려도 깨지지 않는다', async () => {
    const bytes = new TextEncoder().encode('data: 한글\n\n');
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, 8));
        c.enqueue(bytes.slice(8));
        c.close();
      },
    });
    expect(await collect(stream)).toEqual(['한글']);
  });
});

describe('anthropicDelta', () => {
  it('content_block_delta의 text_delta 텍스트를 반환한다', () => {
    const data = JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'abc' } });
    expect(anthropicDelta(data)).toBe('abc');
  });

  it('텍스트가 없는 이벤트는 빈 문자열을 반환한다', () => {
    expect(anthropicDelta(JSON.stringify({ type: 'message_start' }))).toBe('');
  });

  it('overloaded_error는 503을 포함한 에러를 던진다', () => {
    const data = JSON.stringify({ type: 'error', error: { type: 'overloaded_error' } });
    expect(() => anthropicDelta(data)).toThrow('503');
  });

  it('JSON이 아닌 페이로드는 빈 문자열로 무시한다', () => {
    expect(anthropicDelta('not json')).toBe('');
  });

  it('authentication_error는 503이 아니라 401을 포함한 에러를 던진다', () => {
    const data = JSON.stringify({ type: 'error', error: { type: 'authentication_error' } });
    expect(() => anthropicDelta(data)).toThrow('Claude API error: 401');
    expect(() => anthropicDelta(data)).not.toThrow('503');
  });
});

describe('anthropicIsEnd', () => {
  it('message_stop 이벤트를 종료 신호로 본다', () => {
    expect(anthropicIsEnd(JSON.stringify({ type: 'message_stop' }))).toBe(true);
  });

  it('다른 이벤트는 종료 신호가 아니다', () => {
    expect(anthropicIsEnd(JSON.stringify({ type: 'content_block_delta' }))).toBe(false);
    expect(anthropicIsEnd('not json')).toBe(false);
  });
});

describe('googleDelta', () => {
  it('candidates의 parts 텍스트를 이어 붙여 반환한다', () => {
    const data = JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'a' }, { text: 'b' }] } }],
    });
    expect(googleDelta(data)).toBe('ab');
  });

  it('finishReason이 MAX_TOKENS면 잘림 에러를 던진다', () => {
    const data = JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'a' }] }, finishReason: 'MAX_TOKENS' }],
    });
    expect(() => googleDelta(data)).toThrow('너무 길어');
  });

  it('candidates가 없고 에러도 없는 청크는 빈 문자열을 반환한다', () => {
    expect(googleDelta('{}')).toBe('');
  });

  it('스트림 도중 error 청크가 오면 상태 코드를 포함한 에러를 던진다', () => {
    const data = JSON.stringify({ error: { code: 503, message: 'overloaded', status: 'UNAVAILABLE' } });
    expect(() => googleDelta(data)).toThrow('Gemini API error: 503');
  });

  it('SAFETY 등 STOP이 아닌 finishReason은 빈 결과로 넘기지 않고 중단 에러를 던진다', () => {
    const data = JSON.stringify({ candidates: [{ content: { parts: [] }, finishReason: 'SAFETY' }] });
    expect(() => googleDelta(data)).toThrow('중단');
  });
});

describe('googleIsEnd', () => {
  it('finishReason이 있는 청크를 종료 신호로 본다', () => {
    const data = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'a' }] }, finishReason: 'STOP' }] });
    expect(googleIsEnd(data)).toBe(true);
  });

  it('finishReason이 없는 청크는 종료 신호가 아니다', () => {
    expect(googleIsEnd(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'a' }] } }] }))).toBe(false);
  });
});

describe('anthropicDelta 추가 케이스', () => {
  it('rate_limit_error는 429를 포함한 에러를 던진다', () => {
    const data = JSON.stringify({ type: 'error', error: { type: 'rate_limit_error' } });
    expect(() => anthropicDelta(data)).toThrow('429');
  });

  it('stop_reason이 max_tokens이면 잘림 에러를 던진다', () => {
    const data = JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'max_tokens' } });
    expect(() => anthropicDelta(data)).toThrow('너무 길어');
  });
});

describe('describeError', () => {
  it('503이 포함되면 과부하 문구와 503을 반환한다', () => {
    expect(describeError(new Error('Claude API error: 503'))).toEqual({
      status: 503,
      message: 'API 서버가 일시적으로 과부하 상태입니다. 잠시 후 다시 시도해주세요.',
    });
  });

  it('429가 포함되면 요청 과다 문구와 429를 반환한다', () => {
    expect(describeError(new Error('Gemini API error: 429')).status).toBe(429);
  });

  it('상태 코드가 있는 업스트림 에러는 메시지를 그대로 둔다', () => {
    expect(describeError(new Error('Gemini API error: 401'))).toEqual({
      status: 500,
      message: 'Gemini API error: 401',
    });
  });

  it('허용된 한국어 문구는 그대로 둔다', () => {
    expect(describeError(new Error(TRUNCATED_MESSAGE)).message).toBe(TRUNCATED_MESSAGE);
  });

  it('상태 코드 뒤에 URL이 붙은 에러는 키가 새지 않도록 고정 문구로 바꾼다', () => {
    const out = describeError(new Error('Gemini API error: 401 https://x.com/?key=SECRET'));
    expect(out.message).not.toContain('SECRET');
    expect(out.message).toMatch(/오류/);
  });

  it('한국어가 섞여 있어도 URL이 붙은 메시지는 고정 문구로 바꾼다', () => {
    const out = describeError(new Error('생성 실패 https://x.com/?key=SECRET'));
    expect(out.message).not.toContain('SECRET');
  });

  it('그 외 예외 메시지는 URL 등이 새지 않도록 고정 문구로 바꾼다', () => {
    const out = describeError(new Error('fetch failed https://x.com/?key=SECRET'));
    expect(out.message).not.toContain('SECRET');
    expect(out.message).toMatch(/오류/);
  });
});

async function* gen(items: string[]) {
  yield* items;
}

const END = '<END>';

async function events(
  items: string[],
  delta: (d: string) => string = (d) => (d === END ? '' : d),
  isEnd: (d: string) => boolean = (d) => d === END,
) {
  const out: StreamEvent[] = [];
  for await (const e of streamEvents(gen(items), delta, isEnd)) out.push(e);
  return out;
}

describe('streamEvents', () => {
  it('델타를 delta 이벤트로 내보내고 종료 신호 뒤에 보정된 코드를 done으로 보낸다', async () => {
    const out = await events(['a', 'b', END]);
    expect(out[0]).toEqual({ type: 'delta', text: 'a' });
    expect(out[1]).toEqual({ type: 'delta', text: 'b' });
    expect(out[2]).toEqual({ type: 'done', code: 'ab' });
  });

  it('코드펜스를 벗기고 render 호출을 보정한다', async () => {
    const out = await events(['```jsx\nconst App = () => null;\n```', END]);
    const done = out.at(-1) as { type: string; code: string };
    expect(done.code).not.toContain('```');
    expect(done.code).toContain('render(');
  });

  it('빈 델타는 이벤트로 내보내지 않는다', async () => {
    const out = await events(['x', 'y', END], (d) => (d === 'x' ? '' : d === END ? '' : d));
    expect(out.filter((e) => e.type === 'delta')).toHaveLength(1);
  });

  it('델타 추출 중 예외가 나면 error 이벤트로 끝낸다', async () => {
    const out = await events(['x'], () => {
      throw new Error('Claude API error: 429');
    });
    expect(out).toEqual([
      { type: 'error', message: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.' },
    ]);
  });

  it('종료 신호 없이 업스트림이 끝나면 done이 아니라 중단 error를 보낸다', async () => {
    const out = await events(['a', 'b']);
    expect(out.some((e) => e.type === 'done')).toBe(false);
    expect(out.at(-1)).toEqual({ type: 'error', message: INTERRUPTED_MESSAGE });
  });

  it('종료 신호를 받은 뒤의 항목은 처리하지 않는다', async () => {
    const out = await events(['a', END, 'late']);
    expect(out).toEqual([
      { type: 'delta', text: 'a' },
      { type: 'done', code: 'a' },
    ]);
  });
});

describe('toNdjsonStream', () => {
  async function* source(items: StreamEvent[]): AsyncGenerator<StreamEvent> {
    yield* items;
  }

  async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
    const reader = stream.getReader();
    const dec = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += dec.decode(value);
    }
    return text;
  }

  it('이벤트를 한 줄짜리 JSON으로 인코딩해 순서대로 내보낸다', async () => {
    const stream = toNdjsonStream(
      source([{ type: 'delta', text: 'a' }, { type: 'done', code: 'a' }]),
      () => {},
    );
    expect(await readAll(stream)).toBe(
      '{"type":"delta","text":"a"}\n{"type":"done","code":"a"}\n',
    );
  });

  it('클라이언트가 취소하면 abort 콜백을 호출하고 업스트림 이벤트 생성을 멈춘다', async () => {
    let pulled = 0;
    let finalized = false;
    async function* endless(): AsyncGenerator<StreamEvent> {
      try {
        while (true) {
          pulled++;
          yield { type: 'delta', text: 'x' };
        }
      } finally {
        finalized = true;
      }
    }
    const onCancel = vi.fn();
    const reader = toNdjsonStream(endless(), onCancel).getReader();
    await reader.read();
    await reader.cancel();
    const pulledAtCancel = pulled;
    await new Promise((r) => setTimeout(r, 10));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(finalized).toBe(true);
    expect(pulled).toBe(pulledAtCancel);
  });
});

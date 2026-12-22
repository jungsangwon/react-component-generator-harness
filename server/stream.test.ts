import { describe, it, expect } from 'vitest';
import { readSseData, anthropicDelta, googleDelta, describeError, streamEvents } from './stream';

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

  it('error 이벤트는 예외를 던진다', () => {
    const data = JSON.stringify({ type: 'error', error: { type: 'overloaded_error' } });
    expect(() => anthropicDelta(data)).toThrow('503');
  });

  it('JSON이 아닌 페이로드는 빈 문자열로 무시한다', () => {
    expect(anthropicDelta('not json')).toBe('');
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

  it('candidates가 없으면 빈 문자열을 반환한다', () => {
    expect(googleDelta('{}')).toBe('');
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

  it('한국어 에러 메시지는 그대로 둔다', () => {
    expect(describeError(new Error('생성된 코드가 너무 길어 잘렸습니다.')).message).toBe(
      '생성된 코드가 너무 길어 잘렸습니다.',
    );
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

async function events(items: string[], delta: (d: string) => string) {
  const out = [];
  for await (const e of streamEvents(gen(items), delta)) out.push(e);
  return out;
}

describe('streamEvents', () => {
  it('델타를 delta 이벤트로 내보내고 끝에 보정된 코드를 done으로 보낸다', async () => {
    const out = await events(['a', 'b'], (d) => d);
    expect(out[0]).toEqual({ type: 'delta', text: 'a' });
    expect(out[1]).toEqual({ type: 'delta', text: 'b' });
    expect(out[2]).toEqual({ type: 'done', code: 'ab' });
  });

  it('코드펜스를 벗기고 render 호출을 보정한다', async () => {
    const out = await events(['```jsx\nconst App = () => null;\n```'], (d) => d);
    const done = out.at(-1) as { type: string; code: string };
    expect(done.code).not.toContain('```');
    expect(done.code).toContain('render(');
  });

  it('빈 델타는 이벤트로 내보내지 않는다', async () => {
    const out = await events(['x', 'y'], (d) => (d === 'x' ? '' : d));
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
});

import { describe, it, expect } from 'vitest';
import { readStreamEvents } from './streamEvents';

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
  const out = [];
  for await (const e of readStreamEvents(stream)) out.push(e);
  return out;
}

describe('readStreamEvents', () => {
  it('줄바꿈으로 구분된 JSON 이벤트를 순서대로 내보낸다', async () => {
    const out = await collect(
      toStream(['{"type":"delta","text":"a"}\n{"type":"done","code":"x"}\n']),
    );
    expect(out).toEqual([
      { type: 'delta', text: 'a' },
      { type: 'done', code: 'x' },
    ]);
  });

  it('청크 경계에서 잘린 줄을 이어 붙인다', async () => {
    const out = await collect(toStream(['{"type":"del', 'ta","text":"a"}\n']));
    expect(out).toEqual([{ type: 'delta', text: 'a' }]);
  });

  it('개행 없이 끝난 마지막 이벤트도 내보낸다', async () => {
    const out = await collect(toStream(['{"type":"done","code":"x"}']));
    expect(out).toEqual([{ type: 'done', code: 'x' }]);
  });

  it('알 수 없는 형태의 줄은 건너뛴다', async () => {
    const out = await collect(toStream(['garbage\n{"foo":1}\n{"type":"delta","text":"a"}\n']));
    expect(out).toEqual([{ type: 'delta', text: 'a' }]);
  });
});

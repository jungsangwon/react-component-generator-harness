import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useComponentGenerator } from './useComponentGenerator';
import { STORAGE_KEYS } from '../utils/storage';

function ndjson(events: object[]): Response {
  return new Response(events.map((e) => JSON.stringify(e) + '\n').join(''), {
    headers: { 'Content-Type': 'application/x-ndjson' },
  });
}

const stored = [
  { id: 'a', prompt: '첫 번째', code: 'const A = 1;', createdAt: '2026-01-02T03:04:05.000Z' },
  { id: 'b', prompt: '두 번째', code: 'const B = 2;', createdAt: '2026-01-02T03:05:05.000Z' },
];

describe('useComponentGenerator 영속성', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('저장된 컴포넌트 목록을 불러오고 createdAt을 Date로 복원한다', () => {
    localStorage.setItem(STORAGE_KEYS.components, JSON.stringify(stored));
    const { result } = renderHook(() => useComponentGenerator());
    expect(result.current.components).toHaveLength(2);
    expect(result.current.components[0].createdAt).toBeInstanceOf(Date);
  });

  it('컴포넌트를 삭제하면 저장소에서도 사라진다', () => {
    localStorage.setItem(STORAGE_KEYS.components, JSON.stringify(stored));
    const { result } = renderHook(() => useComponentGenerator());
    act(() => result.current.removeComponent('a'));
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.components)!);
    expect(saved.map((c: { id: string }) => c.id)).toEqual(['b']);
  });

  it('전체 삭제하면 저장소도 비어 있다', () => {
    localStorage.setItem(STORAGE_KEYS.components, JSON.stringify(stored));
    const { result } = renderHook(() => useComponentGenerator());
    act(() => result.current.clearAll());
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.components)!)).toEqual([]);
  });
});

describe('useComponentGenerator 생성 결과와 저장 공간', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('생성에 성공하면 true를 반환한다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ndjson([{ type: 'done', code: 'const A = 1;' }])));
    const { result } = renderHook(() => useComponentGenerator());
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.generate('p', 'key', 'google');
    });
    expect(ok).toBe(true);
  });

  it('생성에 실패하면 false를 반환하고 에러를 설정한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: '키가 잘못됐어요' }, { status: 401 })),
    );
    const { result } = renderHook(() => useComponentGenerator());
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.generate('p', 'key', 'google');
    });
    expect(ok).toBe(false);
    expect(result.current.error).toBe('키가 잘못됐어요');
  });

  it('저장 공간이 부족하면 오래된 컴포넌트를 덜어내고 안내 문구를 노출한다', async () => {
    const big = (id: string) => ({
      id,
      prompt: 'p',
      code: 'x'.repeat(100),
      createdAt: '2026-01-02T03:04:05.000Z',
    });
    localStorage.setItem(STORAGE_KEYS.components, JSON.stringify([big('old1'), big('old2')]));

    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (value.length > 500) throw new DOMException('quota', 'QuotaExceededError');
      original.call(this, key, value);
    });
    vi.stubGlobal('fetch', vi.fn(async () => ndjson([{ type: 'done', code: 'x'.repeat(100) }])));

    const { result } = renderHook(() => useComponentGenerator());
    await act(async () => {
      await result.current.generate('새 프롬프트', 'key', 'google');
    });

    expect(result.current.components).toHaveLength(2);
    expect(result.current.components.map((c) => c.id)).not.toContain('old2');
    expect(result.current.storageNotice).toMatch(/저장 공간/);
  });
});

describe('useComponentGenerator 스트리밍', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('/api/generate/stream으로 요청한다', async () => {
    const fetchMock = vi.fn(async () => ndjson([{ type: 'done', code: 'c' }]));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useComponentGenerator());
    await act(async () => {
      await result.current.generate('p', 'key', 'google');
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/generate/stream', expect.anything());
  });

  it('delta를 받는 동안 streamingCode에 코드가 누적된다', async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)));
    const { result } = renderHook(() => useComponentGenerator());

    let promise!: Promise<boolean>;
    act(() => {
      promise = result.current.generate('p', 'key', 'google');
    });
    expect(result.current.streamingCode).toBe('');

    await act(async () => {
      controller.enqueue(enc.encode('{"type":"delta","text":"const A"}\n'));
    });
    await waitFor(() => expect(result.current.streamingCode).toBe('const A'));

    await act(async () => {
      controller.enqueue(enc.encode('{"type":"delta","text":" = 1;"}\n'));
    });
    await waitFor(() => expect(result.current.streamingCode).toBe('const A = 1;'));

    await act(async () => {
      controller.enqueue(enc.encode('{"type":"done","code":"const A = 1;\\n\\nrender(<A />);"}\n'));
      controller.close();
      await promise;
    });
    expect(result.current.streamingCode).toBeNull();
    expect(result.current.components[0].code).toBe('const A = 1;\n\nrender(<A />);');
  });

  it('생성이 끝나면 isLoading이 false가 되고 streamingCode가 null이다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ndjson([{ type: 'delta', text: 'a' }, { type: 'done', code: 'a' }])));
    const { result } = renderHook(() => useComponentGenerator());
    await act(async () => {
      await result.current.generate('p', 'key', 'google');
    });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.streamingCode).toBeNull();
  });

  it('스트림 도중 error 이벤트를 받으면 false를 반환하고 컴포넌트를 추가하지 않는다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ndjson([{ type: 'delta', text: 'a' }, { type: 'error', message: '중간에 끊겼어요' }])),
    );
    const { result } = renderHook(() => useComponentGenerator());
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.generate('p', 'key', 'google');
    });
    expect(ok).toBe(false);
    expect(result.current.error).toBe('중간에 끊겼어요');
    expect(result.current.components).toHaveLength(0);
    expect(result.current.streamingCode).toBeNull();
  });

  it('done 이벤트 없이 스트림이 끝나면 실패로 처리한다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ndjson([{ type: 'delta', text: 'a' }])));
    const { result } = renderHook(() => useComponentGenerator());
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.generate('p', 'key', 'google');
    });
    expect(ok).toBe(false);
    expect(result.current.error).toMatch(/중단/);
    expect(result.current.components).toHaveLength(0);
  });

  it('생성 중에 다시 호출하면 요청을 보내지 않고 false를 반환한다', async () => {
    const body = new ReadableStream<Uint8Array>({ start() {} });
    const fetchMock = vi.fn(async () => new Response(body));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useComponentGenerator());

    act(() => {
      void result.current.generate('p1', 'key', 'google');
    });
    let second: boolean | undefined;
    await act(async () => {
      second = await result.current.generate('p2', 'key', 'google');
    });

    expect(second).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('생성에 성공한 뒤 같은 훅으로 다시 생성하면 두 번째 요청을 보낸다', async () => {
    const fetchMock = vi.fn(async () => ndjson([{ type: 'done', code: 'c' }]));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useComponentGenerator());

    let first: boolean | undefined;
    let second: boolean | undefined;
    await act(async () => {
      first = await result.current.generate('p1', 'key', 'google');
    });
    await act(async () => {
      second = await result.current.generate('p2', 'key', 'google');
    });

    expect([first, second]).toEqual([true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.components).toHaveLength(2);
  });

  it('생성에 실패한 뒤에도 같은 훅으로 다시 생성할 수 있다', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(ndjson([{ type: 'error', message: '중간에 끊겼어요' }]))
        .mockResolvedValueOnce(ndjson([{ type: 'done', code: 'c' }])),
    );
    const { result } = renderHook(() => useComponentGenerator());

    let first: boolean | undefined;
    let second: boolean | undefined;
    await act(async () => {
      first = await result.current.generate('p1', 'key', 'google');
    });
    await act(async () => {
      second = await result.current.generate('p2', 'key', 'google');
    });

    expect([first, second]).toEqual([false, true]);
    expect(result.current.error).toBeNull();
    expect(result.current.components).toHaveLength(1);
  });

  it('언마운트하면 진행 중인 요청을 중단한다', async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        signal = init.signal ?? undefined;
        return new Response(new ReadableStream<Uint8Array>({ start() {} }));
      }),
    );
    const { result, unmount } = renderHook(() => useComponentGenerator());
    act(() => {
      void result.current.generate('p', 'key', 'google');
    });
    await waitFor(() => expect(signal).toBeDefined());
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});

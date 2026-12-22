import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { STORAGE_KEYS } from './utils/storage';

const GENERATED = 'const Hello = () => null;\n\nrender(<Hello />);';

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/config') {
        return Response.json({ envKeys: { anthropic: false, google: false } });
      }
      return new Response(JSON.stringify({ type: 'done', code: GENERATED }) + '\n');
    }),
  );
}

describe('App 상태 유지 (localStorage)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    stubFetch();
  });

  it('저장된 Provider로 시작한다', () => {
    localStorage.setItem(STORAGE_KEYS.provider, JSON.stringify('anthropic'));
    render(<App />);
    expect(screen.getByLabelText('Provider')).toHaveValue('anthropic');
  });

  it('키 유지를 켜 둔 경우 저장된 API 키를 입력창에 복원한다', () => {
    localStorage.setItem(STORAGE_KEYS.rememberKey, 'true');
    localStorage.setItem(
      STORAGE_KEYS.apiKeys,
      JSON.stringify({ anthropic: '', google: 'AIza-saved' }),
    );
    render(<App />);
    expect(screen.getByLabelText('API Key')).toHaveValue('AIza-saved');
  });

  it('Provider를 바꿔도 provider별 API 키가 각각 유지된다', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByLabelText('API Key'), 'g-key');
    await user.selectOptions(screen.getByLabelText('Provider'), 'anthropic');
    expect(screen.getByLabelText('API Key')).toHaveValue('');

    await user.type(screen.getByLabelText('API Key'), 'a-key');
    await user.selectOptions(screen.getByLabelText('Provider'), 'google');
    expect(screen.getByLabelText('API Key')).toHaveValue('g-key');

    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEYS.apiKeys)!)).toEqual({
      anthropic: 'a-key',
      google: 'g-key',
    });
    expect(localStorage.getItem(STORAGE_KEYS.apiKeys)).toBeNull();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.provider)!)).toBe('google');
  });

  it('저장된 컴포넌트 목록을 새로고침 후에도 보여준다', () => {
    localStorage.setItem(
      STORAGE_KEYS.components,
      JSON.stringify([
        { id: '1', prompt: '저장된 프롬프트 카드', code: GENERATED, createdAt: '2026-01-02T03:04:05.000Z' },
      ]),
    );
    render(<App />);
    expect(screen.getAllByText('저장된 프롬프트 카드').length).toBeGreaterThan(0);
  });

  it('생성한 프롬프트를 히스토리에 저장하고 다시 불러올 수 있다', async () => {
    sessionStorage.setItem(
      STORAGE_KEYS.apiKeys,
      JSON.stringify({ anthropic: '', google: 'AIza-saved' }),
    );
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    await user.type(screen.getByRole('textbox'), '히스토리 테스트');
    await user.click(screen.getByRole('button', { name: '컴포넌트 생성' }));

    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.promptHistory)!)).toEqual(['히스토리 테스트']),
    );

    unmount();
    render(<App />);
    expect(screen.getByRole('button', { name: '히스토리 테스트' })).toBeInTheDocument();
  });

  it('기록 지우기를 누르면 히스토리가 비워진다', async () => {
    localStorage.setItem(STORAGE_KEYS.promptHistory, JSON.stringify(['지울 프롬프트']));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '기록 지우기' }));
    expect(screen.queryByRole('button', { name: '지울 프롬프트' })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.promptHistory)!)).toEqual([]);
  });

  it('키 유지 체크박스는 기본이 꺼져 있고 켜면 localStorage에 키를 저장한다', async () => {
    const user = userEvent.setup();
    render(<App />);
    const checkbox = screen.getByRole('checkbox', { name: /새로고침해도 키 유지/ });
    expect(checkbox).not.toBeChecked();

    await user.type(screen.getByLabelText('API Key'), 'g-key');
    expect(localStorage.getItem(STORAGE_KEYS.apiKeys)).toBeNull();

    await user.click(checkbox);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.apiKeys)!).google).toBe('g-key');
  });

  it('생성에 실패한 프롬프트는 히스토리에 기록하지 않는다', async () => {
    sessionStorage.setItem(
      STORAGE_KEYS.apiKeys,
      JSON.stringify({ anthropic: '', google: 'bad-key' }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/config'
          ? Response.json({ envKeys: { anthropic: false, google: false } })
          : Response.json({ error: '키가 잘못됐어요' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByRole('textbox'), '실패할 프롬프트');
    await user.click(screen.getByRole('button', { name: '컴포넌트 생성' }));

    await screen.findByText('키가 잘못됐어요');
    expect(screen.queryByRole('button', { name: '실패할 프롬프트' })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.promptHistory) ?? '[]')).toEqual([]);
  });
});

describe('App 스트리밍 UX', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    sessionStorage.setItem(
      STORAGE_KEYS.apiKeys,
      JSON.stringify({ anthropic: '', google: 'AIza-saved' }),
    );
  });

  function stubStreamingFetch() {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/config'
          ? Response.json({ envKeys: { anthropic: false, google: false } })
          : new Response(body),
      ),
    );
    return {
      send: (event: object) => controller.enqueue(enc.encode(JSON.stringify(event) + '\n')),
      close: () => controller.close(),
    };
  }

  it('생성 중에는 코드 탭이 선택되고 받은 코드가 실시간으로 보인다', async () => {
    const stream = stubStreamingFetch();
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByRole('textbox'), '버튼');
    await user.click(screen.getByRole('button', { name: '컴포넌트 생성' }));

    const streamingCard = await screen.findByLabelText('생성 중인 컴포넌트');
    expect(within(streamingCard).getByRole('tab', { name: '코드' })).toHaveAttribute('aria-selected', 'true');

    stream.send({ type: 'delta', text: 'const Live = () => null;' });
    expect(await within(streamingCard).findByText(/const Live/)).toBeInTheDocument();
    stream.send({ type: 'done', code: 'const Live = () => null;\n\nrender(<Live />);' });
    stream.close();
  });

  it('생성이 끝나면 새 카드가 미리보기 탭으로 열린다', async () => {
    const stream = stubStreamingFetch();
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByRole('textbox'), '버튼');
    await user.click(screen.getByRole('button', { name: '컴포넌트 생성' }));
    await screen.findByLabelText('생성 중인 컴포넌트');

    stream.send({ type: 'delta', text: 'const Live = () => null;' });
    stream.send({ type: 'done', code: 'const Live = () => null;\n\nrender(<Live />);' });
    stream.close();

    await waitFor(() =>
      expect(screen.queryByLabelText('생성 중인 컴포넌트')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('tab', { name: '미리보기' })).toHaveAttribute('aria-selected', 'true');
  });

  it('스트림 도중 error 이벤트를 받으면 생성 중 카드를 지우고 에러를 보여주며 히스토리에 남기지 않는다', async () => {
    const stream = stubStreamingFetch();
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByRole('textbox'), '중단될 프롬프트');
    await user.click(screen.getByRole('button', { name: '컴포넌트 생성' }));
    await screen.findByLabelText('생성 중인 컴포넌트');

    stream.send({ type: 'delta', text: 'const Half' });
    stream.send({ type: 'error', message: '중간에 끊겼어요' });
    stream.close();

    expect(await screen.findByText('중간에 끊겼어요')).toBeInTheDocument();
    expect(screen.queryByLabelText('생성 중인 컴포넌트')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '중단될 프롬프트' })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.promptHistory) ?? '[]')).toEqual([]);
  });
});

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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
      return Response.json({ code: GENERATED });
    }),
  );
}

describe('App 상태 유지 (localStorage)', () => {
  beforeEach(() => {
    localStorage.clear();
    stubFetch();
  });

  it('저장된 Provider로 시작한다', () => {
    localStorage.setItem(STORAGE_KEYS.provider, JSON.stringify('anthropic'));
    render(<App />);
    expect(screen.getByLabelText('Provider')).toHaveValue('anthropic');
  });

  it('저장된 API 키를 입력창에 복원한다', () => {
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

    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.apiKeys)!)).toEqual({
      anthropic: 'a-key',
      google: 'g-key',
    });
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
    localStorage.setItem(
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
});

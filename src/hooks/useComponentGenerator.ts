import { useState, useCallback, useRef, useEffect } from 'react';
import { usePersistentState } from './usePersistentState';
import { STORAGE_KEYS } from '../utils/storage';
import { parseComponents } from '../utils/parsers';
import { readStreamEvents } from '../utils/streamEvents';
import type { GeneratedComponent, Provider } from '../types';

/** 저장소 용량을 지키기 위해 보관하는 컴포넌트 최대 개수. */
export const MAX_STORED_COMPONENTS = 50;

interface UseComponentGeneratorReturn {
  components: GeneratedComponent[];
  isLoading: boolean;
  /** 생성 중에는 지금까지 받은 코드, 아니면 null. */
  streamingCode: string | null;
  error: string | null;
  /** 생성에 성공하면 true, 실패하면 false를 반환한다. */
  generate: (prompt: string, apiKey: string | undefined, provider: Provider) => Promise<boolean>;
  storageNotice: string | null;
  removeComponent: (id: string) => void;
  clearAll: () => void;
}

const shrinkComponents = (list: GeneratedComponent[]) =>
  list.length > 1 ? list.slice(0, -1) : undefined;

export function useComponentGenerator(): UseComponentGeneratorReturn {
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [components, setComponents] = usePersistentState<GeneratedComponent[]>(
    STORAGE_KEYS.components,
    [],
    parseComponents,
    {
      shrink: shrinkComponents,
      onSaveIssue: (issue) =>
        setStorageNotice(
          issue === 'trimmed'
            ? '저장 공간이 부족해 가장 오래된 컴포넌트를 목록에서 정리했어요.'
            : '저장 공간이 부족해 새로고침하면 방금 만든 컴포넌트가 사라질 수 있어요.',
        ),
    },
  );
  const [isLoading, setIsLoading] = useState(false);
  const [streamingCode, setStreamingCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 생성 중 중복 호출을 막고, 언마운트 시 진행 중인 요청을 중단하기 위한 컨트롤러.
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const generate = useCallback(async (prompt: string, apiKey: string | undefined, provider: Provider): Promise<boolean> => {
    if (abortRef.current) return false;
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setStreamingCode('');
    setError(null);
    setStorageNotice(null);

    try {
      const res = await fetch('/api/generate/stream', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, ...(apiKey && { apiKey }), provider }),
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to generate component');
      }

      let finalCode: string | null = null;
      for await (const event of readStreamEvents(res.body)) {
        if (event.type === 'delta') {
          setStreamingCode((prev) => (prev ?? '') + event.text);
        } else if (event.type === 'done') {
          finalCode = event.code;
        } else {
          throw new Error(event.message);
        }
      }

      if (finalCode === null) {
        throw new Error('응답이 중단되었어요. 다시 시도해주세요.');
      }

      const newComponent: GeneratedComponent = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        prompt,
        code: finalCode,
        createdAt: new Date(),
      };

      setComponents((prev) => [newComponent, ...prev].slice(0, MAX_STORED_COMPONENTS));
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      return false;
    } finally {
      abortRef.current = null;
      setIsLoading(false);
      setStreamingCode(null);
    }
  }, [setComponents]);

  const removeComponent = useCallback((id: string) => {
    setComponents((prev) => prev.filter((c) => c.id !== id));
  }, [setComponents]);

  const clearAll = useCallback(() => {
    setComponents([]);
  }, [setComponents]);

  return { components, isLoading, streamingCode, error, generate, storageNotice, removeComponent, clearAll };
}

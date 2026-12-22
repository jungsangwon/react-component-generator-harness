import { useState, useCallback } from 'react';
import { usePersistentState } from './usePersistentState';
import { STORAGE_KEYS } from '../utils/storage';
import { parseComponents } from '../utils/parsers';
import type { GeneratedComponent, Provider } from '../types';

/** 저장소 용량을 지키기 위해 보관하는 컴포넌트 최대 개수. */
export const MAX_STORED_COMPONENTS = 50;

interface UseComponentGeneratorReturn {
  components: GeneratedComponent[];
  isLoading: boolean;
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
  const [error, setError] = useState<string | null>(null);

  const generate = useCallback(async (prompt: string, apiKey: string | undefined, provider: Provider): Promise<boolean> => {
    setIsLoading(true);
    setError(null);
    setStorageNotice(null);

    try {
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, ...(apiKey && { apiKey }), provider }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate component');
      }

      const newComponent: GeneratedComponent = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        prompt,
        code: data.code,
        createdAt: new Date(),
      };

      setComponents((prev) => [newComponent, ...prev].slice(0, MAX_STORED_COMPONENTS));
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [setComponents]);

  const removeComponent = useCallback((id: string) => {
    setComponents((prev) => prev.filter((c) => c.id !== id));
  }, [setComponents]);

  const clearAll = useCallback(() => {
    setComponents([]);
  }, [setComponents]);

  return { components, isLoading, error, generate, storageNotice, removeComponent, clearAll };
}

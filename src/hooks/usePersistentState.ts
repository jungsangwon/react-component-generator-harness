import { useState, useEffect, useEffectEvent, type Dispatch, type SetStateAction } from 'react';
import { loadStored, saveStored, type StorageArea } from '../utils/storage';

export type SaveIssue = 'trimmed' | 'failed';

export interface PersistOptions<T> {
  /** 저장 영역. 기본값은 local. */
  area?: StorageArea;
  /** 용량 초과로 저장에 실패했을 때 값을 줄인다. 더 줄일 수 없으면 undefined를 반환한다. */
  shrink?: (value: T) => T | undefined;
  /** 값을 줄여서 저장했거나(trimmed), 저장하지 못했을 때(failed) 호출된다. */
  onSaveIssue?: (issue: SaveIssue) => void;
}

/** useState처럼 쓰되, 초기값을 웹 저장소에서 복원하고 변경될 때마다 저장한다. */
export function usePersistentState<T>(
  key: string,
  fallback: T,
  parse?: (raw: unknown) => T | undefined,
  options: PersistOptions<T> = {},
): [T, Dispatch<SetStateAction<T>>] {
  const area = options.area ?? 'local';
  const [value, setValue] = useState<T>(() => loadStored(key, fallback, parse, area));

  const handleSaveFailure = useEffectEvent((current: T) => {
    const smaller = options.shrink?.(current);
    if (smaller === undefined) {
      options.onSaveIssue?.('failed');
      return;
    }
    options.onSaveIssue?.('trimmed');
    setValue(smaller);
  });

  useEffect(() => {
    if (!saveStored(key, value, area)) handleSaveFailure(value);
  }, [key, value, area]);

  return [value, setValue];
}

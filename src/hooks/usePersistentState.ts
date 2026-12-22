import { useState, useEffect, type Dispatch, type SetStateAction } from 'react';
import { loadStored, saveStored } from '../utils/storage';

/** useState처럼 쓰되, 초기값을 localStorage에서 복원하고 변경될 때마다 저장한다. */
export function usePersistentState<T>(
  key: string,
  fallback: T,
  parse?: (raw: unknown) => T | undefined,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => loadStored(key, fallback, parse));

  useEffect(() => {
    saveStored(key, value);
  }, [key, value]);

  return [value, setValue];
}

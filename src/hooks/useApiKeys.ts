import { useState, useEffect } from 'react';
import { usePersistentState } from './usePersistentState';
import { STORAGE_KEYS, loadStored, saveStored, removeStored } from '../utils/storage';
import { parseApiKeys, parseBoolean, type ApiKeys } from '../utils/parsers';

const EMPTY_KEYS: ApiKeys = { anthropic: '', google: '' };

/**
 * API 키를 보관한다. 기본은 탭이 열려 있는 동안만(sessionStorage) 유지하고,
 * 사용자가 "키 유지"를 켠 경우에만 localStorage에도 저장한다.
 */
export function useApiKeys() {
  const [remember, setRemember] = usePersistentState<boolean>(
    STORAGE_KEYS.rememberKey,
    false,
    parseBoolean,
  );
  const [apiKeys, setApiKeys] = useState<ApiKeys>(() =>
    loadStored(STORAGE_KEYS.apiKeys, EMPTY_KEYS, parseApiKeys, remember ? 'local' : 'session'),
  );

  useEffect(() => {
    saveStored(STORAGE_KEYS.apiKeys, apiKeys, 'session');
    if (remember) {
      saveStored(STORAGE_KEYS.apiKeys, apiKeys, 'local');
    } else {
      removeStored(STORAGE_KEYS.apiKeys, 'local');
    }
  }, [apiKeys, remember]);

  return { apiKeys, setApiKeys, remember, setRemember };
}

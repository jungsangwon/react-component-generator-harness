export const STORAGE_KEYS = {
  apiKeys: 'rcg:apiKeys',
  provider: 'rcg:provider',
  promptHistory: 'rcg:promptHistory',
  components: 'rcg:components',
  rememberKey: 'rcg:rememberKey',
} as const;

/** local은 브라우저에 계속 남고, session은 탭을 닫으면 사라진다. */
export type StorageArea = 'local' | 'session';

function getArea(area: StorageArea): Storage {
  return area === 'session' ? sessionStorage : localStorage;
}

/**
 * 웹 저장소에서 JSON 값을 읽는다. 값이 없거나 깨졌거나 parse가 거부하면 fallback을 반환한다.
 * 저장소 접근 자체가 막힌 환경(시크릿 모드 등)에서도 던지지 않는다.
 */
export function loadStored<T>(
  key: string,
  fallback: T,
  parse: (raw: unknown) => T | undefined = (raw) => raw as T,
  area: StorageArea = 'local',
): T {
  try {
    const text = getArea(area).getItem(key);
    if (text === null) return fallback;
    const parsed = parse(JSON.parse(text));
    return parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

/** 웹 저장소에 JSON으로 저장한다. 용량 초과 등으로 실패하면 false를 반환한다. */
export function saveStored(key: string, value: unknown, area: StorageArea = 'local'): boolean {
  try {
    getArea(area).setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeStored(key: string, area: StorageArea = 'local'): void {
  try {
    getArea(area).removeItem(key);
  } catch {
    // 저장소 접근이 막힌 환경에서는 지울 것도 없다.
  }
}

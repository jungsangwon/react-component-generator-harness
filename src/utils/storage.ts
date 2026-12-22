export const STORAGE_KEYS = {
  apiKeys: 'rcg:apiKeys',
  provider: 'rcg:provider',
  promptHistory: 'rcg:promptHistory',
  components: 'rcg:components',
} as const;

/**
 * localStorage에서 JSON 값을 읽는다. 값이 없거나 깨졌거나 parse가 거부하면 fallback을 반환한다.
 * 저장소 접근 자체가 막힌 환경(시크릿 모드 등)에서도 던지지 않는다.
 */
export function loadStored<T>(
  key: string,
  fallback: T,
  parse: (raw: unknown) => T | undefined = (raw) => raw as T,
): T {
  try {
    const text = localStorage.getItem(key);
    if (text === null) return fallback;
    const parsed = parse(JSON.parse(text));
    return parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

/** localStorage에 JSON으로 저장한다. 용량 초과 등으로 실패하면 false를 반환한다. */
export function saveStored(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

import type { GeneratedComponent, Provider } from '../types';
import { MAX_HISTORY } from './promptHistory';

// localStorage 값은 신뢰할 수 없는 입력이다. 읽을 때마다 모양을 검증해서 앱 상태로 복원한다.

export type ApiKeys = Record<Provider, string>;

const PROVIDERS: readonly Provider[] = ['anthropic', 'google'];

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

export function parseProvider(raw: unknown): Provider | undefined {
  return PROVIDERS.find((p) => p === raw);
}

export function parseBoolean(raw: unknown): boolean | undefined {
  return typeof raw === 'boolean' ? raw : undefined;
}

export function parseApiKeys(raw: unknown): ApiKeys | undefined {
  if (!isRecord(raw)) return undefined;
  const pick = (provider: Provider) =>
    typeof raw[provider] === 'string' ? (raw[provider] as string) : '';
  return { anthropic: pick('anthropic'), google: pick('google') };
}

export function parsePromptHistory(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set(cleaned)].slice(0, MAX_HISTORY);
}

export function parseComponents(raw: unknown): GeneratedComponent[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const result: GeneratedComponent[] = [];
  for (const item of raw) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.prompt !== 'string' ||
      typeof item.code !== 'string' ||
      typeof item.createdAt !== 'string'
    ) {
      continue;
    }
    const createdAt = new Date(item.createdAt);
    if (Number.isNaN(createdAt.getTime())) continue;
    result.push({ id: item.id, prompt: item.prompt, code: item.code, createdAt });
  }
  return result;
}



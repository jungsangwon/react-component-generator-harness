import { useState, useEffect } from 'react';
import { usePersistentState } from './hooks/usePersistentState';
import { useApiKeys } from './hooks/useApiKeys';
import { STORAGE_KEYS } from './utils/storage';
import { parseProvider, parsePromptHistory } from './utils/parsers';
import { addToHistory } from './utils/promptHistory';
import { PromptInput } from './components/PromptInput';
import { ComponentCard } from './components/ComponentCard';
import { Window } from './components/Window';
import { useComponentGenerator } from './hooks/useComponentGenerator';
import type { Provider } from './types';
import './App.css';

const PROVIDER_CONFIG = {
  anthropic: { label: 'Anthropic', placeholder: 'sk-ant-...' },
  google: { label: 'Google', placeholder: 'AIza...' },
} as const;

function App() {
  const { apiKeys, setApiKeys, remember, setRemember } = useApiKeys();
  const [showKey, setShowKey] = useState(false);
  const [provider, setProvider] = usePersistentState<Provider>(
    STORAGE_KEYS.provider,
    'google',
    parseProvider,
  );
  const [promptHistory, setPromptHistory] = usePersistentState<string[]>(
    STORAGE_KEYS.promptHistory,
    [],
    parsePromptHistory,
  );
  const apiKey = apiKeys[provider];
  const [envKeys, setEnvKeys] = useState<Record<Provider, boolean>>({
    anthropic: false,
    google: false,
  });
  const { components, isLoading, error, generate, storageNotice, removeComponent, clearAll } =
    useComponentGenerator();

  useEffect(() => {
    fetch('/api/config')
      .then((res) => res.json())
      .then((data) => setEnvKeys(data.envKeys))
      .catch(() => {});
  }, []);

  const hasEnvKey = envKeys[provider];

  const handleGenerate = (prompt: string) => {
    if (!apiKey.trim() && !hasEnvKey) {
      alert(`${PROVIDER_CONFIG[provider].label} API 키를 입력하거나 .env에 설정해주세요.`);
      return;
    }
    // 생성에 성공한 프롬프트만 히스토리에 남긴다.
    void generate(prompt, apiKey || undefined, provider).then((ok) => {
      if (ok) setPromptHistory((prev) => addToHistory(prev, prompt));
    });
  };

  const handleProviderChange = (newProvider: Provider) => {
    setProvider(newProvider);
  };

  const activeProvider = PROVIDER_CONFIG[provider].label;

  return (
    <div className="app">
      <header className="menubar">
        <span className="menubar-brand">
          <span className="brand-mark" aria-hidden="true">
            RC
          </span>
          React 컴포넌트 생성기
        </span>
        <div className="menubar-status" aria-label="현재 작업 상태">
          <span>
            Provider <strong>{activeProvider}</strong>
          </span>
          <span>
            컴포넌트 <strong>{components.length}</strong>개
          </span>
        </div>
      </header>

      <div className="desktop">
        <div className="hero">
          <h1>프롬프트로 만드는 UI 워크벤치</h1>
          <p>
            만들고 싶은 화면을 글로 적으면, React 컴포넌트를 바로 미리보고 코드로 확인할 수 있어요.
          </p>
        </div>

        <main className="workspace">
          <Window title="새 컴포넌트" className="composer-panel" ariaLabel="컴포넌트 생성">
            <PromptInput
              onGenerate={handleGenerate}
              isLoading={isLoading}
              history={promptHistory}
              onClearHistory={() => setPromptHistory([])}
            />
          </Window>

          <Window title="실행 설정" className="settings-panel" ariaLabel="실행 설정">
            <div className="provider-select">
              <label htmlFor="provider">Provider</label>
              <select
                id="provider"
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value as Provider)}
              >
                {Object.entries(PROVIDER_CONFIG).map(([key, { label }]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="api-key-input">
              <label htmlFor="api-key">API Key</label>
              <div className="api-key-field">
                <input
                  id="api-key"
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => {
                    const value = e.target.value;
                    setApiKeys((prev) => ({ ...prev, [provider]: value }));
                  }}
                  placeholder={
                    hasEnvKey
                      ? '서버 키 사용 중 (직접 입력으로 덮어쓰기 가능)'
                      : PROVIDER_CONFIG[provider].placeholder
                  }
                />
                <button
                  className="btn-toggle-key"
                  onClick={() => setShowKey(!showKey)}
                  type="button"
                >
                  {showKey ? '숨기기' : '보기'}
                </button>
              </div>
              <p className={`key-status ${hasEnvKey ? 'key-status--ready' : ''}`}>
                {hasEnvKey
                  ? '.env 키가 연결되어 있습니다.'
                  : '직접 입력하거나 서버 환경변수를 설정하세요.'}
              </p>
              <label className="remember-key">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                새로고침해도 키 유지
              </label>
              <p className="remember-hint">
                {remember
                  ? '이 브라우저에 키가 평문으로 저장돼요. 공용 PC에서는 끄세요.'
                  : '끄면 탭을 닫을 때 키가 사라져요.'}
              </p>
            </div>
          </Window>
        </main>

        {error && (
          <div className="error-banner" role="alert">
            <span className="error-icon" aria-hidden="true">
              !
            </span>
            <p>{error}</p>
          </div>
        )}

        {storageNotice && (
          <div className="notice-banner" role="status">
            <p>{storageNotice}</p>
          </div>
        )}

        <section className="results-section" aria-label="생성 결과">
          {components.length > 0 && (
            <div className="results-header">
              <h2>생성된 컴포넌트</h2>
              <button className="btn-clear" onClick={clearAll}>
                전체 삭제
              </button>
            </div>
          )}

          {components.length === 0 && !isLoading && (
            <Window title="빈 폴더" className="empty-state">
              <div className="empty-inner">
                <div className="empty-folder" aria-hidden="true">
                  <span className="empty-folder-tab" />
                  <span className="empty-folder-body" />
                </div>
                <div className="empty-copy">
                  <h2>아직 생성된 컴포넌트가 없어요.</h2>
                  <p>
                    위에서 만들고 싶은 화면을 설명하고 &lsquo;컴포넌트 생성&rsquo;을 눌러보세요.
                  </p>
                </div>
              </div>
            </Window>
          )}

          {isLoading && (
            <Window title="생성 중" className="loading-card">
              <div className="loading-inner" role="status">
                <p>컴포넌트를 생성하고 있습니다...</p>
                <div className="progress" aria-hidden="true">
                  <span className="progress-bar" />
                </div>
              </div>
            </Window>
          )}

          <div className="results-grid">
            {components.map((component) => (
              <ComponentCard
                key={component.id}
                component={component}
                onRemove={removeComponent}
                onRegenerate={handleGenerate}
                isLoading={isLoading}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export default App;

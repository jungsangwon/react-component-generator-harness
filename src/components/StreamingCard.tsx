import { useEffect, useRef } from 'react';
import { Window } from './Window';

interface StreamingCardProps {
  prompt: string;
  /** 지금까지 받은 코드. */
  code: string;
}

/** 생성 중인 컴포넌트. 코드 탭에 응답을 실시간으로 보여주고, 미리보기는 완료 후에 열린다. */
export function StreamingCard({ prompt, code }: StreamingCardProps) {
  const blockRef = useRef<HTMLPreElement>(null);

  // 새 코드가 도착하면 맨 아래로 따라간다.
  useEffect(() => {
    const el = blockRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [code]);

  return (
    <Window
      className="component-card streaming-card"
      title={`생성 중 · ${prompt}`}
      ariaLabel="생성 중인 컴포넌트"
    >
      <div className="card-header">
        <div className="card-title-group">
          <span role="status">코드를 작성하고 있어요...</span>
          <p className="card-prompt">{prompt}</p>
        </div>
      </div>
      <div className="card-tabs" role="tablist">
        <button role="tab" aria-selected={false} className="tab" disabled>
          미리보기
        </button>
        <button role="tab" aria-selected={true} className="tab tab--active">
          코드
        </button>
      </div>
      <div className="card-content">
        <div className="code-panel">
          <div className="panel-header">
            <h3>코드</h3>
            <span className="stream-count">{code.length.toLocaleString('ko-KR')}자</span>
          </div>
          <pre className="code-block" ref={blockRef}>
            <code>
              {code}
              <span className="stream-caret" aria-hidden="true" />
            </code>
          </pre>
        </div>
      </div>
      <div className="progress progress--thin" aria-hidden="true">
        <span className="progress-bar" />
      </div>
    </Window>
  );
}

import type { ReactNode } from 'react';

interface WindowProps {
  title: ReactNode;
  children: ReactNode;
  className?: string;
  /** 지정하면 타이틀바 왼쪽에 닫기 상자가 생긴다. */
  onClose?: () => void;
  closeLabel?: string;
  ariaLabel?: string;
}

export function Window({
  title,
  children,
  className = '',
  onClose,
  closeLabel = '닫기',
  ariaLabel,
}: WindowProps) {
  return (
    <section className={`win ${className}`.trim()} aria-label={ariaLabel}>
      <div className="win-titlebar">
        {onClose ? (
          <button
            type="button"
            className="win-close"
            onClick={onClose}
            aria-label={closeLabel}
            title={closeLabel}
          />
        ) : (
          <span className="win-close win-close--idle" aria-hidden="true" />
        )}
        <span className="win-title">{title}</span>
      </div>
      <div className="win-body">{children}</div>
    </section>
  );
}

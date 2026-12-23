import { Component, type ReactNode } from 'react';
import { t } from './i18n.ts';

/** Without this, an unexpected error would leave the screen empty. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main>
        <section role="alert">
          <h3>{t.crashed}</h3>
          <p className="mono muted">{String(error)}</p>
          <button type="button" className="primary" onClick={() => location.reload()}>{t.reload}</button>
        </section>
      </main>
    );
  }
}

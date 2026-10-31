import { Component, type ReactNode } from 'react';

export default class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() {
    // Intentionally omit exception text, component props, URLs and account data.
    console.warn('APP_RENDER_ERROR');
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="min-h-screen flex items-center justify-center p-6">
      <section role="alert" className="max-w-md space-y-4 rounded-xl border bg-background p-6">
        <h1 className="text-2xl font-semibold">Не удалось открыть страницу</h1>
        <p>Перезагрузите страницу. Несохранённые изменения могут быть потеряны.</p>
        <button type="button" className="rounded-md bg-primary px-4 py-2 text-primary-foreground" onClick={() => window.location.reload()}>Перезагрузить страницу</button>
        <a className="block text-primary" href="/">На главную</a>
      </section>
    </main>;
  }
}

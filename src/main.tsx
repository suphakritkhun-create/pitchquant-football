import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

class Boundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="authwrap"><div className="card authcard">
        <h1 className="h-lg">เกิดข้อผิดพลาดที่ไม่คาดคิด</h1>
        <p className="muted">แอปพบข้อผิดพลาดที่ไม่คาดคิด ข้อมูลที่บันทึกไว้ไม่ได้รับผลกระทบ</p>
        <pre className="mono" style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{this.state.err.message}</pre>
        <button className="btn primary" onClick={() => location.reload()}>โหลดใหม่</button>
      </div></div>
    );
  }
}
createRoot(document.getElementById('root')!).render(<Boundary><App /></Boundary>);

// PWA: register the service worker (relative path => works under a GitHub Pages sub-path). Failure is harmless.
try {
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if ('serviceWorker' in navigator && secure && process.env.NODE_ENV === 'production') {
    window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { /* ignore */ }); });
  }
} catch { /* ignore */ }

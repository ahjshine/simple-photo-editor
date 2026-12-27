import './styles/fonts.css';
import './styles/tokens.css';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { createLogger } from './engine/logger';
import { initTheme } from './engine/theme';

initTheme();
const log = createLogger('app');

window.addEventListener('error', (event) => {
  log.error('Unhandled window error', {
    error: event.error ?? event.message,
    source: event.filename,
    line: event.lineno,
  });
});

window.addEventListener('unhandledrejection', (event) => {
  log.error('Unhandled promise rejection', { error: event.reason });
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

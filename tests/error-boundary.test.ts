import test from 'node:test';
import assert from 'node:assert/strict';
import { ErrorBoundary } from '../src/components/ErrorBoundary.tsx';
import { clearLogEntries, setLogLevel, setLogSink, type LogEntry } from '../src/engine/logger.ts';

test('ErrorBoundary captures render errors into state and logs structured entry', () => {
  const err = new Error('render boom');
  const nextState = ErrorBoundary.getDerivedStateFromError(err);
  assert.deepEqual(nextState, { error: err });

  const captured: LogEntry[] = [];
  clearLogEntries();
  setLogLevel('warn');
  setLogSink((entry) => captured.push(entry));
  try {
    const boundary = new ErrorBoundary({ children: null });
    boundary.componentDidCatch(err, { componentStack: '\n  at App' });
    assert.equal(captured.length, 1);
    assert.equal(captured[0].level, 'error');
    assert.equal(captured[0].scope, 'ErrorBoundary');
    assert.equal(captured[0].message, 'Unhandled React render error');
    assert.deepEqual(captured[0].context, {
      error: { name: 'Error', message: 'render boom' },
      componentStack: '\n  at App',
    });
  } finally {
    setLogSink(null);
    setLogLevel('warn');
    clearLogEntries();
  }
});

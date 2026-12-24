export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogEntry = {
  level: LogLevel;
  scope: string;
  message: string;
  context?: Record<string, unknown>;
  timestamp: string;
};

export type LogSink = (entry: LogEntry) => void;

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const MAX_BUFFER_SIZE = 200;
const buffer: LogEntry[] = [];
let minLevel: LogLevel = 'warn';
let customSink: LogSink | null = null;

function serializeError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    return { name: err.name, message: err.message };
  }
  return { value: String(err) };
}

function normalizeContext(context?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!context) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(context)) {
    out[k] = v instanceof Error ? serializeError(v) : v;
  }
  return out;
}

export function setLogLevel(level: LogLevel): void {
  minLevel = level;
}

export function getLogLevel(): LogLevel {
  return minLevel;
}

export function setLogSink(sink: LogSink | null): void {
  customSink = sink;
}

export function getLogEntries(): readonly LogEntry[] {
  return buffer.slice();
}

export function clearLogEntries(): void {
  buffer.length = 0;
}

function emit(
  level: LogLevel,
  scope: string,
  message: string,
  context?: Record<string, unknown>,
): void {
  if (LEVEL_RANK[level] < LEVEL_RANK[minLevel]) return;
  const entry: LogEntry = {
    level,
    scope,
    message,
    ...(context ? { context: normalizeContext(context) } : {}),
    timestamp: new Date().toISOString(),
  };
  if (buffer.length >= MAX_BUFFER_SIZE) {
    buffer.shift();
  }
  buffer.push(entry);

  if (customSink) {
    customSink(entry);
    return;
  }
  if (typeof console !== 'undefined') {
    const fn = console[level] ?? console.log;
    if (entry.context) {
      fn(`[${entry.scope}] ${entry.message}`, entry.context);
    } else {
      fn(`[${entry.scope}] ${entry.message}`);
    }
  }
}

export type ScopedLogger = {
  debug: (message: string, context?: Record<string, unknown>) => void;
  info: (message: string, context?: Record<string, unknown>) => void;
  warn: (message: string, context?: Record<string, unknown>) => void;
  error: (message: string, context?: Record<string, unknown>) => void;
};

export function createLogger(scope: string): ScopedLogger {
  return {
    debug: (message, context) => emit('debug', scope, message, context),
    info: (message, context) => emit('info', scope, message, context),
    warn: (message, context) => emit('warn', scope, message, context),
    error: (message, context) => emit('error', scope, message, context),
  };
}

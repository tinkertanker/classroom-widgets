/**
 * Debug logging utility that can be enabled/disabled via environment variables
 * 
 * Usage:
 * - Set VITE_DEBUG=true in .env.development to enable debug logs in development
 * - Debug calls are no-ops unless enabled, and always no-ops in production builds
 * - Use debug() instead of console.log() for debug messages
 * - Use debug.error() instead of console.error() for debug errors
 * 
 * Example:
 * import { debug } from '@shared/utils/debug';
 * debug('[Session] Connecting to server', { url, sessionCode });
 */

const isDebugEnabled = import.meta.env.DEV && import.meta.env.VITE_DEBUG === 'true';

type LogFn = (...args: unknown[]) => void;

const noop: LogFn = () => {};

interface DebugLogger extends LogFn {
  error: LogFn;
  warn: LogFn;
  info: LogFn;
}

const whenEnabled = (fn: LogFn): LogFn => (isDebugEnabled ? fn : noop);

export const debug: DebugLogger = Object.assign(
  whenEnabled((...args) => console.log(...args)),
  {
    error: whenEnabled((...args) => console.error(...args)),
    warn: whenEnabled((...args) => console.warn(...args)),
    info: whenEnabled((...args) => console.info(...args)),
  },
);

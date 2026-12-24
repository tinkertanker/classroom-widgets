// The host reconnect token issued by session:create responses, persisted
// together with the session code it belongs to. Storage can throw (blocked
// cookies, Safari private mode, quota), and then the token lives only in
// memory for this tab.

const HOST_TOKEN_STORAGE_KEY = 'classroom-widgets:hostToken';
// The session code the stored host token belongs to. Tabs share storage, so a
// token is only ever sent with the code it was issued for.
const HOST_TOKEN_CODE_STORAGE_KEY = 'classroom-widgets:hostTokenCode';

const readItem = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const readStoredHostToken = (): string | null => readItem(HOST_TOKEN_STORAGE_KEY);

const removePair = () => {
  localStorage.removeItem(HOST_TOKEN_STORAGE_KEY);
  localStorage.removeItem(HOST_TOKEN_CODE_STORAGE_KEY);
};

// A stored token this tab failed to replace or remove after rotating it. The
// server will retire it, so hostTokenForCode skips that exact value while
// still picking up a newer token another tab stores later.
let staleStoredToken: string | null = null;

export const writeStoredHostToken = (token: string | null, code?: string | null): void => {
  const previousCode = readItem(HOST_TOKEN_CODE_STORAGE_KEY);
  try {
    if (token) {
      localStorage.setItem(HOST_TOKEN_STORAGE_KEY, token);
      if (code) localStorage.setItem(HOST_TOKEN_CODE_STORAGE_KEY, code);
    } else {
      removePair();
    }
    staleStoredToken = null;
  } catch {
    // Clear only this session's now-stale pair or our own half-written one;
    // another tab's untouched pair for a different session stays.
    const storedToken = readItem(HOST_TOKEN_STORAGE_KEY);
    const ours = !token || previousCode === code || storedToken === token;
    if (!ours) return;
    try {
      removePair();
    } catch {
      staleStoredToken = readItem(HOST_TOKEN_STORAGE_KEY);
    }
  }
};

/**
 * The token to send when reclaiming `code`: this tab's own token, or a newer
 * one another tab stored for the same session since this one loaded. Never
 * another session's.
 */
export const hostTokenForCode = (code: string, ownToken: string | null): string | null => {
  const storedToken = readStoredHostToken();
  return storedToken && storedToken !== staleStoredToken && readItem(HOST_TOKEN_CODE_STORAGE_KEY) === code
    ? storedToken
    : ownToken;
};

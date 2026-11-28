const RAW_ENV_BASE =
  typeof import.meta !== 'undefined' &&
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL
    ? String((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL).trim()
    : '';

function normalizeBaseUrl(raw: string): string {
  return raw.replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  if (RAW_ENV_BASE) {
    return normalizeBaseUrl(RAW_ENV_BASE);
  }
  if (typeof window !== 'undefined') {
    const injected = (window as unknown as { __TREDAURA_API_BASE__?: string }).__TREDAURA_API_BASE__;
    if (typeof injected === 'string' && injected.trim()) {
      return normalizeBaseUrl(injected.trim());
    }
  }
  return '';
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function wsUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  if (base) {
    try {
      const parsed = new URL(base);
      const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${parsed.host}${normalizedPath}`;
    } catch {
      // fall through to window.location
    }
  }
  if (typeof window !== 'undefined' && window.location?.host) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${normalizedPath}`;
  }
  return normalizedPath;
}

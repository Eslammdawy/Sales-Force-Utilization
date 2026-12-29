const STORAGE_KEY = 'sfu_access_key_v1';

export function getApiUrl(): string | null {
  const url = import.meta.env.VITE_SFU_API_URL;
  return typeof url === 'string' && url.trim() ? url.trim() : null;
}

export function isLiveBackendConfigured(): boolean {
  return Boolean(getApiUrl());
}

export function getStoredAccessKey(): string | null {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setStoredAccessKey(key: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, key.trim());
  } catch {
    // ignore storage errors
  }
}

export function clearStoredAccessKey(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

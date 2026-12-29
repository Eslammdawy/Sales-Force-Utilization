const UI_PREFS_KEY = 'sfu_ui_prefs_v1';

export type ThemeMode = 'light' | 'dark';

export interface UiPreferences {
  selectedLines: string[];
  vacanciesOnly: boolean;
  gaugesCollapsed: boolean;
  theme: ThemeMode;
}

const DEFAULT_PREFS: UiPreferences = {
  selectedLines: [],
  vacanciesOnly: false,
  gaugesCollapsed: false,
  theme: 'light',
};

export function applyThemeClass(theme: ThemeMode): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  if (theme === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

export function loadUiPreferences(): UiPreferences {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_PREFS, selectedLines: [] };
    }
    const raw = window.localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS, selectedLines: [] };

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_PREFS, selectedLines: [] };
    }

    const record = parsed as Record<string, unknown>;
    const selectedLines = Array.isArray(record['selectedLines'])
      ? record['selectedLines'].filter((item): item is string => typeof item === 'string')
      : [];
    const vacanciesOnly =
      typeof record['vacanciesOnly'] === 'boolean' ? record['vacanciesOnly'] : false;
    const gaugesCollapsed =
      typeof record['gaugesCollapsed'] === 'boolean' ? record['gaugesCollapsed'] : false;
    const theme: ThemeMode = record['theme'] === 'dark' ? 'dark' : 'light';

    return { selectedLines, vacanciesOnly, gaugesCollapsed, theme };
  } catch {
    return { ...DEFAULT_PREFS, selectedLines: [] };
  }
}

export function saveUiPreferences(prefs: UiPreferences): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      UI_PREFS_KEY,
      JSON.stringify({
        selectedLines: prefs.selectedLines,
        vacanciesOnly: prefs.vacanciesOnly,
        gaugesCollapsed: prefs.gaugesCollapsed,
        theme: prefs.theme === 'dark' ? 'dark' : 'light',
      }),
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export { UI_PREFS_KEY };

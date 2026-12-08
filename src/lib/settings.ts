import { StudioAccent, StudioSettings } from '../types/pdf';

const SETTINGS_KEY = 'folio_studio_settings_v1';
const OPENROUTER_SESSION_KEY = 'folio_openrouter_session_token_v1';
const OPENROUTER_MODEL_KEY = 'folio_openrouter_model_v1';
const OPENROUTER_GLYPH_MODEL_KEY = 'folio_openrouter_glyph_model_v1';
const RECENT_COLORS_KEY = 'folio_recent_colors_v1';

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  theme: 'light',
  accent: 'blue',
  canvasGrid: false,
  pageShadows: true,
  showPageCaptions: true,
  showTextOutlines: true,
  showHistoryPanel: true,
  density: 'comfortable',
  defaultZoom: 1.15,
  zoomStep: 0.15,
  maxHistorySteps: 50,
  autoSaveMs: 600,
  reviewerName: 'Reviewer',
};

export const ACCENT_PALETTES: Record<
  StudioAccent,
  { label: string; main: string; hover: string; tintLight: string; tintDark: string }
> = {
  blue: {
    label: 'Studio Blue',
    main: '#1D4ED8',
    hover: '#1E40AF',
    tintLight: '#EFF6FF',
    tintDark: 'rgba(37, 99, 235, 0.22)',
  },
  emerald: {
    label: 'Emerald',
    main: '#047857',
    hover: '#065F46',
    tintLight: '#ECFDF5',
    tintDark: 'rgba(16, 185, 129, 0.2)',
  },
  indigo: {
    label: 'Indigo',
    main: '#4338CA',
    hover: '#3730A3',
    tintLight: '#EEF2FF',
    tintDark: 'rgba(99, 102, 241, 0.22)',
  },
  slate: {
    label: 'Graphite',
    main: '#334155',
    hover: '#1E293B',
    tintLight: '#F1F5F9',
    tintDark: 'rgba(148, 163, 184, 0.22)',
  },
  crimson: {
    label: 'Crimson',
    main: '#BE123C',
    hover: '#9F1239',
    tintLight: '#FFF1F2',
    tintDark: 'rgba(244, 63, 94, 0.22)',
  },
  amber: {
    label: 'Amber',
    main: '#B45309',
    hover: '#92400E',
    tintLight: '#FFFBEB',
    tintDark: 'rgba(245, 158, 11, 0.22)',
  },
};

export function loadStudioSettings(): StudioSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_STUDIO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<StudioSettings>;
    return {
      ...DEFAULT_STUDIO_SETTINGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_STUDIO_SETTINGS };
  }
}

export function saveStudioSettings(settings: StudioSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyStudioAppearance(settings: StudioSettings): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', settings.theme);
  root.setAttribute('data-density', settings.density);
  if (settings.theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  const palette = ACCENT_PALETTES[settings.accent] || ACCENT_PALETTES.blue;
  root.style.setProperty('--color-accent', palette.main);
  root.style.setProperty('--color-accent-hover', palette.hover);
  root.style.setProperty(
    '--color-accent-tint',
    settings.theme === 'dark' ? palette.tintDark : palette.tintLight
  );
}

export function loadSavedOpenRouterToken(): string | null {
  try {
    const t = localStorage.getItem(OPENROUTER_SESSION_KEY);
    return t && t.trim().length > 8 ? t.trim() : null;
  } catch {
    return null;
  }
}

export function saveOpenRouterToken(token: string | null): void {
  try {
    if (token && token.trim()) {
      localStorage.setItem(OPENROUTER_SESSION_KEY, token.trim());
    } else {
      localStorage.removeItem(OPENROUTER_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedOpenRouterModel(fallback = 'deepseek/deepseek-v4.1-flash'): string {
  try {
    const m = localStorage.getItem(OPENROUTER_MODEL_KEY);
    return m && m.includes('/') ? m.trim() : fallback;
  } catch {
    return fallback;
  }
}

export function saveOpenRouterModel(model: string): void {
  try {
    if (model && model.includes('/')) {
      localStorage.setItem(OPENROUTER_MODEL_KEY, model.trim());
    }
  } catch {
    // Ignore
  }
}

export function loadSavedGlyphModel(fallback = 'anthropic/claude-sonnet-5.5'): string {
  try {
    const m = localStorage.getItem(OPENROUTER_GLYPH_MODEL_KEY);
    return m && m.includes('/') ? m.trim() : fallback;
  } catch {
    return fallback;
  }
}

export function saveGlyphModel(model: string): void {
  try {
    if (model && model.includes('/')) {
      localStorage.setItem(OPENROUTER_GLYPH_MODEL_KEY, model.trim());
    }
  } catch {
    // Ignore
  }
}

export function loadRecentColors(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COLORS_KEY);
    if (!raw) return ['#1D4ED8', '#DC2626', '#16A34A', '#D97706', '#7C3AED', '#0F172A'];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((c): c is string => typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c)).slice(0, 12);
    }
    return ['#1D4ED8', '#DC2626', '#16A34A', '#D97706', '#7C3AED', '#0F172A'];
  } catch {
    return ['#1D4ED8', '#DC2626', '#16A34A', '#D97706', '#7C3AED', '#0F172A'];
  }
}

export function pushRecentColor(hex: string): string[] {
  const normalized = hex.toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(normalized)) return loadRecentColors();
  const next = [normalized, ...loadRecentColors().filter((c) => c.toUpperCase() !== normalized)].slice(0, 10);
  try {
    localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export interface ColorScheme {
  id: string;
  name: string;
  description: string;
  colors: {
    background: string;
    backgroundSecondary: string;
    backgroundTertiary: string;
    text: string;
    textSecondary: string;
    primary: string;
    primaryHover: string;
    accent: string;
    accentHover: string;
    border: string;
    success: string;
    warning: string;
    danger: string;
  };
}

// Three schemes on one token system (src/tokens.css, src/index.css). The values here
// mirror those tokens for code that needs a plain colour; the CSS is the source of truth.
// Unknown stored ids (older schemes) fall back to the first entry.
export const COLOR_SCHEMES: ColorScheme[] = [
  {
    id: 'default',
    name: 'Graphite (dark)',
    description: 'Graphite studio console; colour only where it means something',
    colors: {
      background: '#16181b',
      backgroundSecondary: '#1d2024',
      backgroundTertiary: '#25282d',
      text: '#eff1f3',
      textSecondary: '#a5a9ae',
      primary: '#eff1f3',
      primaryHover: '#c9ccd0',
      accent: '#bfdde6',
      accentHover: '#bfdde6',
      border: '#363a3f',
      success: '#4fd08a',
      warning: '#f2b84b',
      danger: '#f2706a',
    },
  },
  {
    id: 'slate',
    name: 'Slate (house)',
    description: 'Blue-grey mid tone between graphite and paper, easy on the eyes for long shifts',
    colors: {
      background: '#20272e',
      backgroundSecondary: '#333d46',
      backgroundTertiary: '#3e4952',
      text: '#f2f5f8',
      textSecondary: '#b2bcc4',
      primary: '#f2f5f8',
      primaryHover: '#d3dae0',
      accent: '#a9d9f1',
      accentHover: '#a9d9f1',
      border: '#47515a',
      success: '#72dc8c',
      warning: '#fdc357',
      danger: '#ff8179',
    },
  },
  {
    id: 'light',
    name: 'Paper (light)',
    description: 'Light scheme for bright studios, same meanings',
    colors: {
      background: '#f3f4f5',
      backgroundSecondary: '#fcfcfd',
      backgroundTertiary: '#eceef0',
      text: '#1b1d20',
      textSecondary: '#5c6066',
      primary: '#1e2124',
      primaryHover: '#383b40',
      accent: '#2f6280',
      accentHover: '#2f6280',
      border: '#d9dbde',
      success: '#1f7a43',
      warning: '#9a6400',
      danger: '#c23a2e',
    },
  },
];

const STORAGE_KEY = 'color-scheme';
const LIGHT_SCHEMES = new Set(['light']);

export class ColorSchemeService {
  private currentScheme: ColorScheme;
  private listeners = new Set<() => void>();

  constructor() {
    this.currentScheme = this.loadScheme();
    this.applyScheme(this.currentScheme);
  }

  private loadScheme(): ColorScheme {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const scheme = COLOR_SCHEMES.find(s => s.id === stored);
        if (scheme) return scheme;
      }
    } catch (error) {
      console.error('Failed to load color scheme:', error);
    }
    return COLOR_SCHEMES[0]; // Default
  }

  public setScheme(schemeId: string): void {
    const scheme = COLOR_SCHEMES.find(s => s.id === schemeId);
    if (!scheme) return;

    this.currentScheme = scheme;
    localStorage.setItem(STORAGE_KEY, schemeId);
    this.applyScheme(scheme);
    for (const listener of this.listeners) listener();
  }

  /** Called after setScheme; returns the unsubscribe. */
  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Shows a scheme without saving it (the browser dashboard follows the studio app's scheme). */
  public showScheme(schemeId: string): void {
    const scheme = COLOR_SCHEMES.find(s => s.id === schemeId);
    if (scheme) this.applyScheme(scheme);
  }

  public getCurrentScheme(): ColorScheme {
    return this.currentScheme;
  }

  public getAllSchemes(): ColorScheme[] {
    return COLOR_SCHEMES;
  }

  private applyScheme(scheme: ColorScheme): void {
    const root = document.documentElement;
    // Colours come from the tokens in CSS; the attribute picks the set.
    root.setAttribute('data-color-scheme', scheme.id);
    root.setAttribute('data-theme', LIGHT_SCHEMES.has(scheme.id) ? 'light' : 'dark');
    // Dark schemes use the dark variant for dialogs, popovers and buttons
    root.classList.toggle('dark', !LIGHT_SCHEMES.has(scheme.id));
  }
}

export const colorSchemeService = new ColorSchemeService();

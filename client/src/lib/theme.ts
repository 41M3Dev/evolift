// La préférence de thème est propre à chaque appareil (non synchronisée) : un téléphone utilisé à la salle et un ordinateur peuvent différer.
export type ThemeChoice = 'dark' | 'light' | 'system';

const KEY = 'korvyxa.theme';
const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: light)') : null;

export function getThemeChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
  } catch {
    // Le stockage peut être indisponible (navigation privée) : on retombe sur la valeur par défaut.
  }
  return 'dark';
}

function apply(choice: ThemeChoice): void {
  const theme = choice === 'system' ? (media?.matches ? 'light' : 'dark') : choice;
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'light' ? '#f5f5f2' : '#0b0c0d');
}

export function setThemeChoice(choice: ThemeChoice): void {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Ignoré : le thème s'applique quand même pour cette session.
  }
  apply(choice);
}

export function applyStoredTheme(): void {
  apply(getThemeChoice());
  media?.addEventListener('change', () => {
    if (getThemeChoice() === 'system') apply('system');
  });
}

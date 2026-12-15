import type { WorkshopTheme } from './palette';

// A new default export in themes/ is enough. Stable IDs are stored per workspace.
const modules = import.meta.glob<WorkshopTheme>('./themes/*.ts', { eager: true, import: 'default' });
const order = ['light', 'paper', 'dark'];
const rank = (id: string) => order.includes(id) ? order.indexOf(id) : order.length;
export const themes = Object.values(modules).sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name, 'zh'));
if (new Set(themes.map(item => item.id)).size !== themes.length) throw new Error('主题 ID 不能重复');

export function resolveTheme(id: string | null): WorkshopTheme {
  return themes.find(t => t.id === id) ?? themes[0]!;
}

function cssName(key: string): string {
  return key.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
}

export function applyPalette(theme: WorkshopTheme): void {
  const doc = document.documentElement;
  doc.dataset.theme = theme.id;
  doc.dataset.scheme = theme.scheme;
  doc.style.colorScheme = theme.scheme;
  for (const [name, value] of Object.entries(theme.colors)) doc.style.setProperty('--' + cssName(name), value);
  for (const [group, properties] of Object.entries(theme.components)) {
    for (const [key, value] of Object.entries(properties)) {
      doc.style.setProperty('--' + group + '-' + cssName(key), value);
    }
  }
}

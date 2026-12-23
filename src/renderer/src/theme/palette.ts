type Colors = {
  bg: string; surface: string; layer: string; ink: string; soft: string; muted: string;
  accent: string; violet: string; success: string; warning: string; danger: string; contrast: string;
  editor: string; paperInk: string; sky: string; lake: string; ridge: string; deep: string; sun: string;
};

// Component defaults are derived from the palette. Overrides belong in the individual theme files.
function components(c: Colors) {
  return {
    navigation: { background: c.surface, text: c.soft, active: c.accent, selected: c.layer },
    cover: {
      blue: '#47699b', navy: '#1e3457', plum: '#966281', grape: '#503a65',
      teal: '#47838b', sea: '#18425d', copper: '#ab7159', red: '#723f47', title: '#fff4d6'
    },
    shelf: { background: c.bg, card: c.surface, title: c.ink },
    button: { primary: c.accent, text: c.contrast, secondary: c.surface },
    field: { background: c.surface, border: c.muted, focus: c.accent, placeholder: c.muted },
    dialog: { background: c.surface, text: c.ink },
    table: { header: c.layer, row: c.surface, hover: c.layer },
    directory: { background: c.surface, selected: c.layer, text: c.soft, active: c.accent },
    editor: { background: c.editor, toolbar: c.surface, text: c.paperInk, selection: c.accent, hit: c.warning, annotation: c.violet, activeText:c.contrast },
    context: { background: c.surface, card: c.layer },
    status: { background: c.surface, text: c.soft, saved: c.success, pending: c.warning, failed: c.danger },
    profile: { background: c.bg, card: c.surface, accent: c.accent },
    characters: { background: c.bg, card: c.surface, accent: c.accent },
    foreshadowing: { background: c.bg, card: c.surface, accent: c.accent },
    cultivation: { background: c.bg, card: c.surface, accent: c.accent },
    search: { background: c.bg, card: c.surface, accent: c.accent },
    outline: { background: c.bg, idea: c.muted, planned: c.accent, writing: c.warning, done: c.success, discarded: c.danger },
    timeline: { background: c.bg, main: c.accent, branch: c.violet, return: c.success, node: c.surface }
  };
}

type ComponentColors = ReturnType<typeof components>;
type ThemeOptions = {
  id: string;
  name: string;
  scheme: 'light' | 'dark';
  colors: Colors;
  components?: { [K in keyof ComponentColors]?: Partial<ComponentColors[K]> };
};

export function defineTheme(options: ThemeOptions) {
  const defaults = components(options.colors);
  for (const name of Object.keys(defaults) as (keyof ComponentColors)[]) {
    Object.assign(defaults[name], options.components?.[name]);
  }
  return { ...options, components: defaults };
}

export type WorkshopTheme = ReturnType<typeof defineTheme>;

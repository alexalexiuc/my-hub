/**
 * Single source of truth for the user-selectable color theme system.
 * Lives in constants (not services) so it can be safely imported by
 * Next.js client components without pulling in any Node.js-only code.
 *
 * Inventory:
 * - `THEME_HUES` — the 12 accent hues offered by the generated palette.
 * - `THEME_MOODS` — the 3 chroma/lightness "moods" applied to each hue.
 * - `THEME_SIGNATURES` — the 5 hand-preserved, non-generated presets (2 neutral shells + 3
 *   feature-original palettes), each carrying its own `group` for `THEME_OPTIONS`.
 * - `ThemeHue` / `ThemeMood` / `ThemeSignatureKey` / `ThemeKey` — string-union types.
 * - `THEME_KEYS` — every valid `ThemeKey` (5 signatures + 36 `hue-mood` combos), built
 *   programmatically from `THEME_HUES` / `THEME_MOODS` / `THEME_SIGNATURES` so it can never drift.
 * - `isThemeKey` — type guard for a `ThemeKey`, backed by a `Set` for O(1) lookup.
 * - `THEME_SCOPES` / `ThemeScope` / `THEME_SCOPE_KEYS` — the areas of the app a theme can be
 *   applied to (global shell + the four themed features).
 * - `DEFAULT_THEME_BY_SCOPE` — the theme each scope falls back to before the user picks anything.
 * - `themeClassName` — maps a `ThemeKey` to its CSS class name (always ending in `-theme`).
 * - `themeLabel` — human-readable name for a `ThemeKey`, e.g. 'Emerald Soft'.
 * - `THEME_OPTIONS` — every theme as a flat `{ value, label, group }` list, in picker order.
 * - `groupThemeOptions` — buckets `THEME_OPTIONS` into `{ name, options }` groups for rendering.
 */

/** The 12 accent hues offered by the generated palette, in picker display order. */
export const THEME_HUES = [
  { key: 'emerald', label: 'Emerald' },
  { key: 'lime', label: 'Lime' },
  { key: 'amber', label: 'Amber' },
  { key: 'orange', label: 'Orange' },
  { key: 'rose', label: 'Rose' },
  { key: 'fuchsia', label: 'Fuchsia' },
  { key: 'violet', label: 'Violet' },
  { key: 'indigo', label: 'Indigo' },
  { key: 'ocean', label: 'Ocean' },
  { key: 'sky', label: 'Sky' },
  { key: 'teal', label: 'Teal' },
  { key: 'slate', label: 'Slate' },
] as const;

/** The 3 chroma/lightness "moods" applied to each hue. Mood is chroma-only; the surface lightness ladder never changes. */
export const THEME_MOODS = [
  { key: 'soft', label: 'Soft', description: 'Pastel accent, near-neutral surfaces' },
  { key: 'classic', label: 'Classic', description: 'Balanced accent, gently tinted surfaces' },
  { key: 'deep', label: 'Deep', description: 'Saturated accent, richly tinted surfaces' },
] as const;

/**
 * The 5 hand-preserved, non-generated presets. Graphite and Light are the two neutral app-shell
 * defaults (dark and light) and share the 'Neutral' group so a picker can list them on their own
 * row; the other three are the app's original per-feature palettes, byte-for-byte.
 */
export const THEME_SIGNATURES = [
  { key: 'graphite-signature', label: 'Graphite', group: 'Neutral' },
  { key: 'light-signature', label: 'Light', group: 'Neutral' },
  { key: 'travel-signature', label: 'Travel Emerald', group: 'Original' },
  { key: 'finances-signature', label: 'Finances Violet', group: 'Original' },
  { key: 'calories-signature', label: 'Calories Orange', group: 'Original' },
] as const;

export type ThemeHue = (typeof THEME_HUES)[number]['key'];
export type ThemeMood = (typeof THEME_MOODS)[number]['key'];
export type ThemeSignatureKey = (typeof THEME_SIGNATURES)[number]['key'];

/** Every valid theme key: the 4 hand-preserved signatures, or a generated `<hue>-<mood>` combo. */
export type ThemeKey = ThemeSignatureKey | `${ThemeHue}-${ThemeMood}`;

/**
 * Every valid `ThemeKey` (4 signatures + 36 `hue-mood` combos), built programmatically from
 * `THEME_HUES` / `THEME_MOODS` / `THEME_SIGNATURES` so it can never drift from those arrays.
 */
export const THEME_KEYS: readonly ThemeKey[] = [
  ...THEME_SIGNATURES.map(signature => signature.key),
  ...THEME_HUES.flatMap(hue => THEME_MOODS.map(mood => `${hue.key}-${mood.key}` as ThemeKey)),
];

const THEME_KEY_SET = new Set<string>(THEME_KEYS);

/** Type guard for a valid `ThemeKey`. */
export function isThemeKey(value: string): value is ThemeKey {
  return THEME_KEY_SET.has(value);
}

/** The areas of the app a theme preference can be scoped to. */
export const THEME_SCOPES = [
  { key: 'global', label: 'Everything' },
  { key: 'travel', label: 'Travel' },
  { key: 'finances', label: 'Finances' },
  { key: 'calories', label: 'Calories' },
  { key: 'vacation', label: 'Vacation' },
  { key: 'lists', label: 'Lists' },
] as const;

export type ThemeScope = (typeof THEME_SCOPES)[number]['key'];
export const THEME_SCOPE_KEYS: readonly ThemeScope[] = THEME_SCOPES.map(scope => scope.key);

/**
 * The theme each scope resolves to before the user has set any preference.
 *
 * Calories deliberately does NOT default to its signature palette. That palette's surfaces sit
 * 19-33 degrees off its own accent hue, in the olive band, which is what made it read as muddy;
 * `orange-deep` is the same colour family with that drift corrected. `calories-signature` remains
 * selectable for anyone who wants the original back.
 *
 * Vacation predates themes without a palette of its own; `sky-deep` matches the sky tint of its
 * dashboard card and gives the page a coloured background instead of the neutral shell.
 *
 * Lists (shopping and chores) use `lime-deep`: fresh-produce green, distinct from Travel's emerald.
 */
export const DEFAULT_THEME_BY_SCOPE: Record<ThemeScope, ThemeKey> = {
  global: 'graphite-signature',
  travel: 'travel-signature',
  finances: 'finances-signature',
  calories: 'orange-deep',
  vacation: 'sky-deep',
  lists: 'lime-deep',
};

/**
 * Maps a `ThemeKey` to its CSS class name. The class always ends in the literal suffix `-theme`
 * because `packages/hub/src/hooks/usePortalTheme.ts` matches `/\b\S+-theme\b/` to re-apply themes
 * onto portaled modals.
 */
export function themeClassName(key: ThemeKey): string {
  return `${key.replace(/-signature$/, '')}-theme`;
}

/** Human-readable name for a theme key, e.g. `violet-soft` -> "Violet Soft". */
export function themeLabel(key: ThemeKey): string {
  const signature = THEME_SIGNATURES.find(s => s.key === key);
  if (signature) return signature.label;

  const [hue, mood] = key.split('-');
  const hueLabel = THEME_HUES.find(h => h.key === hue)?.label ?? hue;
  const moodLabel = THEME_MOODS.find(m => m.key === mood)?.label ?? mood;
  return `${hueLabel} ${moodLabel}`;
}

export type ThemeOption = { value: ThemeKey; label: string; group: string };

/**
 * Every theme as a flat option list for a single dropdown — signatures first, then each hue's
 * three depths together so related shades sit next to each other.
 */
export const THEME_OPTIONS: readonly ThemeOption[] = [
  ...THEME_SIGNATURES.map(s => ({ value: s.key as ThemeKey, label: s.label, group: s.group })),
  ...THEME_HUES.flatMap(hue =>
    THEME_MOODS.map(mood => {
      const value = `${hue.key}-${mood.key}` as ThemeKey;
      return { value, label: themeLabel(value), group: hue.label };
    }),
  ),
];

export type ThemeOptionGroup = { name: string; options: readonly ThemeOption[] };

/**
 * `THEME_OPTIONS` bucketed into consecutive `{ name, options }` groups, preserving order — used
 * to render `<optgroup>`s in the dropdown and section headers in the theme gallery grid.
 */
export function groupThemeOptions(): readonly ThemeOptionGroup[] {
  const groups: ThemeOptionGroup[] = [];
  for (const option of THEME_OPTIONS) {
    const last = groups[groups.length - 1];
    if (last && last.name === option.group) last.options = [...last.options, option];
    else groups.push({ name: option.group, options: [option] });
  }
  return groups;
}

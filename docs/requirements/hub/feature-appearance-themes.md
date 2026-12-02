# Appearance themes

| Status | implemented                                                                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/constants/themes.ts`, `packages/hub/scripts/gen-palettes.mts`, `packages/hub/src/styles`, `hub-theming` skill |

## Why

The Hub is built by two people, and colours turned out to be a matter of opinion. Rather than settle on one
palette, each user picks their own, for the whole app and per feature. Hand-tuning every palette doesn't
scale and drifts on contrast, so palettes are generated from a few parameters with legibility checked by
machine. While doing that, the original Calories palette turned out to be muddy by construction (see
Decisions).

## What it is

The user picks one theme for the whole Hub and can override it per feature (Travel, Finances, Calories,
Vacation), on the Profile page or in the `/appearance` gallery. There are 41 themes: 12 hues × 3 moods
(soft, classic, deep), plus 5 hand-made "signature" palettes (Graphite, Light, and the three original feature
palettes).

## Goals and non-goals

- **Goal:** every theme is legible. Text, and success/warning/danger colours, pass WCAG contrast in all of
  them.
- **Goal:** nothing changes for someone who never opens the picker.
- **Non-goal:** a user-built custom theme or free colour picking, which cannot be contrast-checked ahead of
  time.
- **Non-goal:** a light/dark switch. The app is dark; `Light` is one hand-made exception, not a mode.

## Decisions

- **Generated palettes (OKLCH) with contrast asserted at build time;** CI fails on drift. A new hue is one
  line, not an afternoon of tuning.
- **One lightness ladder for all surfaces;** mood changes only saturation. That is what makes the contrast
  checks pass uniformly.
- **Semantic colours are frozen across themes,** so red always means danger; when a semantic colour is too
  close to the accent (a Rose theme), it is lightened.
- **Calories defaults to `orange-deep`, not its original palette.** Its muddiness was a defect (surfaces
  19–33° off its own accent hue), not a style, so the default was corrected. The original is still
  selectable. Travel and Finances keep their originals as defaults.
- **Feature override → global choice → the feature's default.** A cleared override falls back to the global
  choice.
- **The theme is resolved on the server**, so the first paint is right with no flash.

## Rules

| ID   | Rule                                                                | Why                                                                                                 |
| ---- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| R-01 | Every theme passes the contrast assertions (borders: 1.35:1 floor). | Legibility in every theme is the point; borders are hairlines by design, controls carry the accent. |
| R-02 | The database stores theme keys, never colours.                      | Palettes can be re-tuned without migrating user rows.                                               |
| R-03 | Theme classes end in `-theme`.                                      | Portaled modals find and re-apply the theme by that suffix.                                         |

## Open questions

- [ ] Should data colours (per-trip, per-category) follow the active theme?

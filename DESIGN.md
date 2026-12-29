---
name: pr-chapter
description: Local semantic PR review CLI and web workbench with switchable dark themes and syntax highlighting
colors:
  canvas: "#161920"
  rail: "#11141a"
  surface: "#252b37"
  subtle: "#14171e"
  border: "#323a49"
  ink-primary: "#f4f7fb"
  ink-body: "#d3dbe8"
  ink-muted: "#98a4b8"
  accent-blue: "#6cb8ff"
  accent-ink: "#0b111a"
  diff-add: "#7ee787"
  diff-del: "#ff7b72"
  layer-warn: "#f2cc60"
typography:
  title:
    fontFamily: "'IBM Plex Sans KR', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "'IBM Plex Sans KR', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
  code:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: "0.796875rem"
    fontWeight: 400
    lineHeight: 1.62
  label:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.accent-blue}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
  hunk-card:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink-body}"
    rounded: "{rounded.lg}"
    padding: "0"
---

# Design System: pr-chapter

## Overview

**Creative North Star: "The Semantic Workbench"**

`pr-chapter` is built for focused, sustained code reading rather than decorative AI commentary. The interface uses a calm dark reading canvas, a committed left index rail for semantic feature navigation, and synchronized syntax-highlighting tokens across three user-selectable dark themes (`One Dark` default, `GitHub Dark Dimmed`, and `GitHub Dark`).

AI stays quiet and bounded to a one-to-two-line functional brief at the top of each feature group. Mechanical noise and test files remain intact for trust, yet stay folded out of the primary reading path until explicitly opened.

**Key Characteristics:**
- Instant 3-theme switching (`data-theme` attribute) covering both chrome surfaces and syntax tokens.
- 100% hunk coverage ledger in the left rail so reviewers never doubt whether changes were omitted.
- Interactive architectural layer flow strip (`config → types → logic → caller → collapsed tests`) inside every feature brief.
- Flat, hairline-bordered elevation with zero decorative drop shadows on code cards.

## Colors

All colors resolve through CSS custom properties in `src/web/styles/tokens.css`, defaulting to One Dark Pro and switching cleanly to GitHub Dark Dimmed and GitHub Dark.

### Primary
- **Focus Blue** (`#61afef` in One Dark, `#539bf5` in GitHub Dimmed, `#2f81f7` in GitHub Dark): Primary review completion CTA, active feature selection border, and active layer filter chip.

### Neutral
- **Reading Canvas** (`#282c34` / `#22272e` / `#0d1117`): Main diff reading ground.
- **Index Rail** (`#21252b` / `#1c2128` / `#161b22`): Committed sidebar, top bar, and hunk card headers.
- **Elevated Surface** (`#2c313c` / `#2d333b` / `#161b22`): Active rail items, secondary buttons, and active theme pill.
- **Hairline Border** (`#353b45` / `#373e47` / `#30363d`): 1px structural framing around cards, drawers, and inputs.

### Semantic & Syntax
- **Diff Addition Green** (`#98c379` / `#57ab5a` / `#3fb950`): Addition sign, coverage 100% indicator, and reviewed completion state.
- **Diff Deletion Coral** (`#e06c75` / `#e5534b` / `#f85149`): Deletion sign and error banners.
- **Syntax Palette**: Synchronized per theme (`--syn-keyword`, `--syn-string`, `--syn-function`, `--syn-type`, `--syn-number`, `--syn-variable`, `--syn-operator`, `--syn-comment`) applied over translucent diff tints so syntax remains legible on added and removed lines.

**The Synchronized Syntax Rule.** Switching themes updates both UI surfaces and code syntax tokens atomically through CSS variables, with zero layout reflow or re-highlighting lag.

## Typography

**UI Sans / Code Mono:** `IBM Plex Sans KR` (with system sans fallback) for Korean and English prose, paired with `JetBrains Mono` strictly for code hunks, line numbers, file paths, and numeric counters (`tabular-nums`).

### Hierarchy
- **Feature Title** (700, 19px, line-height 1.3, -0.02em): Active feature heading inside the brief card.
- **PR Heading** (600, 14.5px, line-height 1.4): PR title inside the left rail.
- **Body Summary** (400, 14px, line-height 1.6, max 72ch): 1–2 line AI summary of the feature group.
- **Code Diff** (400, 12.75px, line-height 1.62): Monospace code lines with 44px dual line-number gutters.
- **Metadata & Badges** (500–600, 11–12px): Hunk ranges, layer tags, and coverage ratios.

## Layout

- **Desktop (>960px):** Two-column grid with a 296px sticky left feature rail and a flexible main column (`minmax(0, 1fr)`), with a 54px sticky top bar and centered reading column (`max-width: 1080px`).
- **Mobile (<=960px):** Single-column layout; the left rail collapses into a slide-in drawer toggled from the top bar, while compact icon/short-label controls keep the top bar on one clean row.

## Elevation & Depth

Flat tonal layering with 1px hairline borders across the workbench. Only the native `<dialog>` overlay uses a soft ambient shadow (`0 20px 50px rgba(0, 0, 0, 0.45)`) over a darkened backdrop (`rgba(0, 0, 0, 0.55)`).

## Shapes

- **Cards & Drawers:** 10px radius with full 1px borders (never one-sided accent bars).
- **Controls & Inputs:** 6px radius for buttons, flow chips, and form inputs; 7px for segmented theme switcher track.
- **Status Pills:** 999px pill radius for layer tags, synthetic demo markers, and count chips.

## Components

- **Feature Index Item:** Full-width rail button combining review check icon, feature title, hunk count, and a 4px proportional logic/test/noise bar; reviewed items dim to 0.62 opacity with a subtle strikethrough.
- **Theme Switcher:** Three-option segmented toggle (`One Dark`, `GitHub Dimmed`, `GitHub Dark`) with color swatch dots and `aria-pressed` state persisted in `localStorage`.
- **Layer Flow Strip:** Interactive breadcrumb-style filter (`전체 → 타입 → 핵심 로직 → 호출부 → 테스트 접힘`) inside the feature brief card.
- **Hunk Diff Card:** Monospace file path and range header, layer badge, `+`/`-` delta, copy-path button, and syntax-highlighted unified diff table.
- **Collapsible Test Drawer:** Full-width disclosure bar collapsed by default (`t` shortcut to toggle) showing total test line delta before expanding.

## Do's and Don'ts

### Do:
- **Do** keep AI prose concise (1–2 lines per feature group) so code diffs remain the primary visual weight.
- **Do** keep all diff hunks accounted for in the rail coverage ledger (`mapped/total hunks`).
- **Do** express state changes with full borders, subtle background tints, and consistent `lucide-react` 1.75px stroke icons.

### Don't:
- **Don't** add eyebrow/kicker labels above headings or one-sided accent bars on rounded cards.
- **Don't** replace syntax highlighting with flat monochrome green/red diff text.
- **Don't** auto-expand noisy lockfiles, formatting hunks, or large test suites on initial load.

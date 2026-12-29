---
name: pr-chapter
description: Local semantic PR review CLI and web workbench with 5 switchable themes and syntax highlighting
colors:
  canvas: "#282c34"
  rail: "#21252b"
  elevated: "#262a33"
  surface: "#2f343f"
  subtle: "#1e2228"
  border: "#3a404c"
  border-subtle: "#2e333e"
  ink-primary: "#eceff4"
  ink-body: "#cdd4e0"
  ink-muted: "#98a2b3"
  accent: "#e5e9f0"
  accent-ink: "#181b20"
  diff-add: "#98c379"
  diff-del: "#f28b96"
  status-warn: "#e5c07b"
typography:
  title:
    fontFamily: "'IBM Plex Sans KR', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "'IBM Plex Sans KR', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.62
  code:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: "12.75px"
    fontWeight: 400
    lineHeight: 1.62
  label:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  sm: "5px"
  md: "7px"
  lg: "8px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  compact: "12px"
  md: "16px"
  roomy: "20px"
  lg: "24px"
  xl: "32px"
---

# Design System: pr-chapter

## Overview

**Creative North Star: "The Semantic Workbench"**

`pr-chapter` is built for focused, sustained code reading rather than decorative AI commentary. The interface uses a calm reading canvas, a committed 280px left navigation rail for PR-level overview and semantic feature navigation, and synchronized syntax-highlighting tokens across 5 user-selectable themes (`One Dark` default, `GitHub Dimmed`, `GitHub Dark`, `GitHub Light`, `One Light`).

AI stays quiet and bounded to a one-to-two-line functional brief at the top of each feature group. Mechanical noise and test files remain intact for trust, yet stay folded out of the primary reading path until explicitly opened.

## Colors

| Role | Tokens | Usage |
| --- | --- | --- |
| Reading canvas and navigation | `--bg-canvas`, `--bg-rail`, `--bg-surface`, `--bg-subtle` | Use tonal changes to distinguish canvas, navigation, and contained controls. |
| Text and emphasis | `--text-primary`, `--text-body`, `--text-muted`, `--accent` | Reserve the strongest contrast for headings, active choices, and keyboard focus. Keep muting to secondary metadata. |
| Status and diff | `--status-success`, `--status-danger`, `--status-warn` and the diff/syntax tokens | Pair color with text, a sign, or an icon. Added and removed lines retain `+` and `−` cues. |

Runtime colors come from `src/web/styles/tokens.css`. Its five themes switch chrome, status colors, and syntax together through `data-theme`. `src/web/styles/tailwind.css` maps the same variables into utility classes. Frontmatter records the One Dark baseline.

## Typography

- **IBM Plex Sans KR** for headings, labels, and Korean prose. Use the established 19px title and 14px body scale. Keep action labels readable when compressed into a toolbar.
- **JetBrains Mono** for code, line numbers, paths, and compact numeric metadata. Use the existing 11px label scale for secondary values and preserve tabular numerals so changing counts and timers stay aligned.
- Let the file path, changed lines, and feature title carry hierarchy. Secondary detail can wrap or disclose on demand where the full value is still accessible.

## Layout

- Desktop uses the 280px sticky rail, 48px sticky top bar, and a reading column up to 1080px. Align feature briefs, PR overview, progress panels, and diff blocks to that column. Limit overview prose to 72ch.
- The rail shows the PR title, the overview entry with hunk and line stats, then feature/file navigation. The toolbar carries source switching and review actions. Display settings stay in the toolbar and repository/AI settings stay in the rail footer.
- At 960px and below, the rail becomes a drawer and the diff uses Unified mode. At 480px and below, progress metadata can wrap below the stage title. Test long PR titles, branch names, and filenames at 390px.
- Use the 4/8/12/16/20/24/32px spacing scale for navigation, controls, and reading sections.

## Elevation & Depth

Use surface tone and thin dividers for the normal reading plane. Use the existing popover shadow (`0 10px 24px rgba(0, 0, 0, 0.5)`) for floating controls that overlap content. Keep sticky reading controls below the toolbar and dialogs above both.

## Shapes

Use 5px for compact controls, 7px for contained controls, and 8px for panels. Reserve pill shapes for short badges and indicators. Components share the existing 26/30/36px control-height scale. For touch and icon-only actions, verify the actual hit area and separation from neighboring controls.

## Components

| Pattern | Reuse and behavior |
| --- | --- |
| Buttons and icon actions | Reuse `Button` and `ICON_SIZE` from `src/web/components/ui/` and Primer Octicons. Give icon-only controls accessible names. Keep focus visible and convey the current, disabled, and busy states separately. |
| PR and feature navigation | Reuse `SidebarRail` and `TopBar`. Keep clearly labeled hunk mapping coverage and line totals inside the PR overview entry when an overview exists. For local diffs without an overview, render the stats as static content. Use a visible selected state plus `aria-current` for the active destination. |
| Diff and disclosures | Reuse `HunkCard` and `CollapsibleDrawer`. Show a horizontal scrolling hint only when code overflows. Keep the filename and line signs legible, disclose tests and extra context inline, preserve the reader’s position when prepending lines, and keep the pointer steady during context loading. |
| Analysis progress | Reuse `AnalyzeProgress` for the target, current stage, and elapsed time. Announce stage changes without announcing the clock or log stream every second. Keep raw output in an expandable detail. During a source switch, use content-free skeletons until the new review is ready. |
| Dialogs and recovery | Use the existing native dialog shell and one primary action. Place failures where the action was initiated, preserve the last usable review, and retry the same target. Check keyboard entry, Escape, and focus return. |

## Do's and Don'ts

### Do

- **Do** match spacing, type, and color to the semantic variables in `tokens.css`; keep component rules in the existing CSS layers.
- **Do** make hover, focus, selected, busy, empty, and error states part of the component review. Verify dark and light themes, keyboard use, and narrow screens.
- **Do** check normal-size text against its actual surface at 4.5:1, including syntax over added/removed lines and word highlights. At narrow widths, make horizontal diff overflow discoverable and preserve a usable reading area.
- **Do** give drawer and tab controls complete keyboard behavior as well as accessible names and selection states.
- **Do** respect reduced-motion preferences and reserve motion for changes the reviewer needs to notice.
- **Do** distinguish analysis scope, AI output, and review completion explicitly in labels. Show missing test coverage where the reviewer decides what to inspect.

### Don't

- **Don't** repeat the full PR title in the rail and toolbar.
- **Don't** present loading placeholders that contain data from the previous PR, or use color alone to convey diff direction or status.
- **Don't** add page-specific raw colors or late unlayered overrides for reusable controls.

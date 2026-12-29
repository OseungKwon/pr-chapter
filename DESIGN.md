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
  diff-del: "#e06c75"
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
  md: "16px"
  lg: "24px"
  xl: "32px"
---

# Design System: pr-chapter

## Overview

**Creative North Star: "The Semantic Workbench"**

`pr-chapter` is built for focused, sustained code reading rather than decorative AI commentary. The interface uses a calm reading canvas, a committed 280px left navigation rail for PR-level overview and semantic feature navigation, and synchronized syntax-highlighting tokens across 5 user-selectable themes (`One Dark` default, `GitHub Dimmed`, `GitHub Dark`, `GitHub Light`, `One Light`).

AI stays quiet and bounded to a one-to-two-line functional brief at the top of each feature group. Mechanical noise and test files remain intact for trust, yet stay folded out of the primary reading path until explicitly opened.

## Layout & Information Architecture

- **Desktop (>960px):** Two-column grid with a `280px` sticky left rail and a flexible main column (`minmax(0, 1fr)`), a `48px` sticky top bar, and a `1080px` reading column (`--reading-max-width`). Both `PR 개요` and feature group views share the same left reading edge (with prose capped at `72ch` inside `PR 개요`).
- **SidebarRail (`280px`):**
  - Header: `pr-chapter` brand, PR title, `#number · branch`, and `mapped/total hunks · %` coverage line.
  - PR-level entry: `PR 개요` sits directly below the coverage line and above the `기능별 / 파일별` tablist so it remains visible regardless of list mode.
  - Navigation list: `기능별` (feature groups + separated noise groups) or `파일별` (flat sorted file index).
  - Footer utility bar: compact AI fallback card (when needed), quiet keyboard hint (`j/k 이동 · t 테스트 · ⌘K 검색`), and `AI 설정` button.
- **TopBar (`48px`):**
  - Left: mobile menu toggle (<=960px) + concise PR/source switcher (`repo / #number ▾`) + analyzing status pill.
  - Right: optional `새 변경 N` toggle, `검색 ⌘K`, `화면` popover (Unified/Split + 5 themes), `PR · 머지` (GitHub PRs, desktop), and primary `리뷰 제출` CTA.
- **Mobile (<=960px):** Left rail slides in as a drawer (`z-index: 60` over backdrop `50`). TopBar hides desktop-only controls (`PR · 머지` moves into the rail footer and `PR 개요` header), and diff views automatically render in Unified mode while preserving desktop preference.

## Colors & Themes

All colors resolve through CSS custom properties in `src/web/styles/tokens.css` and are mapped to Tailwind v4 tokens in `src/web/styles/tailwind.css`.

- **Neutral Accent:** High-contrast monochrome accent (`#e5e9f0` on dark, `#1f2328` on light) keeps visual focus on syntax-highlighted code and semantic diff signals.
- **Semantic Status:** Green (`--status-success`) for additions and tests, coral/red (`--status-danger`) for deletions and errors, amber (`--status-warn`) for types/warnings.
- **Synchronized Syntax:** Switching `data-theme` updates both chrome surfaces and syntax tokens atomically.

## Icons & Controls

- Icons come from `@primer/octicons-react` in consistent sizes (`ICON_SIZE`).
- Component styles in `src/web/styles/app.css` are wrapped inside `@layer components` so Tailwind v4 `@layer utilities` rules apply predictably.
- Keyboard shortcuts: `j`/`k` navigate groups, `t` toggles the test drawer, `⌘K` / `/` opens quick search (guarded against all open dialogs including `PR · 머지`).
- Inline diff `+` comment buttons support both pointer drag/shift-click ranges and keyboard activation (`onClick` with `detail === 0`).

## Do's and Don'ts

- **Do** keep `PR 개요` above the `기능별 / 파일별` tablist and align its left edge with feature diff cards.
- **Do** keep `AI 설정` in the rail utility footer and `화면` (display mode & theme) in the TopBar popover so their roles stay distinct.
- **Do** surface missing tests (`테스트 미포함`) honestly in `FeatureBrief` instead of leaving `testCount === 0` silent.
- **Don't** duplicate PR titles simultaneously in both `TopBar` and `SidebarRail`.
- **Don't** place unlayered overrides after `@media (max-width: 960px)` in `app.css`.

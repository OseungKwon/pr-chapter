---
version: 1
slug: "src-web-app-tsx"
primary_target: "src/web/App.tsx"
related_targets: []
---

# Surface Brief: Local PR Review Viewer

- Scope: Main PR semantic review workbench (`web/src/App.tsx`)
- Mode: Operate
- Audience: Software engineers reviewing AI-accelerated PRs locally
- Job: Understand a PR by semantic feature flow rather than alphabetical file order, verify 100% hunk coverage, read syntax-highlighted logic diffs, and inspect collapsed tests/noise on demand.
- Constraints: Local-only execution, switchable 3 dark themes (One Dark default, GitHub Dark Dimmed, GitHub Dark), syntax-highlighted code lines, keyboard-friendly navigation.

## Direction contract

- **THESIS:** A semantic PR review workbench that replaces alphabetical file dumps with hunk-level feature chapters, a 1-2 line AI functional brief at the top, and isolated collapsible tests and noise—refusing cluttered AI comment spam.
- **OWN-WORLD:** Committed multi-theme developer workbench defaulting to One Dark (`#282C34` canvas, `#21252B` rail, `#61AFEF` focus, `#98C379`/`#E06C75` diff states) with instant switching to GitHub Dark Dimmed (`#22272E`) and GitHub Dark (`#0D1117`), paired with synchronized theme-aware syntax highlighting tokens.
- **STORY:** The reviewer opens a local PR, immediately confirms `100%` hunk coverage in the left rail, reads each feature's 1-2 line brief and syntax-highlighted core logic in architectural order (Types → Logic → Callers → Tests), expands tests or noise only when needed, and marks each feature reviewed.
- **FIRST VIEWPORT:** Left 296px feature index rail with PR title, `mapped/total` hunk coverage ledger, and proportional logic/test/noise weight bars; top 52px bar with source selector, theme switcher (3 themes), and primary "이 기능 리뷰 완료" action; main reading column showing the active feature brief, interactive layer flow strip, and syntax-highlighted hunk diff cards with a collapsed test drawer beneath.
- **FORM:** One Dark Focus (grounded candidate #1 of safer register), seed:ba32d1321a1c0225.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

# pr-chapter

English · [한국어](README.ko.md)

Review GitHub pull requests and local Git diffs in a browser. Instead of stepping through files in alphabetical order, pr-chapter groups diff hunks into feature chapters with short summaries, folds related tests underneath each chapter, and separates mechanical changes into a dedicated noise section. The original diff stays accessible at all times, with every hunk accounted for.

## Demo

![pr-chapter walkthrough — HomeWorkspace to PR #2 review and submit drawer](docs/walkthrough-hero.webp)

https://github.com/user-attachments/assets/17dee99f-e24e-4d03-b7d3-5f8c29f6aea7

Recorded against a real open PR on this repository (`OseungKwon/pr-chapter` PR #2, 34 files / 89 hunks, `+2153 -1177`):
- Browse saved repositories and open PRs from **HomeWorkspace** (`Repositories`, `Review requests`, `My PRs`, `All open PRs`, `Open` / `Merged` / `Closed` filters, `Hide drafts`)
- Compare **By feature (5)** vs **By file (34)** with **89/89 hunks · mapped 100%**
- Filter hunks by layer (`Core logic`, `Types`, `Call sites`, `All`), expand surrounding code context, and inspect isolated **Noise** and collapsed **Tests**
- Switch between **Unified / Split** diff layouts and themes (**One Dark**, **GitHub Dimmed**, **GitHub Dark**, **GitHub Light**, **One Light**)
- Draft inline comments and open **Submit review** with the attached comment preview

## Why pr-chapter

- **AI as a table of contents, not a lecturer:** AI is limited to grouping changes by feature and writing a one-to-two-line summary plus short symbol notes. Code judgment stays with the reviewer.
- **100% hunk coverage:** Every parsed hunk is verified to belong to exactly one feature group, its collapsed tests section, or the isolated noise group.
- **Hunk-level separation for shared files:** Mixed files such as `types.ts`, `server.ts`, or `App.tsx` can be split across different feature groups instead of being trapped inside a single file entry.
- **Local-first workflow:** Runs on `127.0.0.1` using Git, `gh`, and any already installed AI CLI (`agy`, `claude`, `codex`, `gemini`), or offline rule-based classification (`--ai none`).

## End-to-End Without Leaving the Viewer

You can browse, review, and merge GitHub PRs locally without opening GitHub in another tab:

- **PR overview & metadata:** Read the PR description, check CI status, and update reviewers, assignees, or labels from the overview screen.
- **Threads & inline comments:** Inspect existing review threads, reply or resolve them, and draft multi-line inline comments (drag or `Shift+click`) with Markdown editing and preview.
- **Submit & merge:** Submit **Comment**, **Approve**, or **Request changes** reviews, then merge directly (`Squash` with custom commit message, `Merge`, or `Rebase`, plus optional branch deletion).

### Reading & Productivity Extras

- **Symbol hover notes:** Hover over a changed function or symbol to see its short description right beside the diff (automatically falls back to a floating tooltip on narrow screens).
- **Blast radius & risk signals:** Surface external callers outside the PR and rule-based signals (missing tests, public signature changes, error handling, DB/schema changes, auth/security paths, external I/O/retry logic).
- **Delta re-review mode:** Save a review baseline and filter down to only hunks changed since your last check.
- **Context & editor jump:** Expand surrounding code 20 lines at a time above or below any hunk, or jump straight to the file in VS Code.
- **Fast navigation & display:** `Cmd+K` command palette, **Unified / Split** layouts, 5 themes (**One Dark**, **GitHub Dimmed**, **GitHub Dark**, **GitHub Light**, **One Light**), and live SSE analysis progress.

## Installation & Quick Start

Requires Node.js 26 or later, npm, and Git. The commands below use a POSIX shell.

```sh
git clone https://github.com/OseungKwon/pr-chapter.git
cd pr-chapter
npm ci
npm run build
npm start
```

The viewer opens at `http://127.0.0.1:4173`. With no review source specified, it opens the home screen so you can pick a repository or PR. To link `pr-chapter` globally so you can run it from any repository:

```sh
npm link
cd /path/to/your/repo
pr-chapter --local         # Open the local Git diff
pr-chapter --pr 42         # Open a specific GitHub PR
```

To pick a custom port and open the URL yourself:

```sh
npm start -- --port 4180 --no-open
```

## Usage

From the `pr-chapter` checkout, save the built CLI path and move into the repository you want to review:

```sh
viewer="$PWD/dist/cli/index.js"
cd /path/to/your/repo

node "$viewer" --local                     # Local Git diff (auto AI CLI)
node "$viewer" --local --ai none           # Local diff with rule-based grouping only
node "$viewer" --staged --ai none          # Staged changes only
node "$viewer" --base main --head HEAD     # Branch or commit range
node "$viewer" --local --no-cache          # Analyze the local diff without using the cache
```

### GitHub PRs

Install the [GitHub CLI](https://cli.github.com/) and sign in with `gh auth login`. Inside the target repository, pass a PR number or full PR URL:

```sh
node "$viewer" --pr 42
node "$viewer" --pr https://github.com/owner/repo/pull/42
```

You can also browse and switch repositories or PRs directly inside the viewer's home screen. CI checks, review submission, and merging run with the permissions of your active `gh` account. If you sign in while the viewer is running, open **Settings → GitHub account → Refresh**.

### Start reviewing while analysis runs

When opening a PR or local diff that needs analysis, the viewer first shows the changes by file. You can read the diff and draft inline comments while feature grouping runs. When **View by feature** becomes available, you can switch at your own pace. The viewer keeps the current file and scroll position when the analysis arrives.

Existing GitHub comments and references for changed exported symbols load in the background. Incoming results preserve your scroll position, keyboard focus, and in-progress comment draft. GitHub comments are retrieved using the open PR's URL so the lookup can recover from a server restart.

After updating and rebuilding pr-chapter, restart the local server to load the new backend. Save any comment draft you are editing, then reload the PR tab once to load the updated viewer.

### CLI Options

| Option | Description |
| --- | --- |
| `--pr <number\|url>` | Load a GitHub PR through `gh` |
| `--local` | Open the current repository's local Git diff |
| `--base <ref>` / `--head <ref>` | Compare a specific Git ref range |
| `--staged` | Review staged changes only |
| `--ai <auto\|agy\|claude\|gemini\|codex\|none>` | Choose the local AI CLI, or `none` for rule-based grouping |
| `--no-cache` | Bypass cached analysis for this run |
| `--port <number>` | Local web server port (default: `4173`) |
| `--no-open` | Do not open the browser automatically |

### Language

The UI follows your browser's preferred supported language and falls back to English. Open **Settings → Language** to switch among **Use browser language**, **English**, and **한국어**. Re-running analysis from the viewer generates feature titles, summaries, and symbol notes in the selected language, and caches English and Korean results separately.

## How It Works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.png">
  <img src="docs/architecture.png" alt="The React viewer connects to a local Node.js server, which reads Git diffs, uses GitHub CLI for PR operations, and can call an optional AI CLI.">
</picture>

[Standalone architecture diagram (HTML)](docs/architecture.html)

### Classification Pipeline

1. **Load & parse the diff** (`gitSource.ts`, `diffParser.ts`)
   The Node.js CLI reads local changes from Git or fetches the PR diff and metadata via `gh`, then splits the unified diff into individual hunks.
2. **Isolate mechanical noise & assign layers** (`noiseClassifier.ts`, `moveRenameDetector.ts`)
   Each hunk is checked for mechanical changes and labeled with a layer so reviewers can read in logical order (`config → types → logic → caller → test → noise`):
   - **Noise**: lockfiles and generated files (`package-lock.json`, `dist/`, `*.snap`, `*.min.*`, `*.generated.*`), whitespace/formatting/semicolon-only edits, import-only or comment-only edits, and structurally moved or renamed code.
   - **Tests**: test files and stories are flagged separately and kept folded underneath their matching feature group instead of being hidden.
   - **Code layers**: `config`, `types`, `logic`, and `caller` are inferred from file paths and diff patterns.
3. **Show the diff and prepare symbol context** (`symbolGraph.ts`, `blastRadius.ts`)
   The viewer can show the diff by file while the server builds symbol context for feature grouping. Existing comments and external call sites load in the background.
4. **Group into features** (`aiGrouper.ts`)
   - **With an AI CLI (`agy`, `claude`, `codex`, `gemini`)**: the server sends compact file lists and hunk excerpts and asks for:
     - `groups`: feature titles and short 1–2 line summaries
     - `fileMap`: default feature group per single-purpose file
     - `hunkOverrides`: hunk-level overrides so shared files (like `types.ts`, `server.ts`, `App.tsx`, or locale JSON files) are split across multiple features
     - `symbolNotes`: brief descriptions for key changed symbols
   - **Without AI (`--ai none`, offline, or CLI failure)**: falls back cleanly to local rule-based grouping.
5. **Verify 100% completeness** (`enforceCompleteMapping`)
   Before enabling feature view, the server checks that every hunk is assigned to exactly one group and places any missed hunks in a feature group or the noise section. It also attaches rule-based risk signals, including missing tests and public signature changes.
6. **Review in the browser**
   The React viewer loads the session over HTTP, streams live progress during reanalysis, and supports baseline deltas (review only what changed since your last check), inline comment drafts, review submission, and merge actions.

### AI and Local Data

The web server listens only on `127.0.0.1`. When AI analysis is enabled, pr-chapter passes diff excerpts and PR context to the selected AI CLI (`agy`, `claude`, `gemini`, or `codex`), which may send the prompt to its configured provider. Pass `--ai none` for a single session, or choose **Use local rule-based grouping only** in **Settings** to change the default.

- **Analysis cache & review baselines:** `~/.cache/pr-chapter/`
- **AI & cache defaults:** `~/.config/pr-chapter/settings.json`
- **Comment drafts & display preferences:** browser `localStorage`

With caching enabled, explicitly re-analyzing replaces the previous result for the same PR or local diff, engine, and language. When a PR gets a small follow-up commit (up to **35** changed or new hunks, accounting for at most **55%** of non-noise hunks), **incremental reanalysis** reuses existing chapter assignments. The AI CLI receives the existing group summaries and the changed hunks. Larger changes or explicit full refreshes use full analysis.

In a benchmark against this repository's real PR #3 (`codex` CLI, 42 existing hunks + 3 new hunks):

| Metric | Full analysis | Incremental | Change |
| --- | --- | --- | --- |
| Input prompt | 182.7 KB | 2.3 KB | **-99%** |
| Output response | 5.9 KB | 0.9 KB | **-84%** |
| Elapsed time | 37.6 s | 10.4 s | **3.6× faster (-72%)** |
| New hunk placement | 3/3 accurate | 3/3 accurate | Same |

Cached analyses expire after **7 days** by default (configurable in **Settings → Analysis cache retention**: 1, 7, 14, or 30 days). Expired entries are pruned on access, at server startup, when settings are saved, and hourly while running. Up to **50** analysis files are kept per local repository, and a PR's cache files are removed once GitHub reports it as merged.

## Development

Run the local viewer server and Vite dev server in separate terminals:

```sh
npm run dev:cli
npm run dev:web
```

Open `http://localhost:5173`. Vite proxies `/api` requests to the local server at `127.0.0.1:4174`.

```sh
npm test
npm run typecheck
npm run build
```

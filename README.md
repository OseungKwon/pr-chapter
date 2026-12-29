# pr-chapter

English · [한국어](README.ko.md)

Review GitHub pull requests and local Git diffs in a browser. pr-chapter groups diff hunks by feature so you can follow a change across files, with related tests and mechanical changes in separate sections. The original diff stays available throughout the review.

## Quick start

Use Node.js 22 or later, npm, and Git. The build commands below use a POSIX shell.

```sh
git clone https://github.com/OseungKwon/pr-chapter.git
cd pr-chapter
npm ci
npm run build
npm run start:demo
```

The demo opens at `http://127.0.0.1:4173`. You can try it with a sample PR before connecting a repository or an AI CLI. To use a different port and open the URL yourself, run `npm run start:demo -- --port 4180 --no-open`.

## Review your changes

From the pr-chapter checkout, save the path to the built CLI, then switch to the repository you want to review.

```sh
viewer="$PWD/dist/cli/index.js"
cd /path/to/your/repo

node "$viewer" --ai none                  # Review local changes using rule-based grouping
node "$viewer" --staged --ai none         # Review the staged diff
node "$viewer" --base main --head HEAD --ai none
```

For GitHub PRs, install the [GitHub CLI](https://cli.github.com/) and authenticate with `gh auth login`. In the target repository, run `node "$viewer" --pr 42` with your PR number, or pass the full PR URL. You can also switch PRs from the viewer. GitHub checks, review submission, and merging use the permissions of your active `gh` account.

If you sign in while the viewer is open, go to **Settings → GitHub account → Refresh** to check your account again.

The interface follows your browser's preferred supported language and falls back to English. Choose **Settings → Language** to switch among **Use browser language**, **English**, and **한국어**. The choice takes effect immediately and is saved in the browser.
When you run analysis again from the viewer, the group titles, summaries, and symbol descriptions follow the selected language. Analysis caches are kept separately for English and Korean.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.png">
  <img src="docs/architecture.png" alt="The React viewer connects to a local Node.js server, which reads Git diffs, uses GitHub CLI for PR operations, and can call an optional AI CLI.">
</picture>

[Standalone architecture diagram (HTML)](docs/architecture.html)

1. **Load the diff.** The Node.js CLI reads changes from Git or fetches the diff and metadata through `gh`.
2. **Analyze the hunks.** The server parses the diff, identifies symbols and callers, and separates tests and mechanical changes. It reuses cached analysis when available.
3. **Group and verify.** The viewer can use a supported AI CLI for feature grouping and short summaries. pr-chapter falls back to local rules when AI is disabled, unavailable, or fails, then verifies that every hunk is assigned to a group.
4. **Review in the browser.** The local React viewer loads the session over HTTP and receives live progress during reanalysis. You can inspect the diff by feature or file, write inline comments, and mark a baseline to review later changes.

### AI and local data

The web server listens on `127.0.0.1`. When AI analysis is enabled, pr-chapter passes diff excerpts and PR context to the selected AI CLI (`agy`, `claude`, `gemini`, or `codex`). That CLI may send the prompt to its configured provider. Use `--ai none` for a new session, or select **Use local rule-based grouping only** in the viewer settings to disable AI for subsequent analyses.

Analysis results and review baselines are stored under `~/.cache/pr-chapter/`. AI and cache defaults are saved in `~/.config/pr-chapter/settings.json`. Draft comments and display preferences are stored in the browser.
With caching enabled, explicitly rerunning analysis replaces the previous result for the same PR or local diff, engine, and language. Analysis files expire 7 days after they are written by default. In **Settings → Analysis cache retention**, you can choose 1, 7, 14, or 30 days. Expired files are removed when accessed, at server startup, when settings are saved, and during hourly cleanup while the server is running. pr-chapter keeps up to 50 analysis files per local repository and removes a PR's analysis files when GitHub reports it as merged.

## Development

Run these in separate terminals from the checkout.

```sh
npm run dev:cli
npm run dev:web
```

Open `http://localhost:5173`. Vite proxies `/api` to the demo server at `127.0.0.1:4174`.

```sh
npm test
npm run typecheck
npm run build
```

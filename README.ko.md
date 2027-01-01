# pr-chapter

[English](README.md) · 한국어

GitHub PR과 로컬 Git 변경 내역을 브라우저에서 리뷰하는 도구입니다. 파일 알파벳 순서대로 내려 읽는 대신, 여러 파일에 걸친 변경 구간(hunk)을 기능 단위 챕터로 묶고 짧은 요약을 제공합니다. 관련 테스트는 각 기능 하단에 접힘 상태로 연결하고, 포매팅이나 잠금 파일 같은 기계적 변경은 별도 노이즈 영역으로 분리하며 리뷰 내내 원본 diff와 100% 매핑률을 유지합니다.

## 데모 영상

![pr-chapter 워크스루 — HomeWorkspace에서 PR #2 리뷰 및 제출 드로어까지](docs/walkthrough-hero.webp)

https://github.com/user-attachments/assets/17dee99f-e24e-4d03-b7d3-5f8c29f6aea7

이 저장소의 실제 열린 PR(`OseungKwon/pr-chapter` PR #2, 34개 파일 / 변경 구간 89개, `+2153 -1177`)을 직접 조작해 녹화한 영상입니다.
- **HomeWorkspace**에서 저장소와 열린 PR 탐색 (`Repositories`, `Review requests`, `My PRs`, `All open PRs`, `Open` / `Merged` / `Closed` 필터, `Hide drafts`)
- **By feature (5)** vs **By file (34)** 전환 및 **89/89 hunks · mapped 100%** 매핑률 확인
- 계층 필터(`Core logic`, `Types`, `Call sites`, `All`), 주변 코드 컨텍스트 확장, 분리된 **Noise**와 접힌 **Tests** 확인
- **Unified / Split** 보기 모드와 테마 전환(**One Dark**, **GitHub Dimmed**, **GitHub Dark**, **GitHub Light**, **One Light**)
- 인라인 코멘트 초안 작성 및 **Submit review** 드로어 미리보기

## 왜 pr-chapter인가요

- **AI는 목차만, 판단은 사람이:** AI의 역할을 기능별 묶음과 한두 줄 요약, 짧은 심볼 설명으로만 제한하고 코드 품질 판단은 사람이 주도하도록 설계했습니다.
- **원본 100% 보존:** 모든 변경 구간이 기능 그룹, 해당 기능의 테스트 영역, 노이즈 그룹 중 한 곳에 빠짐없이 배정됐는지 검증합니다.
- **공용 파일의 변경 구간 단위 분리:** `types.ts`, `server.ts`, `App.tsx`처럼 여러 관심사가 섞인 파일도 파일 단위가 아니라 변경 구간 단위로 서로 다른 기능 그룹에 나눕니다.
- **로컬 완결 실행:** 외부 SaaS 서버 없이 `127.0.0.1`에서 Git, `gh`, 이미 설치된 로컬 AI CLI(`agy`, `claude`, `codex`, `gemini`)만으로 동작하며 `--ai none`으로 오프라인 규칙 기반 분류도 지원합니다.

## GitHub 웹을 열지 않고 PR 리뷰부터 머지까지

브라우저 탭을 오가지 않고 로컬 뷰어 한곳에서 GitHub PR 전 과정을 처리할 수 있습니다.

- **PR 개요 및 메타 편집:** PR 본문과 CI 체크 상태를 확인하고, 리뷰어·담당자·라벨을 바로 변경할 수 있습니다.
- **리뷰 스레드 및 인라인 코멘트:** 기존 스레드를 읽고 답글 작성·해결(resolve) 처리를 할 수 있으며, 드래그나 `Shift+클릭`으로 여러 줄 인라인 코멘트를 마크다운 작성·미리보기로 남길 수 있습니다.
- **리뷰 제출 및 머지:** **코멘트**, **승인**, **변경 요청** 리뷰를 제출하고 `Squash`(커밋 메시지 입력 지원), `Merge`, `Rebase` 머지와 브랜치 삭제 옵션까지 바로 실행합니다.

### 코드 읽기를 돕는 부가 기능

- **함수·심볼 호버 설명:** 바뀐 함수나 심볼에 마우스를 올리면 짧은 설명을 우측에 표시하며, 화면 폭이 좁을 때는 플로팅 툴팁으로 자동 전환됩니다.
- **외부 호출부(영향 범위) 및 주의 신호:** PR 밖 호출부를 찾아 보여 주고, 테스트 미포함·공개 시그니처 변경·에러 처리·DB/스키마·인증/보안·외부 I/O 및 재시도 같은 규칙 기반 위험 신호를 붙입니다.
- **재리뷰 Delta 모드:** 확인한 시점을 기준선으로 저장해 이후 새로 바뀐 구간만 골라 볼 수 있습니다.
- **주변 코드 확장 및 VS Code 열기:** 변경 구간 위아래로 20줄씩 컨텍스트를 펼치고, 해당 파일을 VS Code에서 바로 열 수 있습니다.
- **빠른 탐색과 보기 설정:** `Cmd+K` 커맨드 팔레트, **Unified / Split** 전환, 5종 테마(**One Dark**, **GitHub Dimmed**, **GitHub Dark**, **GitHub Light**, **One Light**), 실시간 분석 진행률 표시를 지원합니다.

## 설치 및 빠른 시작

Node.js 26 이상, npm, Git이 필요합니다. 아래 명령은 POSIX 셸 기준입니다.

```sh
git clone https://github.com/OseungKwon/pr-chapter.git
cd pr-chapter
npm ci
npm run build
npm start
```

`http://127.0.0.1:4173`에서 뷰어가 열립니다. 리뷰 대상을 지정하지 않으면 홈 화면에서 저장소나 PR을 고를 수 있습니다. 어느 저장소에서나 바로 실행하려면 전역으로 링크해 사용하세요.

```sh
npm link
cd /path/to/your/repo
pr-chapter --local         # 로컬 Git 변경 내역 열기
pr-chapter --pr 42         # 특정 GitHub PR 열기
```

포트를 바꾸고 브라우저를 직접 열려면 아래처럼 실행합니다.

```sh
npm start -- --port 4180 --no-open
```

## 사용법

`pr-chapter`를 내려받은 디렉터리에서 빌드된 CLI 경로를 변수에 담고, 리뷰할 저장소로 이동해 실행합니다.

```sh
viewer="$PWD/dist/cli/index.js"
cd /path/to/your/repo

node "$viewer" --local                     # 로컬 Git 변경 내역 분석 (자동 AI CLI)
node "$viewer" --local --ai none           # 규칙 기반 로컬 분류만 사용
node "$viewer" --staged --ai none          # 스테이징된 변경만 리뷰
node "$viewer" --base main --head HEAD     # 브랜치·커밋 범위 비교
node "$viewer" --local --no-cache          # 캐시 없이 로컬 변경 내역 분석
```

### GitHub PR 리뷰

[GitHub CLI](https://cli.github.com/)를 설치하고 `gh auth login`으로 로그인한 뒤, 대상 저장소에서 PR 번호나 전체 URL을 넘깁니다.

```sh
node "$viewer" --pr 42
node "$viewer" --pr https://github.com/owner/repo/pull/42
```

뷰어 홈 화면에서도 저장소와 PR을 바로 전환할 수 있습니다. CI 체크 조회, 리뷰 제출, 머지는 현재 활성화된 `gh` 계정의 권한으로 실행됩니다. 뷰어를 연 뒤 로그인했다면 **설정 → GitHub 계정 → 새로고침**을 눌러 상태를 다시 확인하세요.

### 분석 중에도 리뷰 시작하기

새로 분석할 PR이나 로컬 변경을 열면 파일별 diff를 먼저 볼 수 있습니다. 기능별 분석이 진행되는 동안 코드를 읽거나 인라인 댓글 초안을 작성할 수 있고, **기능별 보기**가 준비되면 원하는 시점에 전환할 수 있습니다. 분석 결과가 도착해도 읽고 있던 파일과 스크롤 위치를 유지합니다.

기존 GitHub 댓글과 변경된 공개 심볼의 사용처는 백그라운드에서 조회합니다. 결과가 들어와도 읽던 위치, 키보드 포커스, 작성 중인 댓글 초안을 유지합니다. 서버를 재시작한 뒤에도 화면에 열린 PR 주소를 기준으로 같은 PR의 댓글을 조회합니다.

pr-chapter를 업데이트하고 다시 빌드한 뒤에는 로컬 서버를 재시작하세요. 작성 중인 댓글을 저장하고 PR 탭을 한 번 새로고침하면 새 뷰어가 적용됩니다.

### CLI 옵션

| 옵션 | 설명 |
| --- | --- |
| `--pr <번호\|URL>` | `gh` CLI로 GitHub PR 불러오기 |
| `--local` | 현재 저장소의 로컬 Git 변경 내역 열기 |
| `--base <ref>` / `--head <ref>` | 특정 Git 범위 비교 |
| `--staged` | 스테이징된 변경 내역만 리뷰 |
| `--ai <auto\|agy\|claude\|gemini\|codex\|none>` | 사용할 로컬 AI CLI 선택 (`none`은 규칙 기반 분류) |
| `--no-cache` | 기존 분석 캐시를 무시하고 새로 분석 |
| `--port <번호>` | 로컬 웹 서버 포트 (기본값: `4173`) |
| `--no-open` | 브라우저 자동 열기 끄기 |

### 언어 설정

화면은 브라우저의 선호 언어 중 지원하는 언어를 따르며, 해당 언어가 없으면 영어로 표시됩니다. **설정 → 언어**에서 **브라우저 언어 사용**, **English**, **한국어** 중 고를 수 있고 즉시 적용됩니다. 뷰어에서 다시 분석하면 선택한 언어로 기능 그룹 제목·요약·심볼 설명을 생성하며, 한국어와 영어 캐시는 따로 저장합니다.

## 작동 원리

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture.ko-dark.png">
  <img src="docs/architecture.ko.png" alt="React 뷰어가 로컬 Node.js 서버에 연결됩니다. 서버는 Git에서 diff를 읽고 GitHub CLI로 PR을 연동하며 필요하면 AI CLI를 호출합니다.">
</picture>

[별도로 열어볼 수 있는 구조도 HTML](docs/architecture.html)

### 기능 단위 분류 파이프라인

1. **diff 수집 및 파싱** (`gitSource.ts`, `diffParser.ts`)
   Node.js CLI가 Git에서 로컬 변경을 읽거나 `gh`로 PR diff와 메타데이터를 가져온 뒤, unified diff를 개별 변경 구간 단위로 나눕니다.
2. **기계적 변경(노이즈) 분리 및 계층 태깅** (`noiseClassifier.ts`, `moveRenameDetector.ts`)
   각 변경 구간을 검사해 기계적 수정을 걸러내고, 읽기 흐름에 맞춰 6개 계층(`config → types → logic → caller → test → noise`)으로 분류합니다.
   - **노이즈**: 잠금·자동생성 파일(`package-lock.json`, `dist/`, `*.snap`, `*.min.*`, `*.generated.*`), 공백·포매팅·세미콜론만 바뀐 변경, import·주석만 바뀐 변경, 단순 이동·이름 변경 코드
   - **테스트**: 테스트 파일과 스토리 파일은 숨기지 않고 해당 기능 그룹 하단에 기본 접힘 상태로 연결합니다.
   - **코드 계층**: 파일 경로와 패턴을 기준으로 `config`, `types`, `logic`, `caller`로 구분합니다.
3. **파일별 diff 표시 및 심볼 정보 준비** (`symbolGraph.ts`, `blastRadius.ts`)
   파일별 diff를 먼저 표시하고, 서버는 기능별 분류에 쓸 심볼 관계를 추출합니다. 기존 댓글과 외부 호출부는 백그라운드에서 가져옵니다.
4. **기능 단위 그룹핑** (`aiGrouper.ts`)
   - **AI CLI 사용 시 (`agy`, `claude`, `codex`, `gemini`)**: 간결한 파일 목록과 변경 구간 미리보기를 넘겨 아래 구조를 받습니다.
     - `groups`: 기능 제목과 1~2줄 요약
     - `fileMap`: 단일 기능 파일의 기본 매핑 그룹
     - `hunkOverrides`: `types.ts`, `server.ts`, `App.tsx`, 다국어 JSON처럼 여러 기능이 섞인 공용 파일을 변경 구간 단위로 쪼개는 오버라이드
     - `symbolNotes`: 주요 변경 심볼의 짧은 설명
   - **AI 미사용 또는 실패 시 (`--ai none`, 오프라인)**: 로컬 규칙 기반 분류로 자동 폴백합니다.
5. **100% 매핑 검증** (`enforceCompleteMapping`)
   기능별 보기를 활성화하기 전에 모든 변경 구간이 정확히 하나의 그룹에 속했는지 검사합니다. 누락된 구간은 기능 그룹이나 노이즈 영역에 배정하고, 테스트 미포함이나 공개 시그니처 변경 같은 규칙 기반 위험 신호를 그룹별로 표시합니다.
6. **브라우저 리뷰**
   React 뷰어가 HTTP로 세션을 불러오고 재분석 중 진행 상태를 실시간으로 표시합니다. 기준점 대비 새 변경만 보기(Delta), 인라인 코멘트 초안 작성, 리뷰 제출 및 머지를 한 화면에서 처리할 수 있습니다.

### AI 연동과 로컬 데이터

웹 서버는 `127.0.0.1`에서만 열립니다. AI 분석을 켜면 diff 일부와 PR 문맥을 선택한 AI CLI(`agy`, `claude`, `gemini`, `codex`)에 전달하며, 해당 CLI가 설정된 서비스로 프롬프트를 보낼 수 있습니다. 한 번만 끄려면 `--ai none`으로 실행하고, 이후 기본값으로 끄려면 **설정**에서 **규칙 기반 로컬 분류만 사용**을 선택하세요.

- **분석 캐시 및 리뷰 기준점:** `~/.cache/pr-chapter/`
- **AI 및 캐시 기본 설정:** `~/.config/pr-chapter/settings.json`
- **코멘트 초안 및 화면 설정:** 브라우저 `localStorage`

캐시를 켠 상태에서 다시 분석하면 같은 PR 또는 로컬 diff, 엔진, 언어에 해당하는 기존 결과를 교체합니다. PR의 후속 커밋에서 추가되거나 수정된 구간이 **35개 이하**이고 노이즈를 제외한 전체 변경 구간의 **55% 이하**이면, **증분 재분석**으로 기존 그룹의 배정을 재사용하고 기존 그룹 요약과 새로 바뀐 구간만 AI CLI에 보냅니다. 변경 폭이 크거나 전체 재분석을 요청하면 전체 분석을 실행합니다.

실제 저장소 PR #3(`codex` CLI, 기존 변경 구간 42개 + 신규 3개) 기준 비교 측정 결과입니다.

| 항목 | 전체 분석 | 증분 분석 | 변화 |
| --- | --- | --- | --- |
| 입력 프롬프트 | 182.7 KB | 2.3 KB | **-99%** |
| 응답 출력 | 5.9 KB | 0.9 KB | **-84%** |
| 소요 시간 | 37.6초 | 10.4초 | **3.6배 빠름 (-72%)** |
| 새 변경 구간 배정 | 3/3 정확 | 3/3 정확 | 동일 |

분석 파일은 저장 시점부터 기본 **7일** 뒤 만료되며 **설정 → 분석 캐시 보관 기간**에서 1일, 7일, 14일, 30일 중 선택할 수 있습니다. 만료 파일은 조회 시, 서버 시작 시, 설정 저장 시, 실행 중 1시간마다 정리됩니다. 로컬 저장소당 최대 **50개**까지 보관하고, GitHub에서 머지를 확인한 PR의 캐시는 자동 삭제합니다.

## 개발

저장소 루트에서 터미널 두 개를 열고 각각 실행합니다.

```sh
npm run dev:cli
npm run dev:web
```

`http://localhost:5173`을 열면 Vite가 `/api` 요청을 `127.0.0.1:4174` 로컬 서버로 전달합니다.

```sh
npm test
npm run typecheck
npm run build
```

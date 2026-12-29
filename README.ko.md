# pr-chapter

[English](README.md) · 한국어

GitHub PR과 로컬 Git 변경 내역을 브라우저에서 리뷰하는 도구입니다. 파일 여러 개에 걸친 변경도 기능별로 이어서 볼 수 있도록 diff 블록을 묶고, 관련 테스트와 포매팅 같은 기계적 변경은 별도 영역에 표시합니다. 리뷰 중 언제든 원본 diff를 확인할 수 있습니다.

## 빠른 시작

Node.js 22 이상과 npm, Git이 필요합니다. 아래 빌드 명령은 POSIX 셸에서 실행합니다.

```sh
git clone https://github.com/OseungKwon/pr-chapter.git
cd pr-chapter
npm ci
npm run build
npm run start:demo
```

`http://127.0.0.1:4173`에서 샘플 PR이 열립니다. 저장소나 AI CLI를 연결하기 전에 데모를 둘러볼 수 있습니다. 포트를 바꾸고 브라우저를 직접 열려면 `npm run start:demo -- --port 4180 --no-open`으로 실행합니다.

## 변경 내역 리뷰하기

pr-chapter를 내려받은 디렉터리에서 빌드된 CLI 경로를 변수에 담고, 리뷰할 저장소로 이동합니다.

```sh
viewer="$PWD/dist/cli/index.js"
cd /path/to/your/repo

node "$viewer" --ai none                  # 로컬 변경을 규칙 기반으로 분석
node "$viewer" --staged --ai none         # 스테이징된 변경만 리뷰
node "$viewer" --base main --head HEAD --ai none
```

GitHub PR을 리뷰하려면 [GitHub CLI](https://cli.github.com/)를 설치하고 `gh auth login`으로 로그인합니다. 대상 저장소에서 `node "$viewer" --pr 42`에 PR 번호를 넣거나 전체 PR URL을 넘깁니다. 뷰어에서도 PR을 전환할 수 있습니다. CI 체크 조회, 리뷰 제출, 머지는 현재 활성화된 `gh` 계정의 권한으로 실행됩니다.

뷰어를 연 뒤 로그인했다면 **설정 → GitHub 계정 → 새로고침**을 눌러 계정 상태를 다시 확인합니다.

화면은 브라우저의 선호 언어 중 지원하는 언어를 따르며, 해당 언어가 없으면 영어로 표시됩니다. **설정 → 언어**에서 **브라우저 언어 사용**, **English**, **한국어**를 선택할 수 있습니다. 선택한 언어는 즉시 적용되고 브라우저에 저장됩니다.
뷰어에서 다시 분석하면 선택한 언어로 기능 그룹 제목과 요약, 심볼 설명을 생성합니다. 한국어와 영어 분석 결과는 별도의 캐시에 저장됩니다.

## 동작 방식

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture.ko-dark.png">
  <img src="docs/architecture.ko.png" alt="React 뷰어가 로컬 Node.js 서버에 연결됩니다. 서버는 Git에서 diff를 읽고 GitHub CLI로 PR을 연동하며 필요하면 AI CLI를 호출합니다.">
</picture>

[별도로 열어볼 수 있는 구조도 HTML](docs/architecture.html)

1. **diff를 가져옵니다.** Node.js CLI가 Git에서 로컬 변경을 읽거나 `gh`로 PR의 diff와 메타데이터를 가져옵니다.
2. **변경 블록을 분석합니다.** 서버가 diff를 블록으로 나누고 심볼과 호출 관계를 찾은 뒤 테스트와 기계적 변경을 분리합니다. 이전 분석이 캐시에 있으면 재사용합니다.
3. **기능별로 묶고 검증합니다.** 지원하는 AI CLI로 기능별 분류와 짧은 요약을 만들 수 있습니다. AI를 끄거나 실행에 실패하면 로컬 규칙으로 분류하고, 모든 diff 블록이 그룹에 배정됐는지 검증합니다.
4. **브라우저에서 리뷰합니다.** React 뷰어가 로컬 서버에서 HTTP로 리뷰 세션을 불러오고, 재분석 중에는 진행 상태를 실시간으로 표시합니다. 기능별 또는 파일별로 diff를 살피고 인라인 코멘트를 작성하거나, 기준점을 남겨 이후 변경만 확인할 수 있습니다.

### AI 연동과 로컬 데이터

웹 서버는 `127.0.0.1`에서 실행됩니다. AI 분석을 켜면 pr-chapter가 diff 일부와 PR 문맥을 선택한 AI CLI(`agy`, `claude`, `gemini`, `codex`)에 넘깁니다. AI CLI는 설정된 서비스로 프롬프트를 전송할 수 있습니다. 새 세션에서 AI를 끄려면 `--ai none`으로 실행하고, 뷰어에서 이후 분석의 기본값을 바꾸려면 설정에서 **규칙 기반 로컬 분류만 사용**을 선택합니다.

분석 결과와 리뷰 기준점은 `~/.cache/pr-chapter/`에 저장됩니다. AI와 캐시 기본 설정은 `~/.config/pr-chapter/settings.json`에, 코멘트 초안과 화면 설정은 브라우저에 저장됩니다.
캐시를 켠 상태에서 직접 다시 분석하면 같은 PR 또는 로컬 diff, 엔진, 언어에 해당하는 캐시를 새 결과로 교체합니다. 분석 캐시는 저장 시점부터 기본 7일 뒤 만료되며, **설정 → 분석 캐시 보관 기간**에서 1일, 7일, 14일, 30일 중 고를 수 있습니다. 캐시 조회, 서버 시작, 설정 저장 시 만료된 파일을 정리하고 서버가 실행 중이면 한 시간마다 추가로 정리합니다. 로컬 저장소마다 분석 파일을 최대 50개 보관하며, GitHub에서 머지를 확인한 PR의 분석 캐시도 정리합니다.

## 개발

pr-chapter를 내려받은 디렉터리에서 터미널을 두 개 열고 각각 실행합니다.

```sh
npm run dev:cli
npm run dev:web
```

`http://localhost:5173`을 엽니다. Vite는 `/api` 요청을 `127.0.0.1:4174`의 데모 서버로 전달합니다.

```sh
npm test
npm run typecheck
npm run build
```

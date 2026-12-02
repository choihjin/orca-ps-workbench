# PS Workbench 탭 기준 화면 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 커리큘럼 대신 열어 둔 백준 탭의 문제로 [풀기]·[예제 가져오기]·[실행]을 하는 새 화면과 실행 단축키를 만든다.

**Architecture:** 기존 경계 모듈(파일·git·CLI·실행·비교)은 그대로 두고, "지금 문제"를 정하는 순수 함수(`tabs.ts`)와 티어(`tier.ts`)를 더한다. `service.ts`는 탭에서 정한 문제를 기준으로 다시 짜고, `panel.tsx`는 새 화면으로 바꾼다. 커리큘럼 코드는 지운다.

**Tech Stack:** TypeScript(빌드 없음), Orca plugin API, `orca` CLI, `g++-16`. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-25-ps-workbench-tab-design.md` (승인됨), 바뀌지 않은 부분은 `2026-11-25-ps-workbench-curriculum-design.md`.

## Global Constraints

- 커밋·푸시·`pnpm install`·`orca plugin dev load`는 사용자 지시 때만. 시작할 때 플러그인은 내려 둠. 기존 코드 백업: `.superpowers/sdd/backup/src-curriculum-version.tgz`
- 작성자의 풀이 저장소는 읽지도 쓰지도 않는다. 백준 페이지도 읽지 않는다(사용자 확인 때만 플러그인이 읽음)
- 네트워크 코드 없음(`no-network.test.ts`). 페이지 읽기는 상수 식 두 개(`TIER_EXPRESSION`, `FETCH_EXPRESSION`)뿐이고 [풀기](새 파일을 `백준/`에 만들 때)와 [예제 가져오기]에서만
- 권한은 `workspace:read`, `workspace:write`, `storage:own` 그대로
- 쓰기는 배타적 생성만. 커리큘럼 파일을 쓰는 코드는 없앤다
- 제한 값(5초·100초·30초·1 MiB·8 KiB·20쌍·64 KiB)과 경로 규칙은 그대로
- 문구는 한국어, "틀림" 대신 "다름". 단축키 `Mod+Alt+Enter`, 명령 `ps.run`
- 시험은 시간 제한을 두고 돌린다(끝나지 않는 대기 금지). 안전과 관련된 줄은 망가뜨려 시험이 잡는지 확인한다

## Review Focus

1. 화면은 A인데 누른 순간 탭이 B면 아무 일도 하지 않는다(파일 생성·읽기·실행 모두) → Task 3 `a press for another problem than the tab's changes nothing`
2. 단추를 누르지 않으면 페이지를 읽지 않는다: 5초 확인, 단축키, 기존 파일 열기 → Task 3 `only new files and fetch read the page`
3. 제출·채점 현황 탭에 있거나 탭을 닫아도 마지막 문제로 다시 실행된다 → Task 2 `resolveProblem falls back to the last problem`
4. 티어가 없거나 서로 다르면 틀린 등급 폴더를 만들지 않는다 → Task 1·3 `tier` 시험
5. 패널이 안 보이면 확인을 멈추고, 긴 작업 중 확인이 결과를 덮지 않는다 → Task 5 `polls only while visible`, `a poll does not replace a result`

---

### Task 1: 이름 변환표와 티어

**Files:** Modify `src/naming.ts`, `src/naming.test.ts`; Create `src/tier.ts`, `src/tier.test.ts`; Modify `src/samples.ts`, `src/samples.test.ts`

**Interfaces:** Produces:
```ts
// tier.ts
export function tierOf(level: number | null): Tier | null     // 1..30 → Bronze…Ruby, 그 밖 null
export function levelName(level: number | null): string | null // 8 → 'Silver III'
// samples.ts
export const TIER_EXPRESSION: string
export const FETCH_EXPRESSION: string                          // { samples, tier }
export function parseLevel(raw: string): number | null         // 1..30 정수만
export function parseFetched(raw: string): { ok: true; pairs: SamplePair[]; level: number | null } | { ok: false; reason: string }
```
`toHubName`은 BaekjoonHub 표(`! % & ( ) * + , - . / : ; < = > ? @ [ \ ] ^ _ \` { | } ~` → 전각, 공백 → U+2005)를 쓴다.

- [ ] **Step 1: 실패하는 시험** — `toHubName('a:b*[c]~_$#')` = `'a：b＊［c］～＿$#'`, 기존 시험 유지; `tierOf`: 1,5→Bronze 6,10→Silver 11,15→Gold 16,20→Platinum 21,25→Diamond 26,30→Ruby, 0·31·1.5·null → null; `levelName(8)`=`'Silver III'`, `(1)`=`'Bronze V'`, `(30)`=`'Ruby I'`; 식을 가짜 `document`로 실행: span 하나 `solvedac-tier-name-8` → 8, 서로 다른 둘 → null, 같은 둘 → 8, 없음 → null, `solvedac-tier-name-80` → null; `FETCH_EXPRESSION`은 예제 칸과 티어만 묻고 `innerHTML|outerHTML|body|cookie|fetch`가 없음; `parseFetched`의 예제 검사는 기존 규칙과 같음
- [ ] **Step 2~5** 실패 확인 → 구현 → 통과 → 보고(커밋 없음)

### Task 2: 지금 문제 정하기

**Files:** Modify `src/tabs.ts`, `src/tabs.test.ts`, `src/orca-cli.ts`(탭에 `title`)

**Interfaces:** Produces:
```ts
export type Tab = { pageId: string; url: string; title: string; loaded: boolean; active: boolean }
export type Last = { id: string; title: string | null }
export type Resolved =
  | { kind: 'problem'; id: string; title: string | null; tab: Tab | null; from: 'active' | 'last-tab' | 'only' | 'last' }
  | { kind: 'several' } | { kind: 'none' }
export function titleOf(tab: Tab): string | null                       // '^(\d+)번: (.+)$', 번호가 주소와 같을 때
export function resolveProblem(tabs: readonly Tab[], last: Last | null): Resolved
export function matchProblemTab(tabs: readonly Tab[], id: string): Tab | null   // 그대로
```
- [ ] **Step 1: 실패하는 시험** — 설계 4절 ①~⑥ 순서 각각; `resolveProblem falls back to the last problem`(제출 탭만 열림 → last, 제목 유지); 활성 탭이 백준이 아님 + 문제 탭 둘 + last 없음 → several; 제목 번호가 주소와 다르면 null; 제목 앞뒤 공백 제거; 같은 문제 탭 둘이면 loaded·active 우선
- [ ] **Step 2~5**

### Task 3: 서비스

**Files:** Rewrite `src/service.ts`, `src/service.test.ts`; Modify `src/protocol.ts`, `src/solve.ts`(없음), `src/workspace-files.ts`·시험(커리큘럼 함수 제거), Delete `src/curriculum.ts`, `src/curriculum.test.ts`

**Interfaces:** Produces:
```ts
export type ProblemView = { id: string; title: string | null; level: number | null }
export type PanelView = { root: string; problem: ProblemView | null; hint: 'none' | 'several' | 'cli' | null
  source: SourceView | null; samples: SampleView[]; issue: string | null; run: RunView | null }
export type Service = {
  current(): Promise<Result<PanelView>>
  solve(root, id, tier: TierChoice | null, file: string | null): Promise<Result<SolveValue>>
  fetchSamples(root, id): Promise<Result<FetchValue>>
  pasteSample(root, id, input, output): Promise<Result<PasteValue>>
  run(root, id, signal): Promise<Result<RunView>>
  runShortcut(): Promise<string>
  stop(): void
  idle(): Promise<void>
}
```
`FailureCode`에 `no-folder`, `problem-changed`, `no-title`을 더하고 `no-curriculum`, `changed`를 뺀다. 저장 키: `last:<root>`(JSON), `level:<id>`, `file:<root>:<id>`.

- [ ] **Step 1: 실패하는 시험** — `current` 여섯 상황과 `hint`, CLI 실패 시 마지막 문제 + `hint:'cli'`; `a press for another problem than the tab's changes nothing`(solve·fetch·paste·run 모두 `problem-changed`, 파일·eval·실행 0); `only new files and fetch read the page`(current·기존 파일 solve·run·runShortcut에서 eval 0, 새 파일 solve는 `TIER_EXPRESSION` 한 번); 새 파일: 티어 8 → `백준/Silver/…`, 티어 null → `tier-required`, 고른 등급 사용, `unknown` → 복습, 제목 없음 → `no-title`, 쓸 수 없는 제목 → 복습; 커밋된 문제·복습 파일·만들다 만 폴더 규칙 유지; CLI 실패 중 `run`·기존 파일 `solve`는 되고 `fetch`·새 파일은 `cli`; fetch가 예제와 level을 저장; `runShortcut` 요약 문구, CLI 실패·문제 없음 이유, 이미 실행 중; 마지막 실행이 `current().run`에 들어감; 이전 리뷰 시험(작업 공간 이동, idle, post 실패, 저장 실패, 읽기 실패 문제) 유지
- [ ] **Step 2~5**

### Task 4: 워커와 매니페스트

**Files:** Modify `src/worker.ts`, `src/worker.test.ts`, `orca-plugin.json`

매니페스트: `contributes.commands` `[{ id: 'ps.run', title: 'PS Workbench: 예제 실행', when: 'workspace' }]`, `contributes.keybindings` `[{ command: 'ps.run', key: 'Mod+Alt+Enter', when: 'workspace' }]`, 설명 문구에서 커리큘럼 제거. 워커: `tab.current` 등 요청 검증, `orca.commands.register('ps.run', () => service.runShortcut())`.

- [ ] **Step 1: 실패하는 시험** — 시작할 때 프로세스 0, 모든 요청의 나쁜 입력, `tab.current`가 `tab list --worktree path:<root>`만 부름, 명령이 한 줄을 돌려줌, `deactivate` 대기
- [ ] **Step 2~5** (`orca plugin validate`, `test`)

### Task 5: 패널

**Files:** Rewrite `src/panel.tsx`, `src/panel.test.tsx`, `src/panel.check.ts`

화면은 설계 4절과 승인된 시안. 큰 단추는 `Box grow` 안 `Stack align="stretch"`로 폭을 맞춘다. 샘플 줄은 `예제 n`/`내 예제 n`, 결과 없으면 "대기".

- [ ] **Step 1: 실패하는 시험** — 상황별 큰 단추(풀기/예제 가져오기/실행/중지)와 아이콘; 탭 없음·여럿·CLI 실패 문구; 티어 배지는 level이 있을 때만; `tier-required` 뒤 Select가 나오고 고르면 다시 보냄; `polls only while visible`(5초, `mock.timers`); `a poll does not replace a result`(진행 중 확인 안 함, 늦은 답 무시); 통과 수와 진행 막대, 다름의 기대·실제, 컴파일 오류, 오래된 결과; 다른 문제의 알림·결과 안 보임; 완료·커리큘럼 문구 없음; 이전 리뷰 시험 유지
- [ ] **Step 2~5** (`orca plugin check`)

### Task 6: 문서와 마지막 확인

- [ ] README 두 개를 새 동작으로(커리큘럼 제거, 티어 읽기, 단축키, 한계), `docs/PLAN.ko.md` 상태 줄
- [ ] `orca plugin test`·`check`·`validate`, 타입 검사(orca-docker의 `tsc` 읽기만)
- [ ] 안전 줄 망가뜨리기 확인(문제 바뀜 거절, 페이지 읽기 조건, 티어 유일성, 경로, 보이지 않을 때 확인)
- [ ] 새 검토자 최종 검토 → 고침
- [ ] 사용자 승인 뒤 `dev load`, 단축키 확인과 골랜디 문제 하나

# PS Workbench 커리큘럼·예제 실행 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Orca 패널에서 `커리큘럼.md`의 다음 문제를 고르고, 파일을 만들어 열고, 열어 둔 백준 탭에서 예제를 가져와 로컬에서 돌려 본다.

**Architecture:** trusted worker 하나와 components 패널 하나. 커리큘럼 해석·이름 변환·비교·경로 결정은 순수 함수로 두고, 파일·git·orca CLI·프로세스는 얇은 경계 모듈로 나눠 주입한다. `service.ts`가 이들을 묶고 `worker.ts`는 요청 검증과 등록만 한다.

**Tech Stack:** TypeScript(빌드 없음), Orca plugin API(`workspace.readContext`, `workspace.list`, `editor.open`), `orca/testing`(node:test), `orca` CLI, `g++-16`. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-25-ps-workbench-curriculum-design.md` (승인됨 2026-11-25). 값이 어긋나면 이 문서가 우선한다.

## Global Constraints

- 커밋·푸시·`orca plugin dev load`·`pnpm install`은 **사용자가 지시할 때만**. 각 태스크는 커밋 대신 바뀐 파일과 테스트 출력을 보고하고 끝난다. 커밋 메시지에 AI 기여자 문구를 넣지 않는다.
- 저장소 밖 파일을 만들거나 고치지 않는다. 예외: 테스트와 Task 1이 쓰는 `os.tmpdir()`·세션 스크래치 폴더. 작성자의 풀이 저장소는 읽지도 쓰지도 않는다(Task 12의 사용자 확인 때만 플러그인이 씀).
- 플러그인은 네트워크 요청을 하지 않는다. 페이지는 `samples.fetch`에서 상수 식으로만 읽는다. `terminal`·네트워크 권한을 넣지 않는다.
- `orca-plugin.json`: `manifestVersion` 2, `execution: "trusted-worker"`, `id` `ps-workbench`, `pluginApi` 1, `engines.orca` `>=1.4.255`, `main` `src/worker.ts`. capabilities는 정확히 `workspace:read`, `workspace:write`, `storage:own`.
- 값: 예제당 5초, 전체 100초, 컴파일 30초, stdout 1 MiB(1_048_576), stderr 8 KiB, 예제 최대 20쌍·한 칸 64 KiB, 번호 `^[0-9]{1,6}$`.
- 컴파일 인자는 `-std=c++17 -O2 -Wall <소스> -o <임시>/a.out` 고정, 셸을 쓰지 않는다. 자식 프로세스는 `detached: true`로 그룹을 만들고 `process.kill(-pid, 'SIGKILL')`로 죽인다.
- 쓰기는 배타적 생성(`wx`)만. 덮어쓰기·삭제 코드를 쓰지 않는다(예외: `커리큘럼.md`의 검증된 한 글자 바꾸기).
- 화면 문구는 한국어. "틀림"을 쓰지 않고 "다름"을 쓴다.
- TypeScript: `noUncheckedIndexedAccess`, `erasableSyntaxOnly`. 모듈 로드와 `activate`는 외부 프로세스를 실행하지 않는다.
- 테스트: `orca plugin test .`(node_modules 없이 동작). 타입 검사 `tsc`는 `pnpm install` 뒤에만. `orca plugin check`는 패널과 워커 코드를 실행하므로 Task 11에서 처음 돌린다.

## Review Focus

1. 사용자가 `커리큘럼.md`를 고치는 중 [완료]를 누르면 사용자의 줄을 잃지 않는다 → Task 6 `writeCurriculumAtomic reports changed and keeps the disk content`.
2. [풀기]를 빠르게 두 번 누르면 두 번째는 기존 파일을 열고 내용을 바꾸지 않는다 → Task 6 `two concurrent createExclusive calls`.
3. 무한 루프·무한 출력 프로그램이 자식을 더 만들어도 전부 죽고 임시 폴더가 지워진다 → Task 8 `timeout kills grandchildren`.
4. 탭 주소가 `acmicpc.net`/`www.`, 끝 `/`, `?` `#`을 포함하거나 제출 페이지일 때 → Task 5 `matchProblemTab`.
5. 예제 끝 공백·CRLF·빈 출력·마지막 줄바꿈 차이로 통과가 "다름"이 되지 않는다 → Task 5 `compareOutput`.

## File Structure

| 파일 | 책임 |
|---|---|
| `src/protocol.ts` | 패널↔워커 요청·응답·이벤트 타입 |
| `src/curriculum.ts` | 커리큘럼 해석, 체크 줄 바꾸기 (순수) |
| `src/naming.ts` | 이름 변환, 경로 만들기 (순수) |
| `src/solve.ts` | 어떤 파일을 열거나 만들지 결정 (순수) |
| `src/compare.ts` / `src/samples.ts` / `src/tabs.ts` | 출력 비교 / 예제 검사와 저장 계획 / 탭 고르기 (순수) |
| `src/workspace-files.ts` | 안전한 경로, 배타적 쓰기, 커리큘럼 파일, 예제 목록 |
| `src/git.ts` / `src/orca-cli.ts` | `git ls-tree` / `orca tab list`·`eval` |
| `src/runner.ts` | 컴파일·실행·제한 |
| `src/service.ts` | 위를 묶는 기능 |
| `src/worker.ts` / `src/panel.tsx` / `src/panel.check.ts` | 등록 / 화면 / 화면 시나리오 |

---

### Task 1: 첫 관문 (사용자 승인 필요, 저장소에 코드 없음)

**Files:** 만들지 않음. 시험용 플러그인은 세션 스크래치 폴더 `gate/`. 결과는 이 문서 끝 "관문 결과"에 적는다.

**Interfaces:** Produces: `editor.open`의 `path` 형식(상대/절대), `workspace.readContext().workspaceId`가 `workspace.list`의 `id`인지, 워커에서 CLI 실행 가능 여부.

- [ ] **Step 1: 사용자에게 승인받기** — 대상 폴더 경로, 명령 `orca plugin dev load <gate> --approve <지문>`, 끝나면 `dev unload`. 승인 없으면 여기서 멈춘다.
- [ ] **Step 2: 시험용 플러그인** — `trusted-worker`, 권한 `workspace:read`, `workspace:write`, 패널 하나. 워커 핸들러 `probe.context`(readContext와 포커스된 행의 `id`·`path`·`hostId`), `probe.eval`(`tab list`와 `eval`을 `execFile`로), `probe.open`(`editor.open`을 `README.md`의 상대·절대 경로로 각각).
- [ ] **Step 3: 실행** — 사용자가 `orca-ps`에 포커스한 상태에서 `orca plugin dev request <gate> probe.context|probe.eval|probe.open`. 탭은 example.com 하나(`orca tab create`)를 열고 끝나면 닫는다.
  Expected: 세 가지 모두 값이 나오고, `probe.eval`은 `["Example Domain"]`, `probe.open`은 탭이 보임.
- [ ] **Step 4: 결과 적기** — "관문 결과"에 실제 출력을 적는다. `eval` 실패 → Task 9의 `samples.fetch`는 `cli` 오류만 돌려주게 하고 사용자에게 보고. `editor.open` 실패 → `solve.start`는 경로만 돌려준다.
- [ ] **Step 5: 치우기** — `orca plugin dev unload <gate>`, 연 탭 닫기.

### Task 2: 뼈대

**Files:** Modify: `orca-plugin.json`, `package.json`(바꿀 것 없음), `tsconfig.json`; Create: `src/protocol.ts`(내용 교체), `src/no-network.test.ts`; Replace: `src/worker.ts`, `src/panel.tsx`, `src/panel.check.ts`; Delete: `src/panel.test.tsx`, `src/worker.test.ts`(템플릿)

**Interfaces:** Produces:

```ts
export type Tier = 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Diamond' | 'Ruby'
export type TierChoice = Tier | 'unknown'
export type FailureCode = 'no-workspace' | 'no-curriculum' | 'no-git' | 'bad-input' | 'path' | 'changed' | 'tier-required'
  | 'choose-file' | 'no-tab' | 'cli' | 'bad-samples' | 'conflict' | 'no-samples' | 'no-source' | 'compile' | 'no-compiler' | 'busy' | 'failed'
export type Result<T> = { ok: true; value: T } | { ok: false; code: FailureCode; message: string; detail?: string }
export type ItemView = { id: string; title: string; review: boolean; done: boolean; unit: string; line: string }
export type UnitView = { unit: string; done: number; total: number }
export type SourceView = { path: string | null; exists: boolean; savedAt: number | null; needsTier: boolean; choices: string[] }
export type SampleView = { name: string; hasOutput: boolean }
export type CurriculumView = { root: string; selectedId: string | null; done: number; total: number; units: UnitView[]
  items: ItemView[]; skipped: number; source: SourceView | null; samples: SampleView[] }
export type SampleResultView = { name: string; status: 'pass' | 'diff' | 'timeout' | 'runtime' | 'output-limit' | 'skipped'
  line?: number; expected?: string; actual?: string; exitCode?: number | null; signal?: string | null; stderr: string }
export type RunView = { running: boolean; message?: string; results: SampleResultView[] }
declare module 'orca' {
  interface PluginRequests {
    'curriculum.read': { input: { id?: string }; output: Result<CurriculumView> }
    'curriculum.toggle': { input: { id: string; line: string; done: boolean }; output: Result<CurriculumView> }
    'solve.start': { input: { id: string; tier?: TierChoice; file?: string }; output: Result<{ path: string; created: boolean; view: CurriculumView }> }
    'samples.fetch': { input: { id: string }; output: Result<{ saved: string[]; same: string[]; view: CurriculumView }> }
    'samples.save': { input: { id: string; input: string; output: string }; output: Result<{ saved: string[]; view: CurriculumView }> }
    'run.start': { input: { id: string }; output: Result<RunView> }
    'run.stop': { output: Result<null> }
  }
  interface PluginPanelEvents { 'run.update': RunView }
}
```

- [ ] **Step 1: 실패하는 테스트** `src/no-network.test.ts`: `import.meta.url`의 폴더에서 `.ts/.tsx`(자신 제외)를 읽어 `/\bfetch\s*\(/`, `/node:https?\b/`, `/node:net\b/`, `/\bWebSocket\b/`, `/XMLHttpRequest/`가 없음을 확인하고, 파일이 4개 이상 읽혔는지 `assert.ok(files.length >= 4)`(검사 대상이 비어 통과하는 것을 막음).
- [ ] **Step 2: 실패 확인** — 임시로 `src/tmp.ts`에 `fetch('x')`를 넣고 `orca plugin test .` → Expected: FAIL `src/tmp.ts`. 확인 뒤 `tmp.ts`를 지우면 PASS.
- [ ] **Step 3: 구현** — 매니페스트 권한·`engines`·설명("커리큘럼 문제를 골라 풀이 파일을 만들고 예제를 로컬에서 돌려 봅니다. 사이트에 접속하거나 제출하지 않습니다.")을 바꾸고, `worker.ts`는 빈 `activate`, `panel.tsx`는 `<EmptyState title="PS Workbench" />`, `panel.check.ts`는 `defineCheck({ empty: {} })`. `tsconfig.json`에 `target: ES2023`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, `skipLibCheck`, `include: ["src"]`.
- [ ] **Step 4: 확인** `orca plugin validate .` → ok, `orca plugin test .` → PASS, `orca plugin check .` → `rendered`.
- [ ] **Step 5: 보고** — 바뀐 파일 목록과 출력(커밋 없음).

### Task 3: 커리큘럼 해석과 한 줄 바꾸기

**Files:** Create `src/curriculum.ts`, `src/curriculum.test.ts`

**Interfaces:** Produces:

```ts
export const CURRICULUM_FILE = '커리큘럼.md'
export type CurriculumItem = { id: string; title: string; review: boolean; done: boolean; unit: string; line: string }
export type Curriculum = { items: CurriculumItem[]; skipped: number }
export function parseCurriculum(text: string): Curriculum
export function toggleLine(text: string, expectedLine: string, done: boolean): { ok: true; text: string } | { ok: false; reason: 'missing' | 'ambiguous' | 'already' }
export function progress(items: readonly CurriculumItem[]): { done: number; total: number; units: { unit: string; done: number; total: number }[] }
export function firstOpen(items: readonly CurriculumItem[]): CurriculumItem | null
```

`unit`은 `"## 제목 › ### 제목"`(없으면 `##`만). 줄 형식: `- [ |x] [번호 제목](https://www.acmicpc.net/problem/번호)` + 선택 ` (복습)`. 번호가 링크와 다르면 skipped. `line`은 `\r`을 뺀 원본 줄.

- [ ] **Step 1: 실패하는 테스트**

```ts
const T = '## A\n\n### 재귀·백트래킹\n- [ ] [15649 N과 M (1)](https://www.acmicpc.net/problem/15649) (복습)\n- [x] [14888 연산자 끼워넣기](https://www.acmicpc.net/problem/14888)\n- [ ] 메모\n## B\n- [ ] [1000 A+B](https://www.acmicpc.net/problem/1000)\n'
const c = parseCurriculum(T)
assert.deepEqual(c.items.map((i) => [i.id, i.title, i.review, i.done, i.unit]), [['15649','N과 M (1)',true,false,'A › 재귀·백트래킹'], ['14888','연산자 끼워넣기',false,true,'A › 재귀·백트래킹'], ['1000','A+B',false,false,'B']])
assert.equal(c.skipped, 1)
assert.equal(parseCurriculum('- [ ] [1000 x](https://www.acmicpc.net/problem/2)\n').skipped, 1)
assert.deepEqual(progress(c.items), { done: 1, total: 3, units: [{ unit: 'A › 재귀·백트래킹', done: 1, total: 2 }, { unit: 'B', done: 0, total: 1 }] })
assert.equal(firstOpen(c.items)?.id, '15649')
const r = toggleLine(T.replaceAll('\n', '\r\n'), c.items[0]!.line, true)
assert.ok(r.ok && r.text === T.replaceAll('\n', '\r\n').replace('- [ ] [15649', '- [x] [15649'))
assert.deepEqual(toggleLine(T, '- [ ] [9 x](https://www.acmicpc.net/problem/9)', true), { ok: false, reason: 'missing' })
const dup = T + c.items[0]!.line + '\n'
assert.deepEqual(toggleLine(dup, c.items[0]!.line, true), { ok: false, reason: 'ambiguous' })
assert.deepEqual(toggleLine(T, c.items[1]!.line, true), { ok: false, reason: 'already' })
```

- [ ] **Step 2: 실패 확인** `orca plugin test .` → FAIL(모듈 없음)
- [ ] **Step 3: 구현** (정규식 하나와 줄 단위 순회)
- [ ] **Step 4: 통과 확인** → PASS
- [ ] **Step 5: 보고**

### Task 4: 이름 변환과 풀기 결정

**Files:** Create `src/naming.ts`, `src/naming.test.ts`, `src/solve.ts`, `src/solve.test.ts`

**Interfaces:** Produces:

```ts
export const TIERS: readonly Tier[]
export function isProblemId(s: string): boolean
export function toHubName(title: string): string
export function isSafeName(name: string): boolean   // '' . .. / \ 제어문자 거절
export function reviewPath(id: string): string
export function newProblemPath(tier: Tier, id: string, title: string): string
export function folderSourcePath(folder: string, title: string): string   // <folder>/<toHubName(title)>.cc
export type SolveInput = { id: string; title: string; committed: boolean; reviewExists: boolean; folders: readonly string[]; codeFiles: readonly string[]; tier: TierChoice | null; file: string | null }
export type SolvePlan = { kind: 'open'; path: string } | { kind: 'create'; path: string } | { kind: 'needs-tier' } | { kind: 'choose'; choices: string[] }
export function decideSolve(i: SolveInput): SolvePlan
```

`toHubName`: 공백 → U+2005, `+ - ( ) , ? ! . /` → 전각(FF0B FF0D FF08 FF09 FF0C FF1F FF01 FF0E FF0F), 나머지 그대로. 폴더는 `<번호>.` + U+2005 + 이름.

- [ ] **Step 1: 실패하는 테스트**

```ts
assert.equal(toHubName('A+B - 3'), 'A＋B － 3')
assert.equal(toHubName('N과 M (1)'), 'N과 M （1）')
assert.equal(reviewPath('15649'), '복습/15649.cpp')
assert.equal(newProblemPath('Gold', '2252', '줄 세우기'), '백준/Gold/2252. 줄 세우기/줄 세우기.cc')
for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'a\u0007']) assert.equal(isSafeName(bad), false, bad)
assert.equal(isProblemId('123456'), true); assert.equal(isProblemId('1234567'), false); assert.equal(isProblemId('1a'), false)

const base = { id: '1000', title: 'A+B', committed: false, reviewExists: false, folders: [], codeFiles: [], tier: null, file: null } as SolveInput
assert.deepEqual(decideSolve({ ...base, committed: true }), { kind: 'create', path: '복습/1000.cpp' })
assert.deepEqual(decideSolve({ ...base, committed: true, reviewExists: true }), { kind: 'open', path: '복습/1000.cpp' })
assert.deepEqual(decideSolve({ ...base, reviewExists: true }), { kind: 'open', path: '복습/1000.cpp' })
assert.deepEqual(decideSolve({ ...base, folders: ['백준/Gold/1000. A＋B'], codeFiles: ['백준/Gold/1000. A＋B/A＋B.cc'] }), { kind: 'open', path: '백준/Gold/1000. A＋B/A＋B.cc' })
assert.deepEqual(decideSolve({ ...base, folders: ['백준/Gold/1000. A＋B'] }), { kind: 'create', path: '백준/Gold/1000. A＋B/A＋B.cc' })
assert.equal(decideSolve({ ...base, folders: ['백준/Gold/1000. A＋B'], codeFiles: ['x/a.cc', 'x/b.py'] }).kind, 'choose')
assert.deepEqual(decideSolve({ ...base, folders: ['f'], codeFiles: ['x/a.cc', 'x/b.py'], file: 'x/b.py' }), { kind: 'open', path: 'x/b.py' })
assert.deepEqual(decideSolve(base), { kind: 'needs-tier' })
assert.deepEqual(decideSolve({ ...base, tier: 'Gold' }), { kind: 'create', path: newProblemPath('Gold', '1000', 'A+B') })
assert.deepEqual(decideSolve({ ...base, tier: 'unknown' }), { kind: 'create', path: '복습/1000.cpp' })
```

- [ ] **Step 2: 실패 확인** / **Step 3: 구현**(설계 4절 [풀기] 순서 그대로) / **Step 4: 통과 확인** / **Step 5: 보고** — 각각 `orca plugin test .`로 확인

### Task 5: 출력 비교, 예제, 탭 고르기

**Files:** Create `src/compare.ts`, `src/samples.ts`, `src/tabs.ts`와 각 `.test.ts`

**Interfaces:** Produces:

```ts
export type CompareResult = { equal: true } | { equal: false; line: number; expected: string; actual: string }
export function compareOutput(expected: string, actual: string): CompareResult
export type SamplePair = { input: string; output: string }
export const SAMPLE_EXPRESSION: string
export function parseSamples(raw: string): { ok: true; pairs: SamplePair[] } | { ok: false; reason: string }
export type SampleFile = { name: string; content: string }   // '1.in', '1.out', 'u1.in' …
export function planFetched(existing: ReadonlyMap<string, string>, pairs: readonly SamplePair[]): { ok: true; writes: SampleFile[]; same: string[] } | { ok: false; reason: 'conflict' }
export function planPasted(existing: ReadonlyMap<string, string>, pair: SamplePair): { ok: true; writes: SampleFile[] }   // 다음 u 번호
export function sampleOrder(names: readonly string[]): string[]   // 확장자 뺀 이름, 1,2,… 다음 u1,u2,…
export type Tab = { pageId: string; url: string; loaded: boolean; active: boolean }
export function matchProblemTab(tabs: readonly Tab[], id: string): Tab | null
export function openProblemIds(tabs: readonly Tab[]): string[]
```

상수 식(문자열 그대로):

```js
JSON.stringify([...document.querySelectorAll('pre[id^="sample-input-"]')].map((e) => { const n = e.id.slice('sample-input-'.length); const o = document.querySelector('pre[id="sample-output-' + n + '"]'); return { n: Number(n), input: e.textContent, output: o === null ? null : o.textContent } }).sort((a, b) => a.n - b.n))
```

`compareOutput`: 줄을 `\r?\n`으로 나누고 줄 끝 공백을 지우고 끝의 빈 줄들을 지운 뒤 비교. 다르면 처음 다른 줄(1부터), 기대·실제는 200자에서 자르고 `…`. `parseSamples`: 배열, 1~20개, `n`이 정수, 입력·출력이 문자열이고 각각 UTF-8 65_536바이트 이하.

- [ ] **Step 1: 실패하는 테스트**

```ts
assert.deepEqual(compareOutput('1 2 \n3\n', '1 2\n3'), { equal: true })
assert.deepEqual(compareOutput('a\r\nb\r\n', 'a\nb\n\n'), { equal: true })
assert.deepEqual(compareOutput('', ''), { equal: true })
assert.deepEqual(compareOutput('1\n2\n', '1\n3\n'), { equal: false, line: 2, expected: '2', actual: '3' })
assert.equal((compareOutput('x'.repeat(300), 'y') as { expected: string }).expected.length, 201)
assert.equal(parseSamples('not json').ok, false)
assert.equal(parseSamples('[]').ok, false)
assert.equal(parseSamples(JSON.stringify([{ n: 1, input: 'a', output: null }])).ok, false)
assert.equal(parseSamples(JSON.stringify([{ n: 1, input: 'x'.repeat(65537), output: 'a' }])).ok, false)
assert.equal(parseSamples(JSON.stringify(Array.from({ length: 21 }, (_, i) => ({ n: i + 1, input: 'a', output: 'b' })))).ok, false)
const ok = parseSamples(JSON.stringify([{ n: 1, input: '1\n', output: '2\n' }])); assert.ok(ok.ok && ok.pairs.length === 1)
assert.deepEqual(planFetched(new Map(), [{ input: 'a', output: 'b' }]), { ok: true, writes: [{ name: '1.in', content: 'a' }, { name: '1.out', content: 'b' }], same: [] })
assert.equal(planFetched(new Map([['1.in', 'x']]), [{ input: 'a', output: 'b' }]).ok, false)
assert.deepEqual(planFetched(new Map([['1.in', 'a'], ['1.out', 'b']]), [{ input: 'a', output: 'b' }, { input: 'c', output: 'd' }]), { ok: true, writes: [{ name: '2.in', content: 'c' }, { name: '2.out', content: 'd' }], same: ['1.in', '1.out'] })
assert.deepEqual(planPasted(new Map([['u1.in', ''], ['1.in', '']]), { input: 'a', output: 'b' }).writes.map((w) => w.name), ['u2.in', 'u2.out'])
assert.deepEqual(sampleOrder(['u1', '2', '10', '1', 'u2']), ['1', '2', '10', 'u1', 'u2'])
const t = (url: string, o: Partial<Tab> = {}): Tab => ({ pageId: 'p', url, loaded: true, active: false, ...o })
assert.equal(matchProblemTab([t('https://acmicpc.net/problem/15649')], '15649')?.url, 'https://acmicpc.net/problem/15649')
assert.ok(matchProblemTab([t('https://www.acmicpc.net/problem/15649/?x=1#a')], '15649'))
for (const u of ['https://www.acmicpc.net/submit/15649', 'https://www.acmicpc.net/problem/156490', 'http://acmicpc.net/problem/15649', 'https://evil.net/problem/15649', 'https://acmicpc.net.evil.net/problem/15649']) assert.equal(matchProblemTab([t(u)], '15649'), null, u)
assert.equal(matchProblemTab([t('https://acmicpc.net/problem/15649', { loaded: false })], '15649'), null)
assert.equal(matchProblemTab([t('https://acmicpc.net/problem/1'), t('https://acmicpc.net/problem/1', { active: true, pageId: 'q' })], '1')?.pageId, 'q')
assert.deepEqual(openProblemIds([t('https://acmicpc.net/problem/1'), t('https://acmicpc.net/submit/2'), t('https://example.com/')]), ['1'])
// 식은 상수이고 예제 칸만 읽는다
const doc = { querySelectorAll: (s: string) => s === 'pre[id^="sample-input-"]' ? [{ id: 'sample-input-1', textContent: '1 2\n' }] : [], querySelector: (s: string) => s === 'pre[id="sample-output-1"]' ? { textContent: '3\n' } : null }
assert.equal(new Function('document', 'return ' + SAMPLE_EXPRESSION)(doc), JSON.stringify([{ n: 1, input: '1 2\n', output: '3\n' }]))
assert.equal(/innerHTML|outerHTML|body|cookie|fetch/.test(SAMPLE_EXPRESSION), false)
```

- [ ] **Step 2: 실패 확인** / **Step 3: 구현** / **Step 4: 통과 확인**(`orca plugin test .`) / **Step 5: 보고**

### Task 6: 작업 공간 파일 (경계)

**Files:** Create `src/workspace-files.ts`, `src/workspace-files.test.ts` (테스트는 `os.tmpdir()` 아래 임시 폴더, 끝나면 지움)

**Interfaces:** Produces:

```ts
export class PathRejected extends Error {}
export type WorkspaceFiles = {
  readCurriculum(root: string): Promise<string | null>
  writeCurriculumAtomic(root: string, previous: string, next: string): Promise<'ok' | 'changed'>
  createExclusive(root: string, rel: string, content: string): Promise<'created' | 'exists'>
  readText(root: string, rel: string): Promise<string | null>
  scanProblem(root: string, id: string): Promise<{ folders: string[]; codeFiles: string[]; reviewExists: boolean; savedAt(rel: string): Promise<number | null> }>
  listSamples(root: string, id: string): Promise<Map<string, string>>
  saveSamples(root: string, id: string, writes: readonly { name: string; content: string }[]): Promise<void>
  resolveSource(root: string, rel: string): Promise<string>   // 실행용 절대 경로, 검증 포함
}
export function createWorkspaceFiles(): WorkspaceFiles
```

규칙: 상대 경로 조각은 `복습/` 또는 `백준/` 아래만(커리큘럼은 `CURRICULUM_FILE` 하나만). 루트의 `realpath`로 시작하는지 확인하고, 존재하는 중간 조각이 심볼릭 링크면 `PathRejected`. 쓰기는 `wx`(예제는 `복습/예제/<번호>/`, 폴더는 조각마다 검사 후 `mkdir`). `writeCurriculumAtomic`은 같은 폴더 임시 파일에 쓴 뒤, 바꾸기 직전 디스크가 `previous`와 같을 때만 `rename`하고 다르면 임시 파일을 지우고 `'changed'`. `scanProblem`의 폴더 일치는 `^<id>\.`(번호 뒤 점)이고, 코드 파일은 `.cc .cpp .c .py`.

- [ ] **Step 1: 실패하는 테스트**
  - `createExclusive writes once and keeps existing content`: 두 번째 호출 → `'exists'`, 내용 그대로
  - `two concurrent createExclusive calls`: `Promise.all` 결과가 정확히 `['created','exists']` 하나씩, 내용은 먼저 쓴 것 그대로
  - `rejects paths outside the allowed folders`: `'../x.cpp'`, `'백준/../x.cpp'`, `'밖/x.cpp'`, `'커리큘럼.md'`(createExclusive로) → `PathRejected`
  - `rejects a symlinked folder`: `복습`을 바깥 폴더로 링크한 뒤 `createExclusive`·`resolveSource` → `PathRejected`
  - `writeCurriculumAtomic replaces only when the disk still matches`: 같으면 `'ok'`이고 내용이 `next`
  - `writeCurriculumAtomic reports changed and keeps the disk content`: `previous`를 다르게 주면 `'changed'`, 파일 내용 그대로, 폴더에 임시 파일 없음
  - `scanProblem finds folders and code files for the exact id`: `백준/Gold/1000. A/A.cc`, `백준/Gold/10000. B/B.cc`를 만들고 `'1000'` → 첫 번째 하나만, `.md`만 있는 폴더는 `codeFiles`가 빔
  - `samples round trip and refuse overwrite`: 같은 이름을 다시 `saveSamples` → 실패, 원래 내용 유지
  - `resolveSource accepts only .cpp .cc .c`: `복습/a.py`, `복습/a.sh` → `PathRejected`; `복습/a.cpp`는 절대 경로
- [ ] **Step 2: 실패 확인** / **Step 3: 구현** / **Step 4: 통과 확인** / **Step 5: 보고** (임시 폴더가 남지 않았는지 확인)

### Task 7: git과 orca CLI

**Files:** Create `src/git.ts`, `src/git.test.ts`, `src/orca-cli.ts`, `src/orca-cli.test.ts`

**Interfaces:** Produces:

```ts
export type ExecFile = (file: string, args: readonly string[], o: { timeoutMs: number; cwd?: string }) => Promise<{ code: number; stdout: string; stderr: string }>
export function nodeExecFile(): ExecFile   // execFile, 셸 없음, 시간 초과는 code 124
export function committedCodeExists(exec: ExecFile, root: string, id: string): Promise<boolean | null>   // null: git을 못 읽음
export class CliError extends Error { code: string }
export function resolveOrcaCliPath(env: Record<string, string | undefined>, exists: (p: string) => boolean): string
export type OrcaCli = { listTabs(root: string): Promise<Tab[]>; evaluate(pageId: string, expectUrl: string, expression: string): Promise<string> }
export function createOrcaCli(cliPath: string, exec: ExecFile): OrcaCli
```

`git`: `git -C <root> ls-tree -r -z --name-only HEAD -- 백준` (5초, `code !== 0`이면 null). 경로가 `백준/<등급>/<id>.<나머지>/<파일>`이고 확장자가 `.cc .cpp .c .py`면 true. `orca`: `tab list --worktree path:<root> --json`, `eval --page <id> --expect-url <url> --expression <식> --json`, 15초. `ok !== true`면 `CliError(error.code, error.message)`, JSON 아님·`result.tabs` 없음 → `cli_bad_reply`. CLI 경로: `ORCA_CLI_COMMAND`(있으면) → `/Applications/Orca.app/Contents/Resources/bin/orca`(있으면) → `orca`.

- [ ] **Step 1: 실패하는 테스트**
  - `committedCodeExists matches the exact id`: stdout `'백준/Gold/1000. A/A.cc\0백준/Gold/10000. B/B.cc\0'` → `'1000'` true, `'100'` false, `'20000'` false; `.md` 파일만 있으면 false; exec code 128 → null; 인자 배열이 정확히 `['-C', root, 'ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', '백준']`
  - `listTabs maps fields and drops bad rows`: `{ok:true,result:{tabs:[{browserPageId:'p',url:'u',loaded:true,active:false}, {url:'x'}]}}` → 첫 행만, 인자에 `--worktree`, `path:/root`
  - `evaluate returns the string result`: `{ok:true,result:{result:'[]',checkedUrl:'u'}}` → `'[]'`; 인자 순서에 `--expect-url`, 탭의 정확한 주소
  - `errors keep the cli code`: `{ok:false,error:{code:'browser_expected_url_mismatch',message:'m'}}` → `CliError`, code 그대로; JSON 아닌 출력 → `cli_bad_reply`
  - `resolveOrcaCliPath` 세 경우
- [ ] **Step 2: 실패 확인** / **Step 3: 구현** / **Step 4: 통과 확인** / **Step 5: 보고**

### Task 8: 컴파일·실행

**Files:** Create `src/runner.ts`, `src/runner.test.ts`

**Interfaces:** Produces:

```ts
export const LIMITS: { compileMs: 30_000; sampleMs: 5_000; totalMs: 100_000; stdoutBytes: 1_048_576; stderrBytes: 8_192 }
export type SpawnResult = { code: number | null; signal: string | null; timedOut: boolean; outputLimit: boolean; aborted: boolean; stdout: string; stderr: string }
export type Spawn = (file: string, args: readonly string[], o: { cwd: string; input: string; timeoutMs: number; stdoutBytes: number; stderrBytes: number; signal?: AbortSignal }) => Promise<SpawnResult>
export function nodeSpawn(): Spawn   // detached 그룹, env는 PATH·HOME·LANG만, EPIPE 무시
export function findCompiler(env: Record<string, string | undefined>, exists: (p: string) => boolean): string | null
export type SampleInput = { name: string; input: string; expected: string | null }
export type RunOutcome = { ok: true; results: SampleResultView[] } | { ok: false; code: 'compile' | 'no-compiler' | 'failed'; message: string }
export type Runner = { run(source: string, samples: readonly SampleInput[], signal: AbortSignal, onResult: (r: SampleResultView) => void): Promise<RunOutcome> }
export function createRunner(deps: { spawn: Spawn; findCompiler(): string | null; makeTempDir(): Promise<string>; removeDir(p: string): Promise<void>; now(): number }): Runner
```

`nodeSpawn`: 시간·출력 제한을 넘거나 `signal`이 중단되면 `process.kill(-pid,'SIGKILL')`, `close`에서 결과. `run`: 컴파일러 없음 → `no-compiler`(메시지에 찾은 위치 `/opt/homebrew/bin`, `/usr/local/bin`, `PATH`를 적음); 컴파일 실패 → `compile`(stderr 8 KiB); 예제는 순서대로, `expected`가 null이면 실행만 하고 `pass` 대신 `skipped`로 보고(출력 없음). 남은 시간(100초)이 없으면 `skipped`. 중단되면 `failed`. 성공·실패 모두 임시 폴더를 지운다. 상태: 종료 코드≠0 또는 신호 → `runtime`.

- [ ] **Step 1: 실패하는 테스트** (`nodeSpawn`은 `process.execPath`로 실제 프로세스를 쓴다)
  - `timeout kills grandchildren`: `node -e`가 자식 노드를 띄워 2초 뒤 임시 파일을 쓰게 하고 자신은 무한 루프, `timeoutMs: 500` → `timedOut === true`, 3초 뒤에도 파일이 없음
  - `output limit stops a flood`: 무한 출력, `stdoutBytes: 10_000` → `outputLimit === true`, 저장된 길이 ≤ 10_000
  - `unread stdin does not fail`: `node -e ""`에 1 MiB 입력 → `code === 0`
  - `abort kills the process`: 200ms 뒤 `AbortController.abort()` → `aborted === true`, 5초 안에 끝남
  - `environment is minimal`: 테스트가 `process.env.PS_SECRET = 'x'`를 두고 자식이 `process.env.PS_SECRET ?? 'none'`을 출력 → `'none'`
  - 가짜 `spawn`으로: `compile failure stops before running`(stderr 10 KiB → 메시지 8 KiB 이하), `statuses`(pass/diff/timeout/runtime/output-limit, diff는 `line`·`expected`·`actual`), `compile argv`(정확히 `['-std=c++17','-O2','-Wall', src, '-o', tmp+'/a.out']`), `time budget skips the rest`(`now`를 앞으로), `missing compiler`, `temp dir is removed on success, compile failure and abort`, `expected null is skipped`
  - `findCompiler order`: `/opt/homebrew/bin/g++-16` → `/usr/local/bin/g++-16` → `PATH`의 `g++-16` → null
  - 통합(컴파일러가 있을 때만, 없으면 `test.skip`): 실제 `g++-16`으로 두 수 더하기를 컴파일해 예제 2개 → 모두 `pass`, 하나를 틀린 기대값으로 → `diff` line 1
- [ ] **Step 2: 실패 확인** / **Step 3: 구현** / **Step 4: 통과 확인** / **Step 5: 보고**

### Task 9: 서비스

**Files:** Create `src/service.ts`, `src/service.test.ts`

**Interfaces:** Consumes: Task 3~8. Produces:

```ts
export type Focus = { workspaceId: string; root: string }
export type ServiceDeps = {
  focus(): Promise<Focus | null>
  files: WorkspaceFiles; committed(root: string, id: string): Promise<boolean | null>
  cli: OrcaCli; runner: Runner
  store: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> }
  openEditor(workspaceId: string, path: string): Promise<void>
  onRunUpdate(v: RunView): void
}
export type Service = {
  read(id?: string): Promise<Result<CurriculumView>>
  toggle(id: string, line: string, done: boolean): Promise<Result<CurriculumView>>
  solve(id: string, tier: TierChoice | null, file: string | null): Promise<Result<{ path: string; created: boolean; view: CurriculumView }>>
  fetchSamples(id: string): Promise<Result<{ saved: string[]; same: string[]; view: CurriculumView }>>
  pasteSample(id: string, input: string, output: string): Promise<Result<{ saved: string[]; view: CurriculumView }>>
  run(id: string, signal: AbortSignal): Promise<Result<RunView>>
  stop(): void
}
export function createService(d: ServiceDeps): Service
```

규칙: `focus()`가 null이거나 커리큘럼 또는 `백준`이 없으면 `no-workspace`/`no-curriculum`. 선택한 문제: 저장된 것이 미완료면 그것, 아니면 첫 미완료(`store` 키 `selected:<root>`). `source`: `solve`와 같은 결정으로 경로만(만들지 않음). `solve`: `committed`가 null이면 `no-git`이고 아무것도 만들지 않음; `needs-tier` → `tier-required`; `choose` → `choose-file`; 만든 뒤 `openEditor`, 실패해도 경로를 돌려줌. `fetchSamples`: 탭이 없으면 `no-tab`(열린 문제 번호를 `detail`에), `evaluate` 실패 → `cli`(주소 불일치 코드면 "탭이 바뀌었습니다"), `conflict`면 저장 없음. `run`: 이미 실행 중이면 `busy`, 예제가 없으면 `no-samples`, 소스가 없으면 `no-source`.

- [ ] **Step 1: 실패하는 테스트** (가짜 files·cli·runner·store; 커리큘럼은 Task 3의 `T`)
  - `read selects the stored open item, else the first open one`
  - `read reports no-curriculum and no-workspace`
  - `solve on a committed problem creates 복습/<id>.cpp once and opens it`, `solve never writes when git is unreadable`(`createExclusive` 호출 0), `solve needs a tier then creates the BaekjoonHub path`, `solve opens an existing file without writing`, `solve offers choices`
  - `fetch refuses when only another problem's tab is open`(`evaluate` 호출 0, `detail`에 그 번호), `fetch refuses an unloaded tab`, `fetch passes the tab's exact url and the constant expression`, `fetch on conflict saves nothing`, `fetch reports a changed page`
  - `paste saves u1`, `run is busy while running`, `run without samples`, `run passes the source path and posts updates in order`, `stop aborts`
  - `toggle returns changed when the disk changed`, `toggle returns the new view`
- [ ] **Step 2: 실패 확인** / **Step 3: 구현** / **Step 4: 통과 확인** / **Step 5: 보고**

### Task 10: 워커

**Files:** Replace `src/worker.ts`; Create `src/worker.test.ts`

**Interfaces:** Consumes: `createService`. Produces: `createWorkerModule(deps): { default: activate, deactivate }`(테스트용)와 기본 export.

`focus`: `workspace.readContext`의 `workspaceId`가 `workspace.list`에 있고 `hostId`가 `local`/`null`인 행(`workspaceId`가 없으면 `displayName`·`branch`로 찾는다). 입력 검증: 번호는 `isProblemId`, `tier`는 여섯 개+`unknown`, `file`은 문자열 ≤ 300자, 붙여넣은 글은 각각 65_536바이트 이하, `line`은 ≤ 300자. 모르는 입력 → `bad-input`. `run.start`는 `panels.handle`의 `signal`을 쓰고 패널의 `timeoutMs`는 110_000. `deactivate`는 `stop()`.

- [ ] **Step 1: 실패하는 테스트** (`mountWorker`, `mockHost({ results: {'workspace.readContext': …, 'workspace.list': …} })`)
  - `rejects bad input for every request`(번호 `'x'`, `'../1'`, 등급 `'Foo'`, 긴 문자열)
  - `activate runs no process`: 가짜 exec 호출 0
  - `answers no-workspace for a remote workspace`(`hostId: 'ssh:x'`)
  - `posts run.update` 순서, `deactivate stops a running run`
  - `worker.refusals`가 빈 배열(권한은 매니페스트 그대로)
- [ ] **Step 2: 실패 확인** / **Step 3: 구현** / **Step 4: 통과 확인** / **Step 5: 보고**

### Task 11: 패널

**Files:** Replace `src/panel.tsx`; Create `src/panel.test.tsx`, `src/panel.check.ts`

**Interfaces:** Consumes: 요청 이름과 타입(Task 2).

화면(설계 4절): 진행(`done / total`, 단원 진행), 단원 Select, 문제 목록(누르면 선택, `(복습)`·완료 표시), 카드(제목, 파일 경로, 저장 시각, 등급 Select는 `needsTier`일 때만, [풀기] [예제 가져오기] [실행]/[중지] [완료 체크] [직접 붙여넣기]), 예제 결과. 카드는 목록 **위**에 둔다(목록이 길면 아래로 밀림, 2026-11-24 시안에서 확인). 목록은 `maxHeight`가 있는 스크롤(없으면 `Collapsible`)로 가둔다. 문구: `no-tab` → "`<번호>`번 탭이 없습니다. 열린 문제: …", `tier-required` → "등급을 고르세요. 모르면 '모름'을 고르면 복습/에 만듭니다", 실행 중 "실행 중…", 커리큘럼 안내 "커리큘럼을 편집 중이면 먼저 저장하세요", 카드 아래 "저장된 파일로 실행합니다. 저장 시각: …", 첫 화면과 README에 "로컬에서 컴파일하고 실행합니다".

- [ ] **Step 1: 실패하는 테스트** (`mount(panel, { host: mockHost({ requests: {...} }) })`)
  - `shows progress and selects the first open problem`
  - `solve without a tier is disabled until a tier is chosen when needed`
  - `fetch result shows saved count, and errors show their message`
  - `run shows running then results; 통과/다름 badges and first different line`
  - `stop replaces run while running`, `toggle sends the exact line`, `empty curriculum shows the guide`
  - `view.errors`·`view.refusals`가 비어 있음
- [ ] **Step 2: 실패 확인** / **Step 3: 구현**(`plugin.on('run.update')`는 `ctx.subscriptions`) / **Step 4: 통과 확인**(`orca plugin test .`, `orca plugin check .`)
- [ ] **Step 5: 보고** — `panel.check.ts` 시나리오(빈 상태, 커리큘럼, 등급 필요, 실행 결과)로 `orca plugin shot . --scenario`가 되는지 사용자에게 물어 창을 숨겨 찍는다

### Task 12: 문서와 마지막 확인

**Files:** Modify `README.ko.md`, `README.md`, `docs/PLAN.ko.md`(상태 줄만)

- [ ] **Step 1: README** — 하는 일, 하지 않는 일(제출·본문 읽기·BOJ 요청·에이전트 전송), 로컬에서 코드를 컴파일하고 실행한다는 점, 필요한 것(`g++-16`, 루트에 `커리큘럼.md`·`백준/`), 페이지 읽기 예외와 BOJ 규칙 주의, 권한 세 개와 이유
- [ ] **Step 2: 전체 확인** — `orca plugin test .`, `orca plugin check .`, `orca plugin validate .` 모두 통과한 출력을 그대로 보고. `pnpm install`을 사용자가 승인했다면 `pnpm typecheck`
- [ ] **Step 3: 사용자 확인(승인 필요)** — 승인받아 `orca plugin dev load`. 복습 문제 하나, 새 문제 하나로 열기 → [풀기] → [예제 가져오기] → [실행] → 직접 제출. 생긴 파일과 `커리큘럼.md` 변경을 사용자가 확인. 문제가 있으면 `dev unload`하고 보고
- [ ] **Step 4: 보고** — 끝난 것, 남은 것, 확인하지 못한 것(예제 없는 문제, 힌트, 특수 문자, 특수 채점)

---

## 관문 결과

2026-11-25, 작성자의 컴퓨터에서. 시험용 플러그인은 확인 뒤 내렸다.

| 확인 | 결과 |
|---|---|
| 워커에서 `orca` CLI | 됨. `ORCA_CLI_COMMAND`가 없으면 앱에 든 CLI를 찾음 |
| `tab list --worktree path:<루트>` | 됨 (그 작업 공간의 탭만) |
| `eval --page --expect-url` | 됨. 성공은 `result.result`(문자열), 주소가 다르면 종료 코드 1과 `browser_expected_url_mismatch`, 실행하지 않음 |
| `readContext().workspaceId` | `workspace.list`의 `id`와 같음 |
| `editor.open` | 상대 경로만 됨(`README.ko.md`, `docs/PLAN.ko.md`). 절대 경로와 `..`는 `invalid_params`. **없는 파일에도 `opened: true`**를 돌려주므로, 열기 전에 파일이 있는지 플러그인이 확인한다 |

Task 1의 예상값 `["Example Domain"]`(h1)은 틀린 가정이었다. example.com에 `h1`이 없어 `[]`가 정상이고 `document.title`은 `Example Domain`으로 읽힌다.

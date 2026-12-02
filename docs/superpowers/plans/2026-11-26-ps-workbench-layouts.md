# PS Workbench 저장 방식 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 어느 저장소에서든 쓰도록, 저장 방식(BaekjoonHub/단순)을 Orca 설정과 자동 판단으로 정하고, git 없이도 동작하게 하며, 공개 문서에서 개인 정보를 뺀다.

**Architecture:**
- 순수 모듈 `layout.ts`가 맡는 것:
  - 설정 값 검사
  - 방식 정하기
  - 방식별 경로 모양(새 파일, 복습, 예제, 쓰기 허용)
- 파일 접근(`workspace-files.ts`), 파일 정하기(`solve.ts`), git(`git.ts`), 서비스는 정해진 `Layout`을 받아 쓴다.
- git은 `toolchain.ts`의 찾기 규칙으로 찾고, 종료 코드로 "기록 없음"과 "거절"을 나눈다.
- 패널은 거의 그대로이고, 설정이 잘못됐을 때 안내 한 줄만 더한다.

**Tech Stack:** TypeScript(빌드 없음), Orca plugin API(`contributes.settings`, `settings:own`, `orca/testing`). 새 의존성은 없다.

**Spec:** `docs/superpowers/specs/2026-11-26-ps-workbench-layouts-design.md`(승인됨, A안). 바뀌지 않은 부분은 `2026-11-26-ps-workbench-languages-design.md`와 `2026-11-25-ps-workbench-tab-design.md`

## Global Constraints

- 커밋·푸시는 사용자 지시 때만 한다. 커밋 메시지에 AI 기여 문구를 넣지 않는다
- 사용자의 풀이 저장소는 읽지도 쓰지도 않는다. 백준 페이지도 읽지 않는다
- 플러그인 폴더에 쓰면 Orca 승인이 풀린다. 구현 중에는 풀린 채로 둔다
- **새 권한 `settings:own`이 더해지므로, 마지막 다시 승인은 사용자에게 권한 목록을 보이고 확인을 받은 뒤에 한다** (이전처럼 같은 권한일 때만 바로 승인)
- 네트워크 코드는 넣지 않는다(`no-network.test.ts`). 모든 실행은 `spawn(file, args[])`로 하고, 셸은 쓰지 않는다
- 제한 값(`LIMITS`)과 페이지 읽기 규칙은 그대로 둔다. git 단계마다 5초 제한(`GIT_TIMEOUT_MS`)을 둔다
- 설정 key와 값은 바꾸지 않는다: `layout`(`auto`|`hub`|`simple`, 처음 값 `auto`), `folder`(문자열, 처음 값 `''`, 200자). 단순 방식의 `<폴더>` 처음 값은 `boj`, 예제 폴더 이름은 `samples`
- 지금 사용자(루트 `백준/`, 설정 처음 값)의 동작과 기존 시험 결과는 바뀌지 않는다
- 문구는 한국어로 쓰고 "다름"을 쓴다. 시험은 시간 제한을 두고 돌리고, 안전한 줄은 망가뜨려 확인한다

## Review Focus

1. **설정을 바꾼 직후 [풀기]를 누름:** 패널은 바뀌기 전 경로를 보인 채로 있다. 워커는 지금 설정으로 만들고, 성공 알림에 실제 경로를 보인다 → Task 5 `a press uses the settings of the moment and tells the path`
2. **`folder`가 이미 있는 파일을 가리킴:** 예: `folder: 'README.md'`. "폴더가 아닙니다"로 거절하고, 쓰는 파일은 없다 → Task 2 `a folder that is a file is refused`
3. **자동 판단에서 `백준`이 파일이거나 심볼릭 링크:** 폴더가 아니면 BaekjoonHub로 보지 않는다(링크는 따라가지 않음) → Task 1 `auto takes a real 백준 folder only`
4. **찾은 git이 멈춤:** 단계마다 5초 뒤 "git 기록을 읽지 못했습니다"로 거절하고, 패널은 멈추지 않는다 → Task 3 `a git that hangs is refused, not waited for`
5. **지금 사용자의 저장소:** `tab.current`가 저장소에도 설정에도 아무것도 쓰지 않는다 → Task 5 `the default setup writes nothing`

---

### Task 1: 저장 방식 (순수 모듈)

**Files:**
- Create: `src/layout.ts`, `src/layout.test.ts`
- Modify: `src/naming.ts`(경로 함수에 `base`), `src/naming.test.ts`

**Interfaces:**
- Consumes: `languages.ts`의 `Language`, `CODE_EXTENSIONS`, `languageOfPath`. `naming.ts`의 `isSafeName`, `isProblemId`, `toHubName`
- Produces:
```ts
// layout.ts
export type LayoutKind = 'hub' | 'simple'
export type Layout = { kind: LayoutKind; base: string; auto: boolean }
export const LAYOUT_SETTINGS: readonly ['auto', 'hub', 'simple']
export const SIMPLE_BASE = 'boj'
export const SIMPLE_SAMPLES = 'samples'
export function normalizeBase(raw: string): { ok: true; base: string } | { ok: false }
/** `isHubDir(base)`: `<root>/<base>/백준` is a real folder (no link). */
export function resolveLayout(setting: unknown, folder: unknown, isHubDir: (base: string) => Promise<boolean>): Promise<{ ok: true; layout: Layout } | { ok: false; issue: string }>
export const under: (base: string, rel: string) => string        // base가 ''이면 rel 그대로
// 방식별 경로 (모두 작업 공간 기준 상대 경로)
export function newFilePath(layout: Layout, id: string, title: string, tier: Tier | null, language: Language): string  // hub는 tier 필요
export function reviewPath(layout: Layout, id: string, language: Language): string      // hub 전용
export function reviewCandidates(layout: Layout, id: string): string[]                    // hub: <base>/복습/<id>.<ext>, simple: <base>/<id>.<ext>
export function samplesDir(layout: Layout, id: string): string                            // hub: <base>/복습/예제/<id>, simple: <base>/samples/<id>
export function isWritable(layout: Layout, rel: string): boolean
// naming.ts: 기존 reviewPath/reviewCandidates/newProblemPath/folderSourcePath/isReviewPath는 layout.ts로 옮기거나, base를 받는 형태로 바꿔 layout.ts가 쓴다
```

- [ ] **Step 1: 실패하는 시험 쓰기** (`layout.test.ts`)
  - `normalizeBase keeps folders inside the workspace`
    - 받는 것: `''`→`''`, `'boj'`→`'boj'`, `'algo/boj'`→`'algo/boj'`, `' boj/ '`→`'boj'`
    - 거절: `'/x'`, `'..'`, `'a/../b'`, `'a//b'`, `'.'`, `'.git'`, `'x/.GIT'`, `'a/b/c/d/e'`(5단계), `'a\u0007'`, `'x'.repeat(256)`
  - `the setting picks the layout, and auto looks for 백준`
    - `('hub','',…)` → `{ kind:'hub', base:'', auto:false }`
    - `('simple','',…)` → `{ kind:'simple', base:'boj', auto:false }`
    - `('auto','', 백준 있음)` → `{ kind:'hub', base:'', auto:true }`
    - `('auto','', 없음)` → `{ kind:'simple', base:'boj', auto:true }`
    - `('auto','algo', algo/백준 있음)` → `{ kind:'hub', base:'algo', auto:true }`
    - `('simple','ps', …)` → `base:'ps'`
    - `isHubDir`에 넘어온 값을 확인한다: `''` 또는 `'algo'`
  - `a setting that cannot be used is an issue`
    - `('kotlin','',…)`, `(42,'',…)`, `('simple','../x',…)`는 `{ ok:false }`
    - 문구는 `설정의 폴더 값을 쓸 수 없습니다: ../x. Orca 설정 > PS Workbench에서 고치세요.` 또는 `설정의 저장 방식 값을 쓸 수 없습니다: kotlin. …`
  - `auto takes a real 백준 folder only`: `isHubDir`이 false면(파일, 링크) simple이다. 실제 판정은 Task 2의 `isHubDir` 시험에서 한다
  - `paths of each layout`
    - hub `base:''`: `newFilePath(…,'1000','A+B','Gold',cpp)` = `'백준/Gold/1000. A＋B/A＋B.cc'`, `reviewPath` = `'복습/1000.cpp'`, `samplesDir` = `'복습/예제/1000'`
    - hub `base:'algo'`: 위 경로마다 앞에 `'algo/'`가 붙는다
    - simple `base:'boj'`: `newFilePath(…,'1000',…,null,cpp)` = `'boj/1000.cpp'`, python은 `'boj/1000.py'`, `samplesDir` = `'boj/samples/1000'`
    - `reviewCandidates(simple boj,'7')`는 `['boj/7.cc','boj/7.cpp','boj/7.c','boj/7.py','boj/7.java','boj/7.js']`
    - simple `base:''`: `'1000.cpp'`, `'samples/1000'`
  - `only the shapes of the layout can be written`
    - hub: `'백준/x'`, `'복습/1.cpp'`, `'algo/백준/x'`(base algo)는 true. `'x/1.cpp'`, `'algo/x'`는 false
    - simple boj: `'boj/1000.cpp'`, `'boj/samples/1000/1.in'`은 true. `'boj/x/1000.cpp'`, `'boj/1000.sh'`, `'boj/abc.cpp'`, `'백준/Gold/x'`, `'boj/samples/x/1.in'`은 false
- [ ] **Step 2: 시험이 실패하는지 확인**
  - Run: `orca plugin test .`
  - Expected: `layout.test.ts`가 모듈 없음으로 FAIL
- [ ] **Step 3: `src/layout.ts`를 만들고 `naming.ts`를 정리한다**
  - `naming.ts`의 경로 함수를 쓰던 곳은 Task 2·4·5에서 `layout.ts`로 옮긴다
  - 이 Task에서는 기존 시험이 깨지지 않도록 `naming.ts`의 기존 함수를 그대로 둔다(Task 5 끝에서 안 쓰는 것을 지운다)
- [ ] **Step 4: 시험 통과 확인**
  - Run: `orca plugin test .`
  - Expected: 전부 PASS

### Task 2: 파일 읽기·쓰기를 방식에 맞춤

**Files:**
- Modify: `src/workspace-files.ts`, `src/workspace-files.test.ts`

**Interfaces:**
- Consumes: Task 1의 `Layout`, `isWritable`, `reviewCandidates`, `samplesDir`, `under`
- Produces:
```ts
export type ProblemScan = { folders: string[]; codeFiles: string[]; reviewFiles: string[] }  // simple: folders·codeFiles는 빈 배열, reviewFiles가 <base>/<id>.<ext>
export type WorkspaceFiles = {
  isHubDir(root: string, base: string): Promise<boolean>      // hasProblems를 대신함. lstat이 진짜 폴더일 때만
  createExclusive(root: string, layout: Layout, rel: string, content: string): Promise<'created' | 'exists'>
  scanProblem(root: string, layout: Layout, id: string): Promise<ProblemScan>
  savedAt(root: string, layout: Layout, rel: string): Promise<number | null>
  listSamples(root: string, layout: Layout, id: string): Promise<Map<string, string>>
  saveSamples(root: string, layout: Layout, id: string, writes: readonly { name: string; content: string }[]): Promise<void>
  resolveSource(root: string, layout: Layout, rel: string): Promise<string>
}
```
- [ ] **Step 1: 실패하는 시험 쓰기**
  - 기존 시험은 `HUB = { kind:'hub', base:'', auto:true }`를 넘기도록만 고친다. 기대값은 그대로 둔다
  - `isHubDir is a real folder only`
    - `백준/` 폴더면 true
    - `백준`이 파일이거나, 다른 폴더로 가는 심볼릭 링크면 false
    - `algo/백준`이면 `isHubDir(root,'algo')`가 true
  - `the simple layout keeps files in its folder`
    - `SIMPLE = { kind:'simple', base:'boj', auto:false }`
    - `createExclusive(root,SIMPLE,'boj/1000.cpp','x')`는 `'created'`이고, `boj` 폴더도 생긴다
    - `scanProblem(root,SIMPLE,'1000')`는 `{ folders:[], codeFiles:[], reviewFiles:['boj/1000.cpp'] }`
    - 예제는 `boj/samples/1000/1.in`에 저장되고 읽힌다
  - `writes outside the layout are refused`
    - SIMPLE에서 `'boj/x/1000.cpp'`, `'boj/1000.sh'`, `'백준/Gold/1. A/A.cc'`, `'1000.cpp'`는 `PathRejected`
    - HUB에서 `'boj/1000.cpp'`도 `PathRejected`
  - `a folder that is a file is refused`
    - `README.md` 파일이 있을 때 `base:'README.md'`로 `createExclusive`하면 `PathRejected`(문구에 `폴더가 아닙니다`)
    - 그 파일 내용은 바뀌지 않는다
  - `a link in the folder is refused`
    - `boj`가 바깥 폴더로 가는 링크면 SIMPLE의 쓰기와 읽기 모두 `PathRejected`
    - 바깥 폴더는 비어 있다
- [ ] **Step 2: 실패 확인**
  - Run: `orca plugin test .`
  - Expected: 새 시험 FAIL. `service.ts` 호출부는 Step 3에서 `HUB`를 넘기도록 임시로 맞춘다
- [ ] **Step 3: 구현**
  - `safePath(root, layout, rel)`는 첫 부분 검사 대신 `isWritable(layout, rel)`을 쓴다. 각 부분의 `isSafeName` 검사와 링크 검사는 그대로 둔다
  - `samplesRel`은 `samplesDir(layout,id)`를 쓴다
  - simple의 `scanProblem`은 `reviewCandidates(layout,id)` 중 파일인 것만 모은다
  - `service.ts`는 이 Task에서 `{ kind:'hub', base:'', auto:true }`를 넘기게만 바꾼다(동작 그대로)
- [ ] **Step 4: 통과 확인**
  - Run: `orca plugin test .`
  - Expected: 전부 PASS

### Task 3: git 찾기와 "기록 없음"

**Files:**
- Modify: `src/toolchain.ts`, `src/toolchain.test.ts`, `src/git.ts`, `src/git.test.ts`

**Interfaces:**
- Consumes: `toolchain.ts`의 `ToolEnv`, `plain` 규칙(대리 명령은 `clt`)
- Produces:
```ts
// toolchain.ts
export function findGit(env: ToolEnv): Promise<string | null>      // PATH(/usr/bin 뺌) → 알려진 폴더 → /usr/bin/git(xcode-select -p 성공 때만)
// git.ts
/** true/false: HEAD has/hasn't code for `id` under 백준 of `dir`. false also when git, the repository or a commit is missing. null: git failed or took too long. */
export function committedCodeExists(exec: ExecFile, git: string | null, dir: string, id: string): Promise<boolean | null>
```
- [ ] **Step 1: 실패하는 시험 쓰기**
  - `toolchain.test.ts`의 `git is found like the other tools`
    - `/x/git`과 `/usr/bin/git`이 있으면 `/x/git`
    - `/usr/bin/git`만 있고 `xcode-select -p`가 1이면 null이고, `/usr/bin/git`에는 아무것도 보내지 않는다
    - `xcode-select -p`가 0이면 `/usr/bin/git`
  - `git.test.ts`(가짜 `exec`. 호출 순서와 인자를 기록한다)
    - `no git, no repository or no commit is no history`
      - `git=null`이면 false이고 `exec`를 부르지 않는다
      - `rev-parse --is-inside-work-tree`가 128이면 false
      - `rev-parse --verify -q HEAD`가 1이면 false
    - `asks inside the folder, in three steps`
      - 호출은 `['-C', dir, 'rev-parse', '--is-inside-work-tree']`, `['-C', dir, 'rev-parse', '--verify', '-q', 'HEAD']`, `['-C', dir, 'ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', '백준']`의 세 번이다
      - `file`은 넘긴 git 경로다
    - `a git that hangs is refused, not waited for`: 어느 단계든 `exec`가 코드 124(`exec.ts`가 시간 초과를 알리는 값)를 돌려주면 null이다. 첫 단계가 124여도 "저장소 아님"으로 보지 않는다. `timeoutMs`는 5000
    - `a git that cannot start is no history`: `exec`가 거부(reject, ENOENT 등)하면 false
    - `ls-tree that fails is refused`: 앞의 두 단계는 0이고 `ls-tree`가 128이면 null
    - 기존 시험(번호 일치, 모든 언어 확장자)은 새 시그니처로 그대로 둔다
- [ ] **Step 2: 실패 확인**
  - Run: `orca plugin test .`
  - Expected: FAIL
- [ ] **Step 3: 구현**
  - `findGit`은 `plain(env,'git','clt')`를 쓴다
  - `committedCodeExists`는 위 세 단계를 거친다
    - 어느 단계든 코드 124(시간 초과)이면 null
    - 1·2단계가 그 밖의 0 아닌 코드로 끝나면 false
    - 3단계(`ls-tree`)가 0이 아니면 null
    - `exec`가 거부하면(git을 시작하지 못함) false
  - [확인] `exec.ts`: 시간 초과는 SIGKILL 뒤 코드 124로 돌려주고, 시작하지 못하면 거부한다
- [ ] **Step 4: 통과 확인**
  - Run: `orca plugin test .`
  - Expected: PASS

### Task 4: 파일 정하기 (두 방식)

**Files:**
- Modify: `src/solve.ts`, `src/solve.test.ts`

**Interfaces:**
- Consumes: Task 1의 경로 함수
- Produces:
```ts
export type SolveInput = { …지금 필드…, layout: Layout }   // reviewFiles는 simple에서 <base>/<id>.<ext>
export function decideSolve(i: SolveInput): SolvePlan     // simple: reviewFiles 있으면 열기(여럿이면 choose, makes:false), 없으면 create newFilePath(…, null, language). needs-tier는 hub에서만
```
- [ ] **Step 1: 실패하는 시험 쓰기**
  - 기존 시험의 `base`에 `layout: HUB`를 더한다. 기대값은 그대로 둔다
  - `the simple layout opens what is there, or makes <folder>/<id>.<ext>`
    - `{ layout: SIMPLE, language: python }`는 `{ kind:'create', path:'boj/1000.py' }`
    - `reviewFiles:['boj/1000.cpp']`는 `open`
    - 두 개면 `{ kind:'choose', choices, makes:false }`
    - `committed:true`여도 같다(git을 쓰지 않음)
  - `the simple layout never asks for a tier`: `tier:null`이어도 `needs-tier`가 아니다
  - `hub paths take the folder`: `layout:{kind:'hub',base:'algo'}`이고 `committed:true`이면 `'algo/복습/1000.cpp'`
- [ ] **Step 2: 실패 확인**
  - Run: `orca plugin test .`
  - Expected: FAIL
- [ ] **Step 3: 구현**
  - simple은 따로 분기한다. hub는 지금 순서를 그대로 두고, 경로만 `layout.ts` 함수로 바꾼다
- [ ] **Step 4: 통과 확인**
  - Run: `orca plugin test .`
  - Expected: PASS

### Task 5: 서비스, 워커, 요청, 매니페스트

**Files:**
- Modify: `src/protocol.ts`, `src/service.ts`, `src/service.test.ts`, `src/worker.ts`, `src/worker.test.ts`, `orca-plugin.json`, `src/naming.ts`(안 쓰는 경로 함수 지우기)

**Interfaces:**
- Consumes: Task 1~4의 모든 것
- Produces:
```ts
// protocol.ts
PanelView.layout: { kind: 'hub' | 'simple'; base: string; auto: boolean } | null   // null은 layoutIssue가 있을 때
PanelView.layoutIssue: string | null
FailureCode: 'no-folder'를 빼고 'bad-layout'을 더함
// service.ts ServiceDeps
settings: { get(key: string): Promise<unknown> }
committed(dir: string, id: string): Promise<boolean | null>   // dir = <root>/<base>
platform: string                                               // process.platform
```
- 매니페스트에 더하는 것:
  - capability `{ "kind": "settings:own" }`
  - `contributes.settings`에 두 항목(값은 spec 4절 표 그대로)
    - `layout`: `type: "string"`, `enum`, `enumLabels`, `default: "auto"`, `title`, `description`
    - `folder`: `type: "string"`, `default: ""`, `maxLength: 200`, `placeholder`, `title`, `description`

- [ ] **Step 1: 실패하는 시험 쓰기**
  - `service.test.ts`의 world에 `settings`(기본 `{}`), `platform`(기본 `'darwin'`)을 더한다. 기존 시험은 루트 `백준/`과 처음 값 설정이라 그대로 통과해야 한다
  - `the default setup writes nothing`
    - `current()`를 두 번 부른다
    - `w.sets`(저장소 쓰기)에 `last:` 키 말고는 없다
    - 작업 공간 파일 목록이 그대로다
    - `view.layout`은 `{ kind:'hub', base:'', auto:true }`
  - `a workspace without 백준 uses the simple layout`
    - `백준` 없는 world에서 `current().layout`은 `{ kind:'simple', base:'boj', auto:true }`이고, `source.path`는 `'boj/1000.cpp'`
    - `solve(…)`는 `boj/1000.cpp`를 C++ 시작 코드로 만든다
    - `w.evals`가 비어 있다(페이지를 읽지 않음)
    - `committed`도 부르지 않는다(호출을 세서 확인)
  - `the simple layout makes a file without a title`: 탭 제목이 `''`여도 `boj/1000.cpp`를 만든다
  - `settings choose the layout and folder`: `settings: { layout:'simple', folder:'ps' }`이면 `source.path`는 `'ps/1000.cpp'`, `samples`는 `ps/samples/1000`에서 읽는다
  - `a setting that cannot be used is said and blocks writing`
    - `folder:'../x'`이면 `current()`는 `ok`이고 `layoutIssue`는 문구 그대로, `layout`은 null, `source`는 null이다
    - `solve`, `fetchSamples`, `pasteSample`, `run`은 `bad-layout`
    - 파일은 그대로다
  - `a press uses the settings of the moment and tells the path`
    - `current()` 뒤에 설정을 `simple`로 바꾸고 `solve`를 부른다
    - 답의 `path`가 `boj/1000.cpp`다
  - `git that is missing is no history`: `committed`가 false를 돌려주면(git 없음) [풀기]가 거절 없이 `백준/…`를 만든다. null이면 지금처럼 `no-git`
  - `runs are refused on Windows`: `platform:'win32'`이면 `run`은 `failed`이고 문구는 `Windows에서는 실행할 수 없습니다.`. runner는 불리지 않는다
  - `worker.test.ts`
    - `settings are read through orca.settings`: `mockHost`의 settings에 `layout:'simple'`을 두면 `tab.current`가 simple이다. 방법은 `orca/testing`의 `mockHost` 옵션에서 확인한다
    - 기존 `no-folder` 시험(`백준` 없는 작업 공간)은 "simple로 동작"으로 바꾼다
- [ ] **Step 2: 실패 확인**
  - Run: `orca plugin test .`
  - Expected: FAIL
- [ ] **Step 3: 구현**
  - `service.ts`
    - `open()`에서 `hasProblems` 검사를 지운다
    - 요청마다 `layoutOf(focus)`를 부른다. 이것은 `resolveLayout(settings.get('layout'), settings.get('folder'), (b) => files.isHubDir(root, b))`이다
    - `viewOf`가 `layout`과 `layoutIssue`를 채운다
    - 쓰기·실행 요청은 issue가 있으면 `bad-layout`으로 거절한다
    - simple에서는 `committed`를 부르지 않고 `newFile`의 티어 읽기도 건너뛴다
    - `run`은 `platform === 'win32'`이면 runner보다 먼저 거절한다
  - `worker.ts`
    - `settings: { get: (k) => orca.settings.get(k) }`
    - `committed: (dir, id) => committedCodeExists(deps.exec, await gitPath(), dir, id)`. `gitPath`는 워커 수명 동안 `findGit(nodeToolEnv(spawn))`을 한 번 찾고, 없으면 다음에 다시 찾는다
    - `platform: process.platform`
  - `orca-plugin.json`에 capability와 settings를 더한다
- [ ] **Step 4: 통과 확인**
  - Run: `orca plugin test .`, `orca plugin validate .`, 타입 검사
  - Expected: 전부 통과. validate에 `settings:own`과 settings 두 개가 보인다

### Task 6: 패널

**Files:**
- Modify: `src/panel.tsx`, `src/panel.test.tsx`, `src/panel.check.ts`

**Interfaces:**
- Consumes: Task 5의 `PanelView.layout`, `layoutIssue`, `bad-layout`

- [ ] **Step 1: 실패하는 시험 쓰기**(fixture에 `layout: { kind:'hub', base:'', auto:true }`, `layoutIssue: null`을 더한다)
  - `a setting that cannot be used is shown above the problem`
    - `layoutIssue`가 있으면 `Callout tone="danger"`에 그 문구가 보인다
    - 문제 동작 단추(풀기·실행·예제)가 없다
  - `the old 'no folder' screen is gone`: `no-workspace` 실패의 설명에 "백준 폴더"라는 말이 없다
- [ ] **Step 2: 실패 확인**
  - Run: `orca plugin test .`
  - Expected: FAIL
- [ ] **Step 3: 구현**
  - `Panel`의 `elsewhere` 분기에서 `no-folder`를 지운다. 설명은 "이 컴퓨터에 있는 작업 공간을 여세요"로 바꾼다
  - `Problem`에서 `layoutIssue`가 있으면 Callout만 보이고 `Choices`와 `Actions`는 그리지 않는다
  - `panel.check.ts`: `no-folder` 시나리오를 `bad-layout`으로 바꾸고 `simple`(경로 `boj/11657.cpp`) 시나리오를 더한다
- [ ] **Step 4: 통과 확인**
  - Run: `orca plugin test .`, `orca plugin check .`
  - Expected: PASS. 시나리오 그림 오류 0

### Task 7: 문서와 마무리

**Files:**
- Modify: `README.ko.md`, `README.md`, `docs/PLAN.ko.md`, `docs/superpowers/plans/*.md`, `docs/superpowers/specs/*.md`

- [ ] **Step 1: README 두 개**
  - "필요한 것"에서 git과 `백준` 폴더 필수를 뺀다
  - "저장 방식" 절을 더한다: 두 방식의 경로, 자동 규칙, Orca 설정 두 항목, git이 없으면 복습 판단 없음, Windows는 실행 안 됨
  - 권한 표에 `settings:own`을 더한다
- [ ] **Step 2: 개인 정보 정리**
  - 대상: 풀이 저장소 경로, 홈 폴더 경로(`/Users/…`), 이 컴퓨터의 도구 경로·버전, 풀이 개수, 설치한 확장의 경로·버전
  - 결정과 이유는 남기고, 값만 "작성자의 컴퓨터에서"처럼 일반 표현으로 바꾼다
  - Run: 위 대상을 찾는 검색(구체적인 검색어는 작성자의 경로라 git에 올라가지 않는 작업 기록에 둔다)
  - Expected: 남은 줄이 없거나, 남은 줄마다 남길 이유가 있다(이유를 기록)
- [ ] **Step 3: 전체 확인**
  - Run: `orca plugin test .`, `orca plugin check .`, `orca plugin validate .`, 타입 검사
  - Expected: 전부 통과. 시험 수를 기록한다
- [ ] **Step 4: 안전한 줄을 망가뜨려 확인**
  - 대상:
    - `isWritable`의 simple 모양 검사
    - `normalizeBase`의 `..`·`.git` 거절
    - `isHubDir`의 링크 거절
    - simple에서 `committed`를 부르지 않음
    - `bad-layout` 거절
    - `/usr/bin/git`의 `xcode-select` 조건
    - git 시간 초과 시 null
    - Windows 거절
  - 잡지 못하면 시험을 고친다
- [ ] **Step 5: 플러그인 다시 승인**
  - `orca plugin dev reload <폴더> --json`의 권한 목록에 `settings:own`이 더해진 것을 사용자에게 보인다
  - 확인을 받은 뒤 `--approve`
- [ ] **Step 6: 사용자에게 시험할 것을 알린다**
  1. PS 저장소에서 지금처럼 동작
  2. `백준` 없는 작업 공간에서 `boj/<번호>.cpp`
  3. Orca 설정에서 방식과 폴더 바꾸기
  4. 잘못된 폴더 값의 안내
- [ ] **Step 7: 커밋은 사용자 지시 때만**

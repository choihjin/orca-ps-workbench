# PS Workbench 여러 언어 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 새 풀이 파일의 언어를 C++·C·Python·Java·JavaScript 가운데 패널에서 고르고, 있는 파일은 확장자대로 컴파일·실행한다.

**Architecture:**
- 언어 표(`languages.ts`)에 다섯 언어의 확장자, 라벨, 시작 코드를 모은다.
- 파일 이름과 파일 정하기(`naming.ts`, `solve.ts`)는 표를 받아 쓴다.
- 도구 찾기는 `toolchain.ts`로 따로 둔다.
- 실행기(`runner.ts`)는 소스를 `Main.<확장자>`로 복사해 언어별 명령으로 돌린다.
- 서비스는 고른 언어를 플러그인 저장소에 하나만 기억한다.
- 패널은 [풀기] 상황에서만 언어 선택 칸을 보인다.

**Tech Stack:**
- TypeScript(빌드 없음), Orca plugin API(`orca`, `orca/worker`, `orca/testing`)
- 실행: `node:child_process`의 `spawn`. 셸은 쓰지 않는다
- 새 의존성 없음

**Spec:** `docs/superpowers/specs/2026-11-26-ps-workbench-languages-design.md`(승인됨). 바뀌지 않은 부분은 `2026-11-25-ps-workbench-tab-design.md`

## Global Constraints

- **커밋과 푸시:** 사용자가 지시할 때만 한다. 커밋 메시지에 AI 기여 문구를 넣지 않는다
- **읽지 않는 것:** 작성자의 풀이 저장소는 읽지도 쓰지도 않는다. 백준 페이지도 읽지 않는다
- **플러그인 승인:** 플러그인 폴더에 쓰면 Orca의 승인이 풀려 패널이 사라진다. 구현하는 동안은 사라진 채로 둔다. 끝나면 같은 권한으로 다시 승인하고 사용자에게 알린다
- **네트워크:** 네트워크 코드는 넣지 않는다(`no-network.test.ts`)
- **권한:** `workspace:read`, `workspace:write`, `storage:own` 그대로. 명령 `ps.run`과 단축키 `Mod+Alt+Enter`도 그대로
- **실행 방식:** 모든 실행은 `spawn(file, args[])`로 한다. 셸을 거치지 않는다
- **제한 값:** `LIMITS`(30초·5초·100초·1 MiB·8 KiB)는 그대로다. 도구를 확인하는 명령에는 5초 제한을 둔다
- **인자와 순서:** 컴파일·실행 인자와 도구 찾는 순서는 spec 4절 그대로다. 바꿔야 하면 먼저 사용자에게 말한다
- **문구:** 한국어로 쓰고 "틀림" 대신 "다름"을 쓴다
- **시험:** 시간 제한을 두고 돌린다(끝나지 않는 대기 금지). 안전과 관련된 줄은 일부러 망가뜨려 시험이 잡는지 확인한다

## Review Focus

1. **찾아 둔 도구가 사라짐:** `brew upgrade`로 `g++-16`이 `g++-17`로 바뀌면 다음 실행에서 다시 찾는다 → Task 3 `a tool that is gone is looked for again`
2. **저장된 언어 값이 이상함:** 손상됐거나 다른 버전이 쓴 `'kotlin'`, `42` 같은 값이면 C++로 다루고 오류를 내지 않는다 → Task 5 `a stored language that is not known is C++`
3. **이미 있는 C++ 파일:** `복습/<번호>.cc`나 `백준/…/*.cpp`도 C++로 알아보고 `Main.cc`로 복사해 돌린다 → Task 2 `review files of every language are found`, Task 4 `the source is copied as Main with the language's extension`
4. **도구 확인 명령이 멈춤:** `--version`, `xcode-select -p`, `java_home`이 멈추면 5초 뒤 "못 찾음"으로 끝낸다 → Task 3 `a probe that does not answer counts as not found`
5. **Node가 출력 뒤 `process.exit()`를 부름:** 출력이 잘리지 않는다 → Task 4 `a Node program keeps all its output when it exits at once`

---

### Task 1: 언어 표

**Files:**
- Create: `src/languages.ts`, `src/languages.test.ts`
- Modify: `src/protocol.ts`(타입 한 줄)

**Interfaces:**
- Produces:
```ts
// protocol.ts
export type LanguageId = 'cpp' | 'c' | 'python' | 'java' | 'javascript'
// languages.ts
export type Language = { id: LanguageId; label: string; ext: string; reviewExt: string; readsAs: readonly string[]; template: string }
export const LANGUAGES: readonly Language[]          // 이 순서: cpp, c, python, java, javascript
export const DEFAULT_LANGUAGE: LanguageId            // 'cpp'
export const CODE_EXTENSIONS: readonly string[]      // ['cc','cpp','c','py','java','js']
export function isLanguageId(v: unknown): v is LanguageId
export function languageById(id: LanguageId): Language
export function languageOfPath(path: string): Language | null
```

- [ ] **Step 1: 실패하는 시험 쓰기** (`languages.test.ts`)
  - `the five languages, in order, with their names` 시험의 단언:
    - `LANGUAGES.map((l) => [l.id, l.label, l.ext, l.reviewExt, [...l.readsAs]])`가 다음과 같다:
      - `['cpp','C++17','cc','cpp',['cc','cpp']]`
      - `['c','C11','c','c',['c']]`
      - `['python','Python 3','py','py',['py']]`
      - `['java','Java 11','java','java',['java']]`
      - `['javascript','JavaScript (Node.js)','js','js',['js']]`
    - `CODE_EXTENSIONS`는 `['cc','cpp','c','py','java','js']`
    - `DEFAULT_LANGUAGE`는 `'cpp'`
  - `languageOfPath goes by the extension alone`
    - `'백준/Gold/1. A/A.cc'`과 `'복습/1.cpp'` → `'cpp'`
    - `'x.py'` → `'python'`, `'a/b.c'` → `'c'`
    - `'x.PY'`, `'x.ts'`, `'x'`, `'x.cc.bak'`, `'.cc'` → `null`
  - `isLanguageId` 시험
    - 다섯 id는 true
    - `'kotlin'`, `42`, `null`, `'CPP'`는 false
  - `templates are what the design says` 시험의 단언:
    - C++: 지금 `service.ts`의 `TEMPLATE`과 같다(`#include <bits/stdc++.h>`, `ios::sync_with_stdio(false);`)
    - C: `#include <stdio.h>`와 `int main(void)`를 담는다
    - Python: `import sys`와 `input = sys.stdin.readline`을 담는다
    - Java: `public class Main`과 `BufferedReader`를 담는다
    - JavaScript: `readFileSync('/dev/stdin', 'utf8')`를 담는다

- [ ] **Step 2: 시험이 실패하는지 확인**
  - Run: `orca plugin test .` (시간 제한을 두고)
  - Expected: `languages.test.ts`가 모듈을 찾지 못해 FAIL

- [ ] **Step 3: `src/languages.ts`를 만들고 `protocol.ts`에 `LanguageId`를 더한다**
  - `languageOfPath`는 마지막 `.` 뒤를 보고 `readsAs`에서 찾는다. 대소문자를 구분하고, 이름이 `.`으로 시작하면(확장자뿐이면) null
  - 시작 코드는 언어마다 한 화면 안쪽

- [ ] **Step 4: 시험 통과 확인**
  - Run: `orca plugin test .`
  - Expected: 전부 PASS

### Task 2: 파일 이름과 파일 정하기

**Files:**
- Modify: `src/naming.ts`, `src/naming.test.ts`, `src/solve.ts`, `src/solve.test.ts`, `src/workspace-files.ts`, `src/workspace-files.test.ts`

**Interfaces:**
- Consumes: Task 1의 `Language`, `CODE_EXTENSIONS`, `languageOfPath`
- Produces:
```ts
// naming.ts
export function reviewPath(id: string, language: Language): string                 // `복습/${id}.${language.reviewExt}`
export function reviewCandidates(id: string): string[]                             // CODE_EXTENSIONS 순서의 `복습/${id}.${ext}`
export function folderSourcePath(folder: string, title: string, language: Language): string
export function newProblemPath(tier: Tier, id: string, title: string, language: Language): string
export function isReviewPath(path: string): boolean                                // `복습/`로 시작
// solve.ts: SolveInput에서 reviewExists를 빼고 두 개를 더함
export type SolveInput = { id; title; committed; reviewFiles: readonly string[]; folders; codeFiles; tier; file; language: Language }
// workspace-files.ts
export type ProblemScan = { folders: string[]; codeFiles: string[]; reviewFiles: string[] }
resolveSource(root: string, rel: string): Promise<string>   // 표의 확장자면 받음
```

- [ ] **Step 1: 실패하는 시험 쓰기**
  - `naming.test.ts`
    - `reviewPath('1000', cpp)`는 `'복습/1000.cpp'`, `reviewPath('1000', python)`은 `'복습/1000.py'`
    - `newProblemPath('Gold','1000','A+B', java)`는 `'백준/Gold/1000.\u2005A＋B/A＋B.java'`
    - `reviewCandidates('7')`은 `['복습/7.cc','복습/7.cpp','복습/7.c','복습/7.py','복습/7.java','복습/7.js']`
  - `solve.test.ts`(기존 시험의 `base`에 `reviewFiles: []`, `language: cpp`를 넣는다. 지금 기대값은 그대로 통과해야 한다)
    - `a new file is in the language picked`
      - `{ ...base, tier: 'Gold', language: python }`이면 `.../A＋B.py`
      - `{ ...base, committed: true, language: java }`이면 `'복습/1000.java'`
      - `{ ...base, folders: [FOLDER], language: c }`이면 `${FOLDER}/A＋B.c`
    - `C++ review files keep .cpp`: `{ ...base, committed: true }`이면 `'복습/1000.cpp'`
    - `a file that is there is opened whatever the language`
      - `{ ...base, codeFiles: [`${FOLDER}/A＋B.cc`], language: python }`이면 `open .cc`
      - `{ ...base, reviewFiles: ['복습/1000.py'], committed: true, language: cpp }`이면 `open '복습/1000.py'`
    - `several review files are picked from`
      - `reviewFiles: ['복습/1000.cpp','복습/1000.py']`이면 `{ kind: 'choose', choices: [...] }`
      - 같은 입력에 `file: '복습/1000.py'`이면 `open`이고 `choices`가 남는다
  - `workspace-files.test.ts`
    - `review files of every language are found`
      - `복습/7.cc`, `복습/7.py`, `복습/7.java`, 폴더 `복습/7.js/`를 만든다
      - `reviewFiles`가 `['복습/7.cc','복습/7.py','복습/7.java']`(폴더는 빼고, 표 순서)
    - `code files of every language are found in a problem folder`: `.java`·`.js`가 `codeFiles`에 든다. `.md`는 들지 않는다
    - `any code file can be run, other files cannot`
      - `resolveSource`가 `.py`·`.java`·`.js`를 받는다
      - `.md`·`.PY`는 `PathRejected`(문구 `실행할 수 없는 파일입니다: <경로>`)

- [ ] **Step 2: 시험이 실패하는지 확인**
  - Run: `orca plugin test .`
  - Expected: 새 시험 FAIL. 타입이 바뀐 곳(`service.ts`)은 Task 5에서 맞춘다

- [ ] **Step 3: 구현**
  - `naming.ts`: 위 시그니처. `folderSourcePath`는 `${folder}/${toHubName(title)}.${language.ext}`
  - `solve.ts`의 `decideSolve` 순서:
    1. `reviewFiles`가 있으면 `pick(reviewFiles, file, 'open')`
    2. `committed`이면 `create reviewPath(id, language)`
    3. `codeFiles`가 있으면 그것을 연다
    4. `folders`가 있으면 그 안에 고른 언어로 만든다
    5. `tier`가 null이면 `needs-tier`
    6. `tier`가 `'unknown'`이면 `create reviewPath(id, language)`
    7. 그 밖에는 `newProblemPath(…, language)`
  - `workspace-files.ts`
    - `CODE`는 `CODE_EXTENSIONS`로 만든 정규식으로, `COMPILED`는 지운다
    - `reviewFiles`는 `reviewCandidates(id)`마다 `lstat`해서 파일인 것만 모은다
    - `resolveSource`는 `languageOfPath(rel) !== null`일 때만 받는다
  - `service.ts`는 바뀐 시그니처에만 맞춘다(동작은 그대로, 나머지는 Task 5)
    - `decide`에 `language: languageById(DEFAULT_LANGUAGE)`를 넘긴다
    - `reviewPath(id)` 비교는 `isReviewPath(path)`로 바꾼다

- [ ] **Step 4: 시험 통과 확인**
  - Run: `orca plugin test .`
  - Expected: 기존 `service` 시험을 포함해 전부 PASS

### Task 3: 도구 찾기

**Files:**
- Create: `src/toolchain.ts`, `src/toolchain.test.ts`

**Interfaces:**
- Consumes: Task 1의 `LanguageId`
- Produces:
```ts
export type Probe = (file: string, args: readonly string[]) => Promise<{ code: number | null; stdout: string }>  // 5초 제한은 Probe가 둔다
export type ToolEnv = { path: string | undefined; isFile(p: string): boolean; list(dir: string): string[]; probe: Probe }
/** java는 [javac, java], 나머지는 도구 하나. */
export type Found = { ok: true; tools: string[] } | { ok: false; message: string }
export const KNOWN_DIRS: readonly string[]     // ['/opt/homebrew/bin', '/usr/local/bin']
export const PROBE_MS: number                  // 5_000
export function findTools(language: LanguageId, env: ToolEnv): Promise<Found>
export function cachedTools(find: (l: LanguageId) => Promise<Found>, isFile: (p: string) => boolean): (l: LanguageId) => Promise<Found>
export function nodeToolEnv(): ToolEnv          // process.env.PATH, 실행 가능한 파일 확인, readdirSync, nodeSpawn으로 만든 Probe
```

- [ ] **Step 1: 실패하는 시험 쓰기** (가짜 `ToolEnv`. `files`에 있는 경로만 파일이고 `probes`가 답을 정한다)
  - `looks in PATH without /usr/bin, then the known folders, then /usr/bin`
    - `PATH='/x:/usr/bin:/y'`에서 python3가 `/y`와 `/opt/homebrew/bin`에 있으면 `/y/python3`
    - `/opt/homebrew/bin`과 `/usr/bin`에만 있으면 `/opt/homebrew/bin/python3`
  - `relative PATH entries are skipped`: `PATH='rel:'`이고 `rel/node`만 있으면 찾지 못한다
  - `the highest numbered g++ is taken, and never /usr/bin/g++`
    - 한 폴더에 `g++-13`, `g++-16`, `g++-9`가 있으면 `g++-16`
    - `/usr/bin/g++`만 있으면 찾지 못한다
  - `a plain g++ counts only when it is GCC`
    - `--version`의 stdout에 `Free Software Foundation`이 있으면 쓴다
    - `Apple clang`이면 쓰지 않는다
  - `a /usr/bin stand-in is used only when xcode-select says the tools are there`
    - `/usr/bin/python3`와 `/usr/bin/gcc`는 `/usr/bin/xcode-select -p`가 0으로 끝날 때만 쓴다
    - 1로 끝나면 `{ ok: false }`이고, 그 대리 명령에는 probe를 한 번도 보내지 않는다
  - `java comes from java_home first, and needs javac beside it`
    - `/usr/libexec/java_home`이 `'/J\n'`을 답하고 `/J/bin/javac`·`/J/bin/java`가 있으면 그 둘
    - `java_home`이 실패하면 1·2번 폴더의 `javac`·`java`를 쓴다
    - `javac`만 있으면 찾지 못한다
    - `/usr/bin/java`는 쓰지 않는다
  - `a probe that does not answer counts as not found`: probe가 `{ code: null, stdout: '' }`(시간 초과)이면 대리 명령도, 일반 `g++`도 쓰지 않는다
  - `says where it looked and how to install`
    - C++ 실패 메시지는 `g++` 이름, `PATH, /opt/homebrew/bin, /usr/local/bin`, `brew install gcc`를 담는다
    - 언어별 설치 안내: C `xcode-select --install`, Python `brew install python`, Java `JDK 11 이상을 설치하세요`, Node `brew install node`
  - `what was found is kept while it is there`: 같은 언어를 두 번 물으면 `find`는 한 번만 불린다
  - `a tool that is gone is looked for again`: 찾아 둔 경로의 `isFile`이 false가 되면 `find`를 다시 부른다
  - `what was not found is looked for again next time`: 실패한 답은 기억하지 않는다

- [ ] **Step 2: 시험이 실패하는지 확인**
  - Run: `orca plugin test .`
  - Expected: `toolchain.test.ts` FAIL(모듈 없음)

- [ ] **Step 3: `src/toolchain.ts` 구현**
  - 찾는 폴더 순서는 spec 4절 "도구 찾기" 그대로
  - 번호 붙은 `g++-N`·`gcc-N`은 폴더를 순서대로 보며, 처음으로 번호 붙은 것이 있는 폴더에서 가장 높은 번호를 고른다
  - `nodeToolEnv().probe`는 `runner.ts`의 `nodeSpawn()`으로 `cwd: tmpdir()`, `timeoutMs: PROBE_MS`, 출력 8 KiB 제한을 둔다. 시간이 넘으면 `code: null`

- [ ] **Step 4: 시험 통과 확인**
  - Run: `orca plugin test .`
  - Expected: `toolchain` 시험 PASS

### Task 4: 실행기

**Files:**
- Modify: `src/runner.ts`, `src/runner.test.ts`

**Interfaces:**
- Consumes:
  - Task 1의 `LanguageId`, `languageById`
  - Task 3의 `Found`, `cachedTools`, `findTools`, `nodeToolEnv`
- Produces:
```ts
export type Command = { file: string; args: string[] }
export function commandsFor(language: LanguageId, tools: readonly string[], dir: string): { prepare: Command | null; run: Command }
export type RunnerDeps = {
  spawn: Spawn; findTools(language: LanguageId): Promise<Found>; makeTempDir(): Promise<string>
  copyFile(from: string, to: string): Promise<void>; writeFile(path: string, text: string): Promise<void>
  removeDir(path: string): Promise<void>; now(): number
}
export type Runner = { run(source: string, language: LanguageId, samples: readonly SampleInput[], signal: AbortSignal, onResult: (r: SampleResultView) => void): Promise<RunOutcome> }
export const STDOUT_SYNC: string   // Node가 먼저 읽는 파일의 내용
```
- `findCompiler`와 `COMPILER`는 지운다. 준비 단계는 `cwd: dir`에서 돈다. 실행 파일은 절대 경로다

- [ ] **Step 1: 실패하는 시험 쓰기** (기존 가짜 `setup`의 `findCompiler`를 `findTools: async () => ({ ok: true, tools: ['/bin/T'] })`로 바꾸고, `copyFile`·`writeFile`을 기록하게 한다)
  - `each language is prepared and run with the fixed arguments`
    - `commandsFor` 표 시험. `dir='/tmp/t'`
    - cpp: prepare `['/g', ['Main.cc','-o','Main','-O2','-Wall','-lm','-std=gnu++17','-DONLINE_JUDGE','-DBOJ']]`, run `['/tmp/t/Main', []]`
    - c: prepare `['/g', ['Main.c','-o','Main','-O2','-Wall','-lm','-std=gnu11','-DONLINE_JUDGE','-DBOJ']]`
    - python
      - prepare `['/p', ['-W','ignore','-c',"import py_compile; py_compile.compile(r'Main.py', doraise=True)"]]`
      - run `['/p', ['-W','ignore','Main.py']]`
    - java(`tools=['/jc','/j']`)
      - prepare `['/jc', ['--release','11','-J-Xss512m','-encoding','UTF-8','Main.java']]`
      - run `['/j', ['-Xss512m','-Dfile.encoding=UTF-8','-XX:+UseSerialGC','-DONLINE_JUDGE=1','-DBOJ=1','Main']]`
    - javascript: prepare `null`, run `['/n', ['--stack-size=7800','--require','/tmp/t/stdout-sync.cjs','Main.js']]`
  - `the source is copied as Main with the language's extension`
    - `('/ws/복습/1.cpp','cpp')`이면 `copyFile('/ws/복습/1.cpp','/tmp/t/Main.cc')`
    - `('/ws/백준/…/타임머신.java','java')`이면 `'/tmp/t/Main.java'`
    - 첫 spawn의 `cwd`는 `'/tmp/t'`
  - `a language without a preparing step runs at once`
    - javascript면 첫 spawn이 바로 예제 실행이다(`input: 'i'`, `timeoutMs: 5000`)
    - `writeFile('/tmp/t/stdout-sync.cjs', STDOUT_SYNC)`가 한 번 불린다
  - `a tool that is not found stops before anything is made`
    - `findTools`가 `{ ok: false, message: 'M' }`이면 `{ ok: false, code: 'no-compiler', message: 'M' }`
    - `makeTempDir`는 불리지 않는다
  - `a failed preparing step is a compile failure, for every language`: python의 준비 단계가 `code: 1, stderr: 'SyntaxError'`이면 `{ ok: false, code: 'compile', message: 'SyntaxError' }`
  - 기존 시험(시간 예산, 기대 출력 없음, 실패 구분, 폴더 삭제)은 `run(source, 'cpp', …)`로 고쳐 그대로 통과시킨다
  - 실제 Node 시험: `a Node program keeps all its output when it exits at once`
    - `nodeRunnerDeps()`의 `findTools`를 `async () => ({ ok: true, tools: [process.execPath] })`로 바꾼다
    - 풀이: `let s='';for(let i=0;i<50000;i++)s+=i+'\n';process.stdout.write(s);process.exit(0)`
    - 기대 출력이 같으면 `pass`. 50000줄은 1 MiB 아래다
  - 실제 도구 시험: `real tools: each language adds two numbers`
    - 이 컴퓨터에서 `findTools`가 찾은 언어만 돌린다. 못 찾은 언어는 이름을 남기고 건너뛴다
    - 다섯 언어의 A+B 풀이로 `pass`(`1 2`→`3`)와 `diff`(`2 2`→`5`)를 확인한다
    - Python 문법 오류와 Java의 클래스 이름 오류는 `compile`

- [ ] **Step 2: 시험이 실패하는지 확인**
  - Run: `orca plugin test .`
  - Expected: 새 시험 FAIL

- [ ] **Step 3: 구현**
  - `createRunner`의 순서:
    1. `findTools`
    2. 임시 폴더
    3. `Main.<languageById(language).ext>`로 복사
    4. javascript면 `STDOUT_SYNC` 쓰기
    5. 준비 단계(30초)
    6. 예제마다 실행(5초, 전체 100초)
  - `STDOUT_SYNC`:
```js
for (const s of [process.stdout, process.stderr]) if (s._handle && typeof s._handle.setBlocking === 'function') s._handle.setBlocking(true)
```
  - `nodeRunnerDeps()`의 `findTools`는 `cachedTools((l) => findTools(l, nodeToolEnv()), isExecutableFile)`
  - `copyFile`과 `writeFile`은 `node:fs/promises`의 것을 쓴다
  - `service.ts`의 runner 호출에 `languageOfPath(plan.path)!.id`를 넘기고, `service.test.ts`의 가짜 runner도 새 시그니처로 맞춘다(언어를 기록)

- [ ] **Step 4: 시험 통과 확인**
  - Run: `orca plugin test .`
  - Expected: `runner` 시험 PASS. 실제 도구 시험이 이 컴퓨터의 다섯 언어를 모두 돌린다(건너뛴 언어가 있으면 이름을 기록한다)

### Task 5: 워커와 요청

**Files:**
- Modify: `src/protocol.ts`, `src/service.ts`, `src/service.test.ts`, `src/worker.ts`, `src/worker.test.ts`

**Interfaces:**
- Consumes:
  - Task 1의 `isLanguageId`, `languageById`, `languageOfPath`, `DEFAULT_LANGUAGE`
  - Task 2의 `SolveInput`, `isReviewPath`, `reviewPath(id, language)`
  - Task 4의 `Runner.run(source, language, …)`
- Produces:
```ts
// protocol.ts
PanelView.language: LanguageId
'solve.start': { input: { root: string; id: string; tier?: TierChoice; file?: string; language?: LanguageId }; output: Result<SolveValue> }
'language.set': { input: { root: string; language: LanguageId }; output: Result<PanelView> }
// service.ts
Service.solve(root: string, id: string, tier: TierChoice | null, file: string | null, language: LanguageId | null): Promise<Result<SolveValue>>
Service.setLanguage(root: string, language: LanguageId): Promise<Result<PanelView>>
```
- 저장 키는 `'language'` 하나다(작업 공간마다 두지 않는다)

- [ ] **Step 1: 실패하는 시험 쓰기**
  - `service.test.ts`
    - `a new file is made in the language picked, and the pick is remembered` (`level: 8`)
      - `solve(root,'1000',null,null,'python')`이면 `백준/Silver/1000. A＋B/A＋B.py`가 생긴다
      - 내용은 Python 시작 코드
      - `w.store.get('language')`는 `'python'`
      - 다음 `current()`의 `language`는 `'python'`
    - `C++ stays the first language`: 저장된 값이 없으면 `current().value.language === 'cpp'`이고, 새 파일은 `NEW`(`.cc`)
    - `the language does not change a file that is there`: `NEW`(.cc)가 있을 때 `solve(…,'java')`는 그 파일을 열고 아무것도 만들지 않는다
    - `a review file is made in the language picked; C++ keeps .cpp` (`tabs: [tab('15649')]`)
      - `'cpp'`이면 `복습/15649.cpp`
      - 다른 world에서 `'java'`이면 `복습/15649.java`
    - `language.set remembers and answers the new view`
      - `setLanguage(root,'javascript')`의 `value.language`는 `'javascript'`
      - 폴더만 있는 문제라면 `value.source.path`가 `.js`로 끝난다
    - `a stored language that is not known is C++`: 저장값이 `'kotlin'`, `42`, `'{"x":1}'`이면 `language === 'cpp'`이고 오류가 없다
    - `run hands the runner the language of the file`
      - `백준/Silver/1000. A＋B/A＋B.py`와 예제를 두고 실행한다
      - `w.runs[0]`에 `language: 'python'`이 기록된다(가짜 runner의 기록에 `language`를 더한다)
    - 기존 시험의 경로·`TEMPLATE` 기대값은 그대로 통과해야 한다(C++ 기본값)
  - `worker.test.ts`: `language.set and solve.start check the language`
    - `language: 'kotlin'`이나 `language: 1`이면 `bad-input`
    - `language`가 없는 `solve.start`는 받는다(기억된 언어를 쓴다)

- [ ] **Step 2: 시험이 실패하는지 확인**
  - Run: `orca plugin test .`
  - Expected: 새 시험 FAIL

- [ ] **Step 3: 구현**
  - `service.ts`
    - `languageNow()`: `recall('language')`가 `isLanguageId`이면 그 값, 아니면 `DEFAULT_LANGUAGE`
    - `decide`, `planFor`, `sourceOf`, `newFile`은 언어를 받는다
    - `plan.path === reviewPath(id)` 비교는 모두 `isReviewPath(plan.path)`로 바꾼다
    - `TEMPLATE`을 지우고, 만들 때는 `languageOfPath(plan.path)!.template`
    - `solve`는 `language ?? languageNow()`로 정한다. `language`가 오면 먼저 기억한다(기억이 실패해도 그 언어로 만든다)
    - `setLanguage`는 기억한 뒤 `open(root)`, `lookAt`, `viewOf`
    - `runSamples`는 `languageOfPath(plan.path)`를 runner에 넘긴다
    - `viewOf`는 `language: await languageNow()`를 채운다
  - `worker.ts`
    - `handle('language.set', …)`를 더한다. 검사는 `isRoot(o.root) && isLanguageId(o.language)`
    - `solve.start` 검사에 `(o.language === undefined || isLanguageId(o.language))`를 더한다

- [ ] **Step 4: 시험 통과 확인**
  - Run: `orca plugin test .`과 타입 검사(`npm run typecheck`)
  - Expected: 전부 PASS. 타입 오류 0

### Task 6: 패널

**Files:**
- Modify: `src/panel.tsx`, `src/panel.test.tsx`, `src/panel.check.ts`

**Interfaces:**
- Consumes:
  - Task 1의 `LANGUAGES`(선택 칸의 값과 라벨)
  - Task 5의 `PanelView.language`, `'language.set'`, `'solve.start'`의 `language`

- [ ] **Step 1: 실패하는 시험 쓰기**(기존 `VIEW`에 `language: 'cpp'`를 더한다)
  - `the language is picked only when a new file is made`
    - `NEW`와 `{ ...VIEW, source: { ...VIEW.source, exists: false } }`에서는 `Select` `label: '언어'`가 있다
    - 값은 `'cpp'`, 선택지 라벨은 `['C++17','C11','Python 3','Java 11','JavaScript (Node.js)']`
    - `VIEW`(파일 있음)와 실행 중에는 없다
  - `picking a language tells the worker and shows the new path`
    - `'language.set'`이 `{ ...NEW, language: 'python', source: { …path: '백준/Silver/1000. A＋B/A＋B.py' } }`을 답한다
    - 언어 칸에서 `'python'`을 고르면 `of('language.set')`이 `[{ root: '/ws', language: 'python' }]`
    - 경로 줄이 `백준/…/A＋B.py`
  - `[풀기] sends the language shown`
    - 언어 `'java'`인 view에서 [풀기]를 누른다
    - `of('solve.start')[0]`에 `language: 'java'`가 있다
  - `a crash by a signal SIGSEGV says the stack may be why`
    - 결과에 `R({ status: 'runtime', exitCode: null, signal: 'SIGSEGV' })`가 있으면 `깊은 재귀라면 로컬 스택(8MB) 한도 때문일 수 있습니다.`가 보인다
    - `SIGKILL`이면 보이지 않는다
  - `the language cannot be changed while something is being done`: 작업 중(`working`)에는 언어 칸이 `disabled`

- [ ] **Step 2: 시험이 실패하는지 확인**
  - Run: `orca plugin test .`
  - Expected: 새 시험 FAIL

- [ ] **Step 3: 구현** (사용자가 고른 시안 B: 언어 칸을 [풀기] 위 한 줄에, 이름표 `언어`)
  - `Choices`가 `next === 'solve'`일 때 맨 위에 `<Select label="언어" value={v.language} options={LANGUAGES 라벨} disabled={read(working)} onChange={…} />`를 그린다
  - 고르면 `plugin.request('language.set', { root, language })`를 보내고 답을 `apply`한다. 실패하면 `noteOf`로 알린다
  - `solve`는 `{ …, language: read(view)?.language }`를 보낸다
  - `Samples` 아래 안내 줄 두 개(다름, SIGSEGV)는 같은 모양으로 둔다
  - `panel.check.ts`에 시나리오 두 개를 더한다: `new-python`(Python을 고른 새 문제), `segv`

- [ ] **Step 4: 시험과 그림 확인**
  - Run: `orca plugin test .`, `orca plugin check .`
  - Expected: 전부 PASS. 새 시나리오가 그려진다(오류 0)

### Task 7: 문서와 마무리

**Files:**
- Modify: `README.ko.md`, `README.md`, `docs/PLAN.ko.md`

- [ ] **Step 1: README 두 개에 더하기**
  - 지원 언어 표: 언어, 새 파일 확장자, 복습 확장자, 쓰는 도구
  - 도구를 찾는 곳과 설치 안내
  - 로컬과 백준의 차이: 스택 8MB, 시간 배수 없음, `-static` 없음, Java 메모리 옵션 없음, Node 출력 처리
  - 권한은 그대로임
- [ ] **Step 2: `docs/PLAN.ko.md`의 상태 줄을 고친다**
- [ ] **Step 3: 전체 확인**
  - Run: `orca plugin test .`, `orca plugin check .`, `orca plugin validate .`, `npm run typecheck`
  - Expected: 전부 통과
  - 시험 수와 건너뛴 실제 도구 시험을 그대로 기록한다
- [ ] **Step 4: 안전한 줄을 망가뜨려 확인**
  - 아래 줄을 하나씩 망가뜨리고 시험이 잡는지 본다
    - `/usr/bin` 대리 명령 조건
    - `/usr/bin/g++` 제외
    - `language` 검사(워커)
    - 있는 파일은 언어와 상관없이 열기
    - `resolveSource`의 확장자 검사
    - Node의 `--require`
  - 잡지 못하면 시험을 고친다
- [ ] **Step 5: 플러그인 다시 승인**
  - `orca plugin dev reload <폴더> --json`으로 권한이 그대로인지 확인한다
  - 같은 권한이면 `--approve <지문>`으로 승인한다
  - 사용자에게 직접 눌러 볼 것(다섯 언어로 [풀기]와 [실행])을 알린다
- [ ] **Step 6: 커밋은 사용자 지시 때만**

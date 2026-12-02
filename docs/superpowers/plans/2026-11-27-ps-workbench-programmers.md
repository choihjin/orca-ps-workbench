# PS Workbench 프로그래머스 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 프로그래머스 문제 탭을 따라가며 풀이 파일을 만들고, 직접 넣은 예제로 C++·Java·Python·JavaScript의 `solution` 함수를 로컬에서 실행해 결과를 비교한다. 페이지는 읽지 않는다.

**Architecture:**
- **새 순수 모듈 네 개**
  - `sites.ts`: 사이트, 탭 주소, 번호 규칙
  - `jsonValue.ts`: 숫자를 잃지 않는 JSON, 붙여 넣기, 비교
  - `signature.ts`: C++·Java 함수 모양
  - `harness.ts`: 언어별 실행 틀 코드 만들기
- **기존 모듈에 사이트를 넣음:** `tabs.ts`, `layout.ts`, `solve.ts`, `workspace-files.ts`, `git.ts`, `service.ts`가 `site`를 받는다
- **실행:** `runner.ts`에 함수 실행 갈래를 더한다. 컴파일은 한 번 하고, 예제마다 프로세스를 띄우며, 결과는 결과 파일로 받는다
- **패널:** 시안 승인 뒤에 바꾼다

**Tech Stack:** TypeScript(빌드 없음), Orca plugin API, 기존 실행기(`spawn`, 셸 없음). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-27-ps-workbench-programmers-design.md`(승인됨). 바탕은 탭 기준·여러 언어·저장 방식 설계

## Global Constraints

- **커밋·푸시:** 사용자 지시 때만. AI 기여 문구 금지
- **프로그래머스 페이지:** 플러그인도 작업자도 읽지 않는다. 탭 목록(주소·제목·`loaded`)과 사용자가 붙여 넣은 파일만 쓴다
- **사용자의 풀이 저장소:** 읽지도 쓰지도 않는다. 백준 페이지도 읽지 않는다
- **플러그인 폴더:** 쓰면 승인이 풀린다. 구현 중에는 풀린 채로 두고, 마지막에 같은 권한으로 다시 승인한다(권한은 바뀌지 않음)
- **실행:** 네트워크 코드 없음. 모든 실행은 `spawn(file, args[])`, 셸 없음
- **제한 값:** `LIMITS`(컴파일 30초·예제 5초·전체 100초·출력 1 MiB·오류 8 KiB) 그대로
- **백준:** 기존 시험이 모두 그대로 통과해야 한다. 백준 저장 키(`last:<root>`, `file:<root>:<번호>`, `level:<번호>`)와 경로는 그대로 둔다
- **바꾸려면 먼저 사용자에게 말할 것:** 파일 위치와 쓰기 허용, 결과 파일 방식, 비교 규칙, 사이트별 상태 키. spec 4절 그대로
- **문구:** 한국어, "다름"
- **시험:** 시간 제한을 두고 돌린다. 안전한 줄은 망가뜨려 확인한다

## Review Focus

1. **같은 번호의 두 사이트:** 백준 1000번과 프로그래머스 1000번을 오가도 파일·예제·초안·결과가 섞이지 않는다 → Task 7 `same number on two sites stays apart`, Task 8 `a draft does not follow to the other site`
2. **큰 정수:** 2^53을 넘는 인접한 두 정수를 붙여 넣기 → 저장 → 다시 읽기 → C++/Java/Python 실행 → 비교까지 돌려도 그대로다 → Task 3 `big integers survive`, Task 6 `big integers round trip`
3. **출력이 섞이는 풀이:** 줄바꿈 없는 출력이나 함수가 끝난 뒤의 출력(JS 타이머, Python 종료 처리)이 있어도 판정은 결과 파일로만 한다 → Task 6 `output after the return does not change the verdict`
4. **안내 한 줄뿐인 파일과 입출력형 문제:** 서로 다른 안내가 나오고, 실행하지 않는다 → Task 4·7 `placeholder only`, `no solution function`
5. **지금 사용자의 백준 저장소:** 프로그래머스 폴더가 없어도 있어도 백준 동작과 저장 키가 그대로다 → Task 2 `auto per site`, Task 7 `boj keys unchanged`

---

### Task 1: 사이트와 탭

**Files:** Create `src/sites.ts`, `src/sites.test.ts`. Modify `src/tabs.ts`, `src/tabs.test.ts`

**Interfaces (Produces):**
```ts
// sites.ts
export type Site = 'boj' | 'programmers'
export function isProblemIdOf(site: Site, id: string): boolean   // boj 1~6자리, programmers 1~7자리
export function siteOfUrl(url: string): { site: Site; id: string } | null
export function titleOfProgrammers(tabTitle: string): string | null
// tabs.ts: Resolved·Last·matchProblemTab·openProblemIds가 site를 다룸
export type Last = { site: Site; id: string; title: string | null }
```

- [ ] **Step 0: 실제 형식 확인(사용자 도움)**
  - 사용자에게 프로그래머스 문제 탭 하나를 Orca에서 열어 달라고 한다
  - `orca tab list --json`으로 그 탭의 주소와 제목만 읽는다. 페이지는 읽지 않는다
  - 초기 코드를 언어별로 붙여 넣은 파일을 받으면 함수 모양을 확인한다(Task 4에서 씀)
  - BaekjoonHub의 프로그래머스 확장자 표(GitHub `BaekjoonHub/BaekjoonHub`의 `scripts/programmers/`)에서 Java·Python·JS 확장자와 `lv0` 폴더 이름을 확인한다
  - 확인한 값을 spec 2절의 [추정]에 [확인]으로 고친다
- [ ] **Step 1: 실패하는 시험**
  - `siteOfUrl`
    - `https://school.programmers.co.kr/learn/courses/30/lessons/42748` → `{ site: 'programmers', id: '42748' }`
    - `https://programmers.co.kr/learn/courses/30/lessons/1` → 프로그래머스
    - 백준 주소 → `boj`
    - 쿼리·해시가 붙어도 됨
    - `lessons/abc`, 8자리, 다른 호스트 → null
  - `titleOfProgrammers`: Step 0에서 확인한 형식 → 제목. 형식이 다르면 null
  - `tabs.test`
    - 앞에 있는 탭이 프로그래머스면 `resolveProblem`이 `site: 'programmers'`를 돌려준다
    - 두 사이트 탭이 섞여도 지금 규칙을 따른다
    - 사이트별 마지막 문제로 돌아간다
    - 기존 백준 시험은 그대로 통과한다(`Last`에 site가 없던 옛 값은 백준)
- [ ] **Step 2: 실패 확인 → Step 3: 구현 → Step 4: 전체 시험 통과**(`orca plugin test .`)

### Task 2: 사이트별 저장 방식과 경로

**Files:** Modify `src/layout.ts`, `src/layout.test.ts`, `src/naming.ts`

**Interfaces:**
- Consumes: Task 1의 `Site`, `isProblemIdOf`
- Produces:
```ts
export type Layout = { site: Site; kind: LayoutKind; base: string; auto: boolean }
export type ProgrammersLevel = 0 | 1 | 2 | 3 | 4 | 5
export function resolveLayout(site: Site, setting: unknown, folder: unknown, isMarkerDir: (base: string, marker: string) => Promise<boolean>): Promise<…>
// newFilePath·reviewPath·reviewCandidates·samplesDir·needsTitle·isWritable이 layout.site로 가른다
export function programmersHubPath(layout: Layout, id: string, title: string, level: ProgrammersLevel, language: Language): string
```

- [ ] **Step 1: 실패하는 시험**
  - **자동 판단(사이트마다 따로):** `백준`·`프로그래머스` 표식 폴더의 네 조합 × 두 사이트. 백준은 `백준`만, 프로그래머스는 `프로그래머스`만 본다
  - **경로**
    - 프로그래머스 BaekjoonHub: `프로그래머스/lv1/42748. K번째수/K번째수.cpp`
    - 복습: `복습/프로그래머스/42748.cpp`
    - 예제: `복습/예제/프로그래머스/42748`
    - 단순 방식: `programmers/42748.cpp`, `folder: 'ps'`이면 `ps/programmers/42748.cpp`, 예제는 `programmers/samples/42748`
  - **쓰기 허용(좁힘)**
    - 백준: `백준/<등급>/<번호>. <제목>/<파일>`, `복습/<번호>.<확장자>`, `복습/예제/<번호>/<예제>`만 허용
    - 백준이 `복습/프로그래머스/1.cpp`·`복습/x.txt`에 쓰는 것은 거절. 프로그래머스가 `백준/…`·`복습/1.cpp`에 쓰는 것도 거절
    - 7자리는 프로그래머스만 허용
    - 기존 백준 허용 시험은 모두 통과
  - **언어별 확장자:** 프로그래머스 C++는 `.cpp`(BaekjoonHub와 같음). 나머지는 Task 1에서 확인한 값
- [ ] **Step 2~4:** 실패 확인 → 구현 → 전체 시험 통과. 호출하는 곳(서비스·파일)은 이 Task에서 `site: 'boj'`로 맞춘다

### Task 3: 숫자를 잃지 않는 JSON, 붙여 넣기, 비교

**Files:** Create `src/jsonValue.ts`, `src/jsonValue.test.ts`

**Interfaces (Produces):**
```ts
export type JsonValue =
  | { kind: 'number'; text: string } | { kind: 'string'; value: string } | { kind: 'bool'; value: boolean }
  | { kind: 'null' } | { kind: 'array'; items: JsonValue[] }
export function parseJson(text: string): { ok: true; value: JsonValue } | { ok: false; at: number; reason: string }
export function stringifyJson(value: JsonValue): string             // 숫자는 글자 그대로
export function parseArguments(text: string): { ok: true; args: JsonValue[] } | { ok: false; reason: string }  // "a, b" → 인자 목록
export function splitTableRow(text: string): { args: string; result: string } | null                         // 탭으로 나뉜 한 줄
export type NumberMode = 'exact' | 'float' | 'by-expected'
export function compareJson(expected: JsonValue, actual: JsonValue, mode: NumberMode): { equal: true } | { equal: false }
```

- [ ] **Step 1: 실패하는 시험**
  - `big integers survive`: `9007199254740993`, `9007199254740992`를 파싱하고 직렬화해도 글자 그대로. 서로 다름
  - 문자열 이스케이프(`\" \\ \n \t \uXXXX`)를 왕복. 잘못된 JSON은 위치와 이유를 준다
  - `parseArguments('[1, 5, 2], [[2, 5, 3]]')` → 인자 2개. 쉼표가 배열·문자열 안에 있어도 맞게 나눔
  - `splitTableRow('[1, 2]\t[[1]]\t[3]')` → `{ args: '[1, 2], [[1]]', result: '[3]' }`. 탭이 없으면 null
  - 비교
    - 정수는 정확히(앞의 0, `-0` 정규화)
    - 실수는 `max(1e-6, 1e-6·max(|a|,|b|))` 경계 안과 밖
    - `1` vs `1.0`: `float` 모드에서는 같음, `exact` 모드에서는 다름
    - `by-expected`는 기대값의 숫자에 `.`·`e`가 있으면 실수로 본다
    - 배열 순서, 중첩, 문자열은 정확히
    - NaN·무한대는 다름
- [ ] **Step 2~4**

### Task 4: 함수 모양 (C++·Java)

**Files:** Create `src/signature.ts`, `src/signature.test.ts`

**Interfaces (Produces):** spec 4절의 `ValueType`, `TypedSignature`, `readSignature(language: 'cpp' | 'java', source)`. 그리고 `isPlaceholderOnly(source: string): boolean`

- [ ] **Step 1: 실패하는 시험**(Task 1 Step 0에서 받은 실제 초기 코드를 시험 자료로 쓴다)
  - **C++ 모양**
    - `vector<int> solution(vector<int> array, vector<vector<int>> commands)`
    - 여러 줄에 걸친 선언, `std::`, `const vector<string>&`
    - 반환 `long long`·`double`·`bool`·`string`
  - **Java 모양**
    - `class Solution { public int[] solution(int[] array, int[][] commands) {` 
    - `public class Solution`
    - `String[]`, `long`, `boolean`
  - **주석:** 주석 속 `solution`은 무시
  - **오류 안내**
    - 함수 없음: "solution 함수를 찾지 못했습니다(입출력형 문제는 로컬 실행을 지원하지 않습니다)"
    - 오버로드: 여럿이라는 안내
    - 모르는 타입: `pair<int,int>`, `List<Integer>` → 줄 번호와 타입 이름
  - **안내 한 줄뿐인 파일:** `isPlaceholderOnly`가 시작 안내 한 줄(과 공백)만 있으면 true
- [ ] **Step 2~4**

### Task 5: 실행 틀 코드

**Files:** Create `src/harness.ts`, `src/harness.test.ts`

**Interfaces:**
- Consumes: Task 4의 `TypedSignature`
- Produces:
```ts
export type HarnessFiles = { files: { name: string; content: string }[]; main: string }   // main: 컴파일·실행할 파일
export function harnessFor(language: 'cpp' | 'java' | 'python' | 'javascript', userSource: string, signature: TypedSignature | null): HarnessFiles
```
- 결과 파일 경로는 실행 인자 `argv[1]`으로 받는다
- 결과는 JSON으로 쓴다. C++ 실수는 `max_digits10` 자리, 문자열은 JSON 이스케이프

- [ ] **Step 1: 실패하는 시험**(생성된 글을 검사)
  - **C++:** `Main.cpp`에 사용자 코드와 `int main(int argc, char** argv)`가 있다. 타입별 JSON 읽기 함수가 매개변수 순서대로 불린다
  - **Java:** 두 파일이다. `Solution.java`는 사용자 코드 그대로, `Main.java`는 `new Solution().solution(…)`을 부른다
  - **Python·JS:** `solution(*args)` / `solution(...args)`를 부르고, 결과를 결과 파일에 쓴다. JS는 `package.json`과 출력 블로킹 파일도 함께 만든다(지금 Node 규칙)
  - 실제로 컴파일되는지는 Task 6의 실제 도구 시험에서 본다
- [ ] **Step 2~4**

### Task 6: 함수 실행기

**Files:** Modify `src/runner.ts`, `src/runner.test.ts`, `src/protocol.ts`(`SampleResultView`에 `output?: string`)

**Interfaces (Produces):**
```ts
export type FunctionSample = { name: string; args: string; expected: string | null }   // args: 인자 배열 JSON, expected: 결과 JSON
Runner.runFunction(source: string, language: 'cpp' | 'java' | 'python' | 'javascript', samples: readonly FunctionSample[], signal, onResult): Promise<RunOutcome>
```

- [ ] **Step 1: 실패하는 시험**
  - **가짜 프로세스**
    - 생성 파일을 임시 폴더에 쓴다
    - 컴파일은 한 번 한다(C++ `g++ Main.cpp …`, Java `javac --release 11 … Solution.java Main.java`)
    - 예제마다 실행하며, 표준 입력은 인자 JSON, `argv[1]`은 결과 파일이다
    - 결과 파일을 읽어 비교한다
    - 결과 파일이 없으면 런타임 오류로 본다
    - 표준 출력은 `output`으로 둔다
  - **비교 모드:** C++·Java는 반환 타입이 `double`(배열 원소 포함)이면 `float`, 아니면 `exact`. Python·JS는 `by-expected`
  - **인자 개수:** C++·Java에서 예제의 인자 개수가 다르면 실행 전에 안내한다
  - **실제 도구(있을 때만)**
    - 네 언어로 값을 그대로 돌려주는 풀이: 빈 배열, 중첩 배열, 빈 문자열·공백·줄바꿈·한글 문자열, 실수
    - `big integers round trip`: C++·Java·Python에서 큰 정수
    - `output after the return does not change the verdict`: JS 타이머 출력, Python `atexit` 출력, 줄바꿈 없는 출력
  - **제한 값·시간 예산·중지:** 기존 실행기 규칙 그대로(시험 재사용)
- [ ] **Step 2~4**

### Task 7: 서비스·워커·요청

**Files:** Modify `src/protocol.ts`, `src/service.ts`, `src/service.test.ts`, `src/worker.ts`, `src/worker.test.ts`, `src/workspace-files.ts`(+시험), `src/git.ts`(+시험), `src/solve.ts`(+시험)

**Interfaces (Produces):** spec 4절 "워커 요청" 표
- `ProblemView.site`, `ProblemView.level`
- `solve.start`의 `site`, `level`. `level-required` 실패 코드를 더한다
- `samples.fetch`·`samples.save`·`run.start`의 `site`
- `RunView.site`
- 상태 키는 spec 4절 "사이트별 상태" 표대로

- [ ] **Step 1: 실패하는 시험**
  - `same number on two sites stays apart`: 백준 1000과 프로그래머스 1000에서 각자의 경로·예제·고른 파일·실행 결과
  - `boj keys unchanged`: 옛 백준 키로 기억된 마지막 문제·고른 파일을 그대로 읽는다
  - 사이트별 마지막 문제와 `lastsite`. 탭이 없을 때 마지막으로 본 사이트로 돌아간다
  - **[풀기] 레벨**
    - BaekjoonHub 방식의 새 문제는 레벨이 없으면 `level-required`, 레벨을 주면 `lv<레벨>` 경로
    - "모름"이면 복습 폴더
    - 탭이 `loaded`가 아니면 새 파일을 만들지 않는다
  - **언어:** 기억이 `c`이면 프로그래머스 새 파일은 `.cpp`이고 기억은 `c` 그대로. 언어를 주면 기억이 바뀐다
  - **예제**
    - 프로그래머스 `samples.save`는 JSON을 검사한다. 잘못된 값은 저장하지 않는다
    - 표 한 줄은 나눈다
    - 숫자를 글자 그대로 저장한다
  - **`samples.fetch`:** 프로그래머스면 `bad-input`. 이때 `evaluate`를 부르지 않는다
  - **실행 안내**
    - `placeholder only`: 안내 한 줄뿐인 파일은 "초기 코드를 붙여 넣은 뒤 실행하세요"
    - `no solution function`: 함수가 없으면 그 안내
    - `.c` 파일: 지원하지 않는다는 안내
  - **커밋 검사:** `프로그래머스/lv*/<번호>. …` 안의 코드 파일(`.c` 포함)
  - **페이지 읽기:** 프로그래머스 문제에서 어떤 요청도 `cli.evaluate`를 부르지 않는다
  - **백준:** 기존 시험이 모두 통과한다
- [ ] **Step 2~4**, 그리고 `orca plugin validate .`와 타입 검사

### Task 8: 패널 (시안 먼저)

**Files:** Modify `src/panel.tsx`, `src/panel.test.tsx`, `src/panel.check.ts`

- [ ] **Step 0: 시안**
  - 사본 플러그인으로 지금 화면과 바뀔 화면을 찍는다
  - 바뀌는 곳: "프로그래머스 · Lv. 1" 머리줄, 레벨 칸, [예제 추가], 인자/결과 칸과 예시, 결과 밑 "출력", 안내들
  - 사용자 승인을 받는다
- [ ] **Step 1: 실패하는 시험**
  - 프로그래머스 머리줄과 레벨 칸
  - 큰 단추 순서: [풀기] → [예제 추가] → [실행]
  - [예제 다시 가져오기] 숨김
  - 인자/결과 칸, 표 한 줄 붙여 넣기
  - "출력" 표시
  - `a draft does not follow to the other site`: 초안·고른 레벨·파일·안내가 (작업 공간, 사이트, 번호)로 나뉜다
  - 결과는 `site`와 번호가 맞을 때만 보인다
  - 백준 화면 시험은 모두 그대로 통과한다
- [ ] **Step 2~4**, 그리고 `orca plugin check .`(새 시나리오: 프로그래머스 새 문제, 실행 결과)

### Task 9: 문서와 마무리

**Files:** Modify `README.ko.md`, `README.md`, `docs/PLAN.ko.md`

- [ ] **Step 1: README 두 개에 프로그래머스 절을 더한다**
  - 흐름, 파일 위치
  - 예제를 직접 넣는 법(인자/결과, 표 한 줄)
  - 지원 언어와 안 되는 것(C, 입출력형, SQL)
  - JS 큰 수 한계
  - "페이지에서 읽는 것" 표에 "프로그래머스: 읽지 않음, 약관 제19조"
- [ ] **Step 2: 전체 확인:** `orca plugin test .`, `check`, `validate`, 타입 검사. 시험 수를 기록한다
- [ ] **Step 3: 안전한 줄을 망가뜨려 확인**
  - 사이트별 쓰기 허용
  - 프로그래머스 `evaluate` 미호출
  - 큰 정수 글자 보존
  - 결과 파일 판정
  - 비교 모드
  - 사이트별 키
  - 레벨 필요
  - `loaded` 조건
- [ ] **Step 4: 새 검토자가 전체 리뷰 → 고칠 것 고침 → 같은 권한으로 다시 승인 → 사용자에게 시험할 것을 알린다**
- [ ] **Step 5: 커밋은 사용자 지시 때만**

# PS Workbench 설계: 여러 언어

- 작성일: 2026-11-26
- 상태: 승인됨(2026-11-26). 4절 "Node 출력"과 패널 시안 B(언어 칸을 [풀기] 위 한 줄에)도 같은 날 승인
- [탭 기준 설계](2026-11-25-ps-workbench-tab-design.md)에 더하는 문서다. 여기 없는 것(지금 문제 정하기, 페이지 읽기 규칙, 경로 검증, 쓰기 규칙, 제한 값, 비교 규칙)은 그대로 둔다
- 표기: **[사용자]** 사용자가 정함, **[확인]** 원문이나 실행으로 확인, **[추정]** 확인 안 됨, **[제안]** 작성자가 정한 것

## 1. 의도와 범위

[사용자] 지금은 C++만 된다. 사용자가 언어를 고를 수 있게 한다. 언어는 "보통" 묶음: **C++, C, Python, Java, JavaScript(Node.js)**.

공개(커뮤니티 플러그인)를 염두에 둔 확장이다.

**넣는다**
- 새 풀이 파일의 언어를 패널에서 고름(마지막 선택을 기억)
- 다섯 언어의 시작 코드, 파일 이름, 컴파일·실행
- 이미 있는 파일은 확장자로 언어를 정해 실행(예전 `.py` 풀이 포함)

**넣지 않는다**
- PyPy, Kotlin, Rust, Go 등 다른 언어
- 도구 경로 설정 화면(공개 준비 때, 탭 기준 설계 6절)
- 언어별 시간 배수(백준은 Python ×3+2초 등). 로컬 제한은 지금처럼 예제당 5초
- 이미 파일이 있는 문제를 다른 언어로 새로 풀기(지금은 있는 파일을 연다. 필요하면 나중에)
- 실행할 때 스택 한도 늘리기(셸이나 별도 프로그램 없이는 못 한다. 4절 "스택")

**실패 조건**
- 셸을 거쳐 명령을 실행한다
- 고른 언어와 다른 언어로 파일을 만들거나 실행한다
- 작업 공간 밖의 파일을 컴파일·실행한다(지금 규칙 그대로)
- 도구를 찾다가 macOS의 설치 안내 창을 띄운다

## 2. 확인한 사실 (2026-11-26)

| 항목 | 내용 |
|---|---|
| BaekjoonHub 확장자 | [scripts/baekjoon/variables.js](https://github.com/BaekjoonHub/BaekjoonHub/blob/master/scripts/baekjoon/variables.js): `C++` → `cc`, `C` → `c`, `Python`·`PyPy` → `py`, `Java` → `java`, `node.js` → `js` |
| 백준 옵션 | [help.acmicpc.net/language/info](https://help.acmicpc.net/language/info), 아래 표 |
| 시험한 도구 | 작성자의 컴퓨터(macOS)에서 Homebrew GCC(`g++-<번호>`·`gcc-<번호>`), Apple clang, Python 3, OpenJDK 17(`/usr/libexec/java_home`으로 찾음), Node.js |
| 워커의 PATH | Orca 본체는 `/usr/bin:/bin:/usr/sbin:/sbin`이지만, Orca가 띄운 하위 프로세스(렌더러·Node 유틸리티)는 로그인 셸의 PATH 전체를 받는다. 플러그인 호스트 프로세스(`plugin-host-entry.js`)도 로그인 PATH 전체를 받았고, 자식 프로세스가 없어 워커는 그 안에서 돈다 [확인: 2026-11-26 `ps`로 그 프로세스의 환경을 읽음]. 다른 컴퓨터에서도 그렇다는 보장은 없어 PATH에만 기대지 않는다(4절 "도구 찾기") |
| javac | JDK 17의 `javac`는 백준 문서의 `-release 11`을 `invalid flag`로 거절하고 `--release 11`은 받는다 [확인] |
| 스택 | 이 컴퓨터 터미널의 스택 한도는 8176KB(최대 65520KB) [확인]. 워커가 같은 한도를 받는지는 [추정] |
| 깊은 재귀 | 터미널에서 잼: Node `--stack-size=65536`은 깊이 10만에서 SIGSEGV, `--stack-size=7800`은 깊이 6만까지 통과하고 넘으면 `RangeError`, 기본값은 깊이 1만에서 `RangeError`. Python 3는 재귀 한도를 올려도 깊이 10만에서 SIGSEGV [확인] |
| Node 표준 입력 | Node의 `spawn`으로 파이프를 이으면 `readFileSync('/dev/stdin')`이 입력을 읽는다 [확인] |
| macOS 대리 명령 | `/usr/bin/gcc`·`g++`·`python3`·`java`·`javac`는 실제 도구가 없을 때도 있고, 그때 실행하면 설치 안내 창이 뜬다 [추정: 이 컴퓨터는 Xcode와 JDK가 있어 재현하지 못함] |
| 작성자의 저장소 | 백준 풀이는 대부분 `.cc`이고 `.py`도 있다. 복습 파일은 지금 `복습/<번호>.cpp` |

### 백준의 옵션과 로컬에서 쓸 옵션

| 언어 | 백준 컴파일 | 백준 실행 | 로컬 [제안] |
|---|---|---|---|
| C++17 | `g++ Main.cc -o Main -O2 -Wall -lm -static -std=gnu++17 -DONLINE_JUDGE -DBOJ` | `./Main` | 같은 옵션에서 `-static`만 뺌(macOS는 정적 링크를 지원하지 않음) |
| C11 | `gcc Main.c -o Main -O2 -Wall -lm -static -std=gnu11 -DONLINE_JUDGE -DBOJ` | `./Main` | `-static`만 뺌 |
| Python 3 | `python3 -W ignore -c "import py_compile; py_compile.compile(r'Main.py')"` | `python3 -W ignore Main.py` | 문법 검사는 `doraise=True`로 실패를 알림, 실행은 같음 |
| Java 11 | `javac -release 11 -J-Xms1024m -J-Xmx1920m -J-Xss512m -encoding UTF-8 Main.java` | `java -Xms1024m -Xmx1920m -Xss512m -Dfile.encoding=UTF-8 -XX:+UseSerialGC -DONLINE_JUDGE=1 -DBOJ=1 Main` | `--release 11`로 씀, 메모리 크기 옵션(`-Xms`, `-Xmx`)은 뺌, 나머지는 같음 |
| node.js | 없음 | `node --stack-size=65536 Main.js` | `--stack-size=7800`(4절 "스택") |

지금 C++ 옵션(`-std=c++17`)은 백준의 `-std=gnu++17 -lm -DONLINE_JUDGE -DBOJ`로 맞춘다 [제안]. `#ifndef ONLINE_JUDGE`로 감싼 `freopen` 같은 로컬 전용 코드가 꺼져서 예제 입력이 그대로 들어간다.

## 3. 방법 비교

| 결정 | 방법 | 고른 것과 이유 |
|---|---|---|
| 언어를 고르는 곳 | 패널 Select / Orca 설정 화면 / 문제마다 묻기 | **패널 Select** [제안]. 새 파일을 만들 때 바로 보이고, 새 권한(`settings:own`)이 필요 없다. 마지막 선택을 `storage:own`에 기억 |
| 실행할 언어 | 고른 언어 / 파일 확장자 | **확장자** [제안]. 예전 풀이와 다른 언어의 파일도 맞게 돌아간다 |
| 실행 위치 | 제자리 / 임시 폴더에 `Main.<확장자>`로 복사 | **복사** [제안]. 백준과 같은 파일 이름이라 Java의 `Main` 클래스와 Node의 경로 문제가 없다 |
| 도구 찾기 | PATH만 / 알려진 폴더 + PATH / 설정 | **PATH + 알려진 폴더**, 설정은 공개 때 [제안] |

## 4. 설계

### 언어 표

`src/languages.ts`(순수):

```ts
export type LanguageId = 'cpp' | 'c' | 'python' | 'java' | 'javascript'
export type Language = {
  id: LanguageId
  label: string        // 'C++17', 'C11', 'Python 3', 'Java 11', 'JavaScript (Node.js)'
  ext: string          // 새 백준 폴더 파일의 확장자: cc, c, py, java, js
  reviewExt: string    // 새 복습 파일의 확장자: C++만 cpp(지금 이름 그대로), 나머지는 ext
  readsAs: string[]    // 이 언어로 실행할 확장자: C++는 ['cc', 'cpp'], 나머지는 [ext]
  template: string
}
export const LANGUAGES: readonly Language[]
export function languageOfPath(path: string): Language | null
```

- 새 파일: 복습은 `복습/<번호>.<reviewExt>`, 새 문제는 `백준/<등급>/<번호>. <제목>/<제목>.<ext>`
- C++의 복습 파일은 지금처럼 `복습/<번호>.cpp`다. 기본 언어의 동작은 바뀌지 않는다
- 지금 있는 파일 찾기에 쓰는 확장자도 이 표에서 나온다(`.cc .cpp .c .py .java .js`)
- 시작 코드 [제안]
  - C++: 지금 것 그대로
  - C: `#include <stdio.h>`와 `int main(void) { return 0; }`
  - Python: `import sys`, `input = sys.stdin.readline`
  - Java: `BufferedReader`를 만드는 `public class Main`
  - JavaScript: `require('fs').readFileSync('/dev/stdin', 'utf8')`로 줄 나누기

### 파일 정하기 (지금 규칙에서 바뀌는 곳)

1. 커밋된 풀이가 있음 → 복습 파일
2. 복습 파일: `복습/<번호>.<표의 확장자 중 하나>`가 **있으면** 그것을 연다. 여럿이면 고르게 한다(지금의 "여러 파일" 고르기와 같은 방식). 없으면 **고른 언어**로 만든다
3. 만들다 만 백준 폴더 → 그 안의 코드 파일(표의 확장자). 코드 파일이 없으면 고른 언어로 만든다
4. 새 문제 → 고른 언어로 `백준/<등급>/…`

이미 있는 파일을 여는 경우에는 고른 언어를 쓰지 않는다.

### 패널

- 새 파일을 만들 상황(큰 단추가 **풀기**)에서만 `언어` Select를 보인다. 기본값은 마지막으로 고른 언어, 처음에는 C++
- 고르면 워커가 기억하고(`language.set`) 화면의 예정 경로(`…/<제목>.py`)가 바로 바뀐다
- 기억은 플러그인 전체에 하나다(작업 공간마다 따로 두지 않음)
- [풀기]는 화면에 보이는 언어를 함께 보낸다. 고른 직후 눌러도 그 언어로 만든다
- 실행 결과 화면은 그대로 둔다. 파일 경로 줄의 확장자로 언어를 알 수 있다

### 실행

`runner.ts`를 언어별 단계로 나눈다:

| 언어 | 준비(시간 30초) | 실행(예제당 5초) |
|---|---|---|
| C++ | `<g++> Main.cc -o Main -O2 -Wall -lm -std=gnu++17 -DONLINE_JUDGE -DBOJ` | `./Main` |
| C | `<gcc> Main.c -o Main -O2 -Wall -lm -std=gnu11 -DONLINE_JUDGE -DBOJ` | `./Main` |
| Python | `<python3> -W ignore -c "import py_compile; py_compile.compile(r'Main.py', doraise=True)"` | `<python3> -W ignore Main.py` |
| Java | `<javac> --release 11 -J-Xss512m -encoding UTF-8 Main.java` | `<java> -Xss512m -Dfile.encoding=UTF-8 -XX:+UseSerialGC -DONLINE_JUDGE=1 -DBOJ=1 Main` |
| JavaScript | 없음 | `<node> --stack-size=7800 Main.js` |

- 소스는 임시 폴더에 `Main.<확장자>`로 복사한 뒤 그 폴더에서 준비·실행한다(`.cpp` 파일도 `Main.cc`로 복사). 인자는 배열이고 셸을 쓰지 않는다. 출력·시간 제한, 프로세스 그룹 종료, 임시 폴더 삭제는 지금 그대로
- 준비 단계의 실패는 지금처럼 "컴파일하지 못했습니다"와 출력(Python은 문법 오류)
- 시작 코드가 Java 클래스 이름을 `Main`으로 두므로, 사용자가 이름을 바꾸면 컴파일 오류가 그대로 보인다

### Node 출력 [사용자 승인]

- macOS에서 Node는 파이프에 비동기로 쓴다. 풀이가 큰 출력 뒤 `process.exit()`를 부르면 출력이 잘린다. 20만 줄(1,288,890바이트)을 쓰고 `process.exit(0)`을 부른 풀이가 65,536바이트만 남겼다 [확인]. 백준(Linux)에서는 잘리지 않으므로 로컬에서만 "다름"이 난다
- 실행 폴더에 `stdout-sync.cjs`(표준 출력·오류를 블로킹으로 바꾸는 두 줄)를 쓰고 `--require <폴더>/stdout-sync.cjs`로 먼저 읽힌다. 이렇게 하면 같은 풀이가 1,288,890바이트를 모두 남겼다 [확인]
- 실행 인자: `<node> --stack-size=7800 --require <폴더>/stdout-sync.cjs Main.js`
- 쓰는 것은 Node의 내부 함수(`_handle.setBlocking`)다. 없으면 아무것도 하지 않는다

### 스택

- 로컬에서 띄운 프로그램의 스택은 8MB 안팎이다(2절). 백준보다 얕은 재귀에서 먼저 죽을 수 있다. C·C++·Python은 SIGSEGV로 끝난다
- Java는 `-Xss512m`이 실행 스레드의 스택을 정하므로 영향이 없다
- Node는 백준의 `--stack-size=65536`을 그대로 쓰면 8MB를 넘는 순간 SIGSEGV로 죽는다. `7800`으로 두면 같은 한도 안에서 `RangeError: Maximum call stack size exceeded`로 끝나 원인이 보인다 [제안, 2절에서 잼]
- 실행 오류가 SIGSEGV이면 결과 밑에 "깊은 재귀라면 로컬 스택(8MB) 한도 때문일 수 있습니다" 한 줄을 붙인다 [제안]

### 도구 찾기

찾는 곳은 세 묶음이고 이 순서로 본다:

1. PATH(단, `/usr/bin`은 건너뜀. 상대 경로 항목도 건너뜀)
2. 알려진 폴더: `/opt/homebrew/bin`, `/usr/local/bin`
3. `/usr/bin`의 대리 명령: 진짜 도구가 있다고 확인될 때만

| 도구 | 찾는 것 | 대리 명령(3번)을 쓰는 조건 |
|---|---|---|
| g++ | `g++-<번호>`(높은 번호 먼저), 없으면 `--version`에 "Free Software Foundation"이 있는 `g++` | 쓰지 않음(`/usr/bin/g++`는 언제나 clang이고 `<bits/stdc++.h>`가 없다) |
| gcc | `gcc-<번호>`(높은 번호 먼저), 없으면 `gcc`(clang이어도 C에는 괜찮음) | `xcode-select -p`가 성공할 때 |
| python3 | `python3` | `xcode-select -p`가 성공할 때 |
| javac, java | 먼저 `/usr/libexec/java_home`이 성공하면 그 폴더의 `bin/javac`·`bin/java`. 아니면 1·2번에서 `javac`·`java`. 둘 다 있어야 함 | 쓰지 않음(`java_home`이 실패했다면 JDK가 없다) |
| node | `node` | 해당 없음(macOS에 대리 명령이 없음) |

- `xcode-select -p`와 `/usr/libexec/java_home`은 설치 창을 띄우지 않는다고 본다 [추정]. 시험에서는 가짜 프로세스로 실패하는 경우를 다룬다
- 찾은 경로는 워커가 살아 있는 동안 기억한다. 못 찾았으면 다음 실행 때 다시 찾는다
- 못 찾으면 실행하지 않고, 본 곳과 설치 방법 한 줄을 보인다(예: `brew install gcc`, `brew install python`, `brew install node`, Java는 "JDK 11 이상을 설치하세요")

### 워커 요청 (바뀌는 것)

| 이름 | 바뀌는 것 |
|---|---|
| `tab.current` | `PanelView.language`(지금 고른 언어)를 더함 |
| `language.set` (새) | `{ root, language }`를 받아 기억하고 새 `PanelView`를 돌려줌(`root`는 예정 경로를 다시 계산하는 데만 씀) |
| `solve.start` | `language`를 더함. 워커는 표에 있는 값인지 확인하고, 새 파일은 이 언어로 만들며 기억도 바꾼다 |
| `run.start`·단축키 | 지금 그대로. 언어는 파일 확장자로 정한다 |

### 권한

바뀌지 않는다(`workspace:read`, `workspace:write`, `storage:own`). 명령·단축키도 그대로다.

## 5. 시험

- 언어 표: 다섯 언어의 확장자·복습 확장자·라벨·시작 코드, `languageOfPath`(`.cc`·`.cpp` → C++, 대문자·모르는 확장자 → null)
- 파일 정하기: 언어별 새 경로(C++ 복습은 `.cpp`), 여러 복습 파일 고르기, 있는 파일은 고른 언어와 상관없이 열기
- 요청: `solve.start`의 `language`가 기억보다 앞섬, 표에 없는 값은 거절
- 실행기(가짜 프로세스): 언어별 정확한 인자 배열(`--release 11`, `--stack-size=7800` 포함), `Main.<확장자>` 복사, 준비 단계가 없는 언어, 도구 없음 안내, Java·Python의 준비 실패, SIGSEGV 안내 줄
- 도구 찾기: 세 묶음의 순서, PATH의 `/usr/bin` 건너뛰기, `g++`가 clang이면 거절, `xcode-select`·`java_home`이 실패하면 대리 명령을 쓰지 않음, 상대 PATH 무시
- 실제 도구(있을 때만): 다섯 언어로 두 수 더하기를 실행해 통과와 다름 확인
- 패널: 풀기 상황에서만 언어 Select, 고르면 `language.set`과 예정 경로 변경, [풀기]가 언어를 함께 보냄
- 네트워크 검사, `orca plugin test`·`check`·`validate`, 타입 검사

## 6. 남기는 것

모듈 나누기, 문구. 단, 컴파일·실행 인자와 도구 찾는 순서는 바꾸려면 먼저 말한다.

# PS Workbench: Programmers

> Following Programmers' answers (below), it looks only at the address and title of an open public coding-test practice tab and reads no page.

## What it does

It follows an open Programmers coding-test practice problem tab (`school.programmers.co.kr/learn/courses/30/lessons/<number>`). Other courses and tests are not followed. It looks only at the tab's address and title and **never reads the page**. You pick the level and put in the starter code and the samples yourself.

1. **Solve** makes the file and opens it. The file starts with a source line and a note (`#` in Python):
   ```
   // 출처: 프로그래머스 코딩 테스트 연습, https://school.programmers.co.kr/learn/challenges
   // 프로그래머스 편집기의 초기 코드를 이 줄 아래에 붙여 넣으세요. 풀이를 공개할 때는 위의 출처를 남겨 두세요.
   ```
   (source: Programmers coding test practice; paste the editor's starter code below this line, and keep the source when you publish the solution). The function's shape (parameters and types) differs per problem, so paste the site editor's starter code as it is. In BaekjoonHub's layout the first Solve of a new problem asks for the level (Lv. 0 to 5, or unknown) and remembers it; unknown makes the review file.
2. **Add sample**: put the arguments, separated by commas, in `인자` (e.g. `[1, 5, 2], [[2, 5, 3]]`) and the value it returns in `결과` (e.g. `[5, 6, 3]`). Values are JSON (arrays, strings, numbers, `true`/`false`, `null`). With `결과` left empty, a whole row of the sample table pasted into `인자` is split on saving, the last cell being the result (when the cells arrive split by tabs, which may depend on the browser). Numbers are saved and compared as written.
3. **Run** calls `solution` with each sample's arguments and compares what it returns with the result. What the solution prints is shown as "출력" (output) and never decides the verdict.

| | BaekjoonHub layout | Simple layout |
|---|---|---|
| New problem | `프로그래머스/lv<level>/<number>. <title>/<title>.<ext>` | `programmers/<number>.<ext>` |
| Problem committed before | `복습/프로그래머스/<number>.<ext>` | none (the file there is opened) |
| Samples | `복습/예제/프로그래머스/<number>/` | `programmers/samples/<number>/` |

- Auto decides per site: BaekjoonHub's layout when there is a `프로그래머스/` folder. With a folder set, the simple layout's folder is `<folder>/programmers`. The same number on BOJ stays apart.
- Languages: C++ (`.cpp`), Java, Python 3 and JavaScript. When the remembered language is C, Programmers makes C++ and leaves what is remembered alone.
- Types taken
  - C++: `int`, `long`, `long long`, `double`, `bool`, `char`, `string`, `vector<…>` (nested)
  - Java: `int`, `long`, `double`, `boolean`, `char`, `String`, arrays (nested)
  - anything else (`pair`, `map`, `List`, `Integer` …) is named with its line before anything runs
  - Python and JavaScript get the JSON values as they are
- Comparing: arrays in order, strings exactly; integers exactly at any size; floats are equal when `|a − b| ≤ max(1e-6, 1e-6 × max(|a|, |b|))`. C++ and Java compare as floats when the declared return type is `double`; Python and JavaScript when the result's number has a point or an exponent.
- Compiling: C++ `g++ -std=gnu++17 -O2`, Java `javac --release 11` (`Solution.java` with a `Main.java` that calls it).
- Not supported: running C (the file can be opened), input/output problems (no `solution` function), SQL problems.
- JavaScript reads values with `JSON.parse`, so integers past 2^53 may not be exact.

## When you publish a solution

Programmers asks that a published solution be for non-commercial, non-profit use only and name its source: "프로그래머스 코딩 테스트 연습, https://school.programmers.co.kr/learn/challenges". Keep the source line at the top of each new file. The samples stay out of git through each problem samples folder's `.gitignore`.

## What it reads of a page

| When | What |
|---|---|
| Every 5 s while the panel is visible, and on a button or the shortcut | the addresses and titles of the tabs; no page is read |

## Programmers' answer (2026-12-02, help-center chat)

- A third-party tool reading the page's DOM to extract the level or the examples: hard to allow, even for non-profit personal study
- Checking samples locally against problem information extracted that way: counts as an outside solving and verification environment, hard to allow
- The user checking the level themselves and using it in local folder names: fine
- A general local test tool that does not access or read Programmers pages, where the user picks the level and types the samples: may be provided; users publishing solutions should be told to name the source, for non-commercial use only

Page reading was removed accordingly. Asked next about looking at the tab's address and title, Programmers answered the same day:

- Looking only at the basic information of a browser tab the user opened (its URL and title), without accessing the page body or sending separate requests to the server, to make local folder and file names, is fine for the public "coding-test practice" pages

## Terms

Programmers' member terms (in force from 2026-05-16), article 19 ⑤ 10, forbid "unauthorized copying, transmission, distribution, crawling, scraping and the like of the site's content, information, UI". So this feature reads no page (see Programmers' answer above).


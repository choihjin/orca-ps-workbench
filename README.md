# PS Workbench for Orca

A sidebar panel for solving Baekjoon (BOJ) and Programmers problems inside [Orca](https://github.com/stablyai/orca). It follows the problem tab you have open, makes the solution file, and runs the samples on this computer.

![PS Workbench](assets/store/cover.png)

[한국어](README.ko.md)

> **Good to know**
> - Not a tool provided or run by Baekjoon Online Judge (BOJ), solved.ac or Programmers. It is a third-party tool made by an individual, not affiliated with them.
> - **Use the samples only for studying on your computer.** Do not upload files with samples to a public repository (GitHub and the like) or redistribute them. The plugin puts a `.gitignore` in each problem's samples folder so that git leaves them out ([Storage layout](#storage-layout)).
> - It never submits and sends no requests to the sites. It reads a page only from a tab you opened, when you press a button (see the table below).
> - Run compiles and runs **your own code on this computer, with your user's access**.

## Install

1. In Orca's Settings → Plugins, find **PS Workbench** and install it. If it is not listed yet, choose **Add plugin → From a Git URL…** and paste `https://github.com/choihjin/orca-ps-workbench`. To pick a version, add it at the end, like `#v1.0.1`.
2. Orca shows the access the plugin asks for ([Permissions](#permissions)). Approve it to turn the plugin on.
3. A **PS Workbench** panel appears in the right sidebar. If it does not, press [패널 열기] (open panel) in Settings → Plugins → PS Workbench.
4. Install the compiler or interpreter of the languages you use ([Languages](#languages)). C++ needs `brew install gcc`.

## First steps

### BOJ

1. Open the folder that will hold your solutions as an Orca workspace. With a `백준/` folder in it, files go in BaekjoonHub's layout; otherwise in a `boj/` folder ([Storage layout](#storage-layout)).
2. Open the problem in a tab of Orca's **built-in browser** (e.g. `https://www.acmicpc.net/problem/1000`). The panel shows its number and title.

   ![The panel beside a BOJ problem tab](assets/store/1-problem.jpg)

3. Pick the `언어` (language) and press **[풀기]** (Solve): the solution file is made and opened in the editor.

   ![The panel of a new problem with the language picked](assets/store/3-language.jpg)

4. Press **[예제 가져오기]** (Get samples) to save the tab's samples, or [+] to add one yourself.
5. Write the solution, **save** it and press **[실행]** (Run) or `⌥⌘Enter`: each sample's result is shown.

   ![The solution file and the run's results](assets/store/2-run.jpg)

6. Submit on the site yourself.

### Programmers

1. Open a **coding-test practice** problem in Orca's built-in browser (`school.programmers.co.kr/learn/courses/30/lessons/<number>`).
2. Press **[풀기]** (Solve) and a new file opens. In BaekjoonHub's layout (with a `프로그래머스/` folder), pick the `레벨` (level) first and press [풀기] again.
3. **Paste the site editor's starter code under the source line** at the top of the file, and solve.
4. Put the arguments and the result in **[예제 추가]** (Add sample), e.g. `[1, 5, 2], [[2, 5, 3]]` and `[5, 6, 3]`.
5. Press **[실행]** (Run): what `solution` returns is compared with the result, and what the solution printed is shown as "출력" (output).

   ![The panel beside a Programmers problem tab, with a run's results](assets/store/4-programmers.jpg)

## When stuck

| When | Then |
|---|---|
| The panel says "백준이나 프로그래머스 문제 탭을 여세요" (open a problem tab) | Open the problem in Orca's **built-in browser** and keep that tab in front. Tabs of other browsers such as Chrome are not seen |
| No panel | In Settings → Plugins, check that PS Workbench is on and approved, then press [패널 열기] (open panel) |
| "…를 찾지 못했습니다" (… not found) | Install that language's tool ([Languages](#languages)); the message says where it looked and how to install it |
| C++ compile error about `bits/stdc++.h` | Homebrew GCC is needed, not clang (`brew install gcc`) |
| A fix changes nothing | **Save** the file: the saved file is what runs |
| "초기 코드를 붙여 넣은 뒤 실행하세요" (paste the starter code first, Programmers) | Paste the site editor's starter code and save |
| "solution 함수를 찾지 못했습니다" (no solution function, Programmers) | Input/output problems cannot run here |
| "레벨을 고르세요" (pick the level, Programmers) | Look up the problem's level on the site and pick it in the panel's `레벨` box |
| "이미 다른 예제가 저장돼 있습니다" (other samples are saved) | Delete the files in the samples folder the message names, and press again |

## What it does

- **Current problem**: follows the BOJ or Programmers problem in front among your Orca tabs. On the submit or status page it keeps the last one, so you can run again.
- **Solve**: makes the solution file where the [storage layout](#storage-layout) puts it, and opens it. Pick the language of a new file in the panel's `언어` box; the last pick is remembered. A file that exists is only opened, whatever its language.
- **Get samples**: when pressed, saves the samples of that problem's tab into the layout's samples folder. You can add samples by hand; one without an output is not judged.
- **Run** (`⌥⌘Enter`): **compiles and runs your saved file on this computer** and shows, per sample, pass / different / timeout / runtime error / too much output. The file's extension decides the language.

## Languages

| Language | New file (백준 folder) | New review file | Run as | Tools |
|---|---|---|---|---|
| C++17 (default) | `.cc` (`.cpp` in the simple layout) | `.cpp` | `.cc`, `.cpp` | `g++-<n>`, or a `g++` that is GCC |
| C11 | `.c` | `.c` | `.c` | `gcc-<n>` or `gcc` |
| Python 3 | `.py` | `.py` | `.py` | `python3` |
| Java 11 | `.java` | `.java` | `.java` | `javac`, `java` |
| JavaScript (Node.js) | `.js` | `.js` | `.js` | `node` |

- The file is copied into a temporary folder as `Main.<ext>` and compiled and run with BOJ's options. The Java template's class is `Main`.
- Tools are looked for in `PATH`, `/opt/homebrew/bin`, then `/usr/local/bin`; Java asks `/usr/libexec/java_home` first. macOS's stand-ins in `/usr/bin` (which open an install dialog) are used only when the developer tools are installed, and `/usr/bin/g++` (clang) is never used.
- When a tool is missing, nothing runs and the panel says where it looked and how to install it. For example: C++ `brew install gcc`, C `xcode-select --install` (or `brew install gcc`), Python `brew install python`, Java a JDK 11 or newer (e.g. `brew install openjdk`, then link it as Homebrew says), Node.js `brew install node`.

## Storage layout

| | BaekjoonHub layout | Simple layout |
|---|---|---|
| New problem | `백준/<tier>/<number>. <title>/<title>.<ext>` (BaekjoonHub's names) | `boj/<number>.<ext>` |
| Problem committed before | `복습/<number>.<ext>` | none (the file there is opened) |
| Samples | `복습/예제/<number>/` | `boj/samples/<number>/` |
| Page read on Solve | the tier of a new problem | nothing |

- The default is **auto**: BaekjoonHub's layout when the workspace (or the folder you set) has a `백준/` folder, the simple one otherwise.
- With a folder set, every path of BaekjoonHub's layout sits under `<folder>/` (e.g. `<folder>/백준/…`). In the simple layout the folder takes the place of `boj` (with `ps`, `ps/1000.cpp` and samples in `ps/samples/`). The simple layout of Programmers uses `<folder>/programmers`.
- The settings are one for the whole plugin, so they apply to every workspace; auto decides per workspace.
- A folder that is a file, or that passes through a symbolic link, shows a notice in the panel and nothing is made.
- In Orca's Settings > PS Workbench you can set `저장 방식` (auto / BaekjoonHub / simple) and `폴더` (a folder inside the workspace; empty means the layout's default). Changing them moves no files.
- BaekjoonHub's layout tells problems solved before from git commits. Without git or a commit it skips that, and everything else works.
- When samples are saved and on Run, each problem's samples folder (e.g. `복습/예제/1000/`, `boj/samples/1000/`) gets a `.gitignore` holding `*`, so git leaves out the samples and the file itself. Being right beside the samples, it holds whatever `.gitignore` sits further up. A `.gitignore` already in its place is left as it is. Apart from that it writes no settings file into your repository.
- If samples were committed already, take them out with `git rm -r --cached 복습/예제` (or `boj/samples`, `programmers/samples`) and commit. What was pushed before stays in the history.

## Programmers

It also follows an open Programmers **coding-test practice** problem tab (`school.programmers.co.kr/learn/courses/30/lessons/<number>`). It looks only at the tab's address and title and **never reads the page**. You pick the level and put in the starter code and the samples yourself.

1. **Solve** makes the file and opens it. Paste the site editor's starter code under the source line at its top. In BaekjoonHub's layout (with a `프로그래머스/` folder) the first Solve asks for the level.
2. **Add sample**: put the arguments (e.g. `[1, 5, 2], [[2, 5, 3]]`) and the result (e.g. `[5, 6, 3]`) in as JSON.
3. **Run** calls `solution` with each sample's arguments and compares what it returns with the result. C++, Java, Python 3 and JavaScript are supported.

When you publish a solution, do so for non-commercial use only and keep the source at the top of the file (프로그래머스 코딩 테스트 연습, https://school.programmers.co.kr/learn/challenges). Paths, types taken, comparison rules and what is not supported are in [docs/programmers.md](docs/programmers.md).

## What it reads of a page

| When | What |
|---|---|
| Every 5 s while the panel is visible, and on a button or the shortcut | the addresses and titles of the tabs; no page is read |
| Solve, on a new problem in BaekjoonHub's layout | the number of the tier on that problem's open tab |
| Get samples | the sample boxes and the number of the tier on that problem's open tab |
| A Programmers problem | only the tab's address and title (coding-test practice pages); no page is read |

## What it does not do

- It never submits, and never fills in a field of the site.
- It does not read problem statements or results, and does not touch cookies or sign-ins.
- It sends no requests to any site (`src/no-network.test.ts` checks that there is no network code).
- It sends no code or problems to an agent or LLM.
- It does not overwrite or delete files, and does not commit.

## About the sites' rules

BOJ's [rules](https://help.acmicpc.net/rule) forbid indiscriminate web scraping and automated submission. Before publishing, I asked the operator (Day1 Company · Baekjoon Online Judge) about how this plugin works, and they answered on 2026-12-02: reading the samples and the tier from a problem page the user opened, on an explicit action, and saving them on the user's computer for personal study is not subject to sanctions **within the functions and scope described**. With no automated submission, the limits on submission tools do not apply. This is not an approval of web scraping in general or of features added later; automated collection, bulk downloads or automated submission would need a new review.

What they asked for, and where this plugin stands:

| Asked | Here |
|---|---|
| Read only problems the user opened, only on an explicit action | the open tab's page is read only on [풀기] (Solve, a new problem's tier) and [예제 가져오기] (Get samples); the 5 s check and the shortcut look at tab addresses and titles only |
| No crawling many problem pages, no bulk collection | none |
| No unnecessary requests or load | sends no requests to the site |
| Never send samples or related information to an external server or a third party | never sent |
| Tell users not to upload files with samples to public repositories or redistribute them | the notice at the top, and the samples folder's `.gitignore` ([Storage layout](#storage-layout)) |
| No access to login information, cookies or other credentials | none |
| Nothing that bypasses normal use or affects operation | none |
| Say clearly that it is a third-party tool, not BOJ's own | the top of this README, the plugin's description |

The tier is solved.ac's information, so solved.ac's [terms](https://solved.ac/en/tos) (in force from 2026-11-18; the version in force from 2026-12-07 is the same on these points) were checked separately.

- Article 11 ② 6 forbids "putting excessive load on the service or collecting information in bulk by automated means". This plugin sends no requests to solved.ac and reads only the one tier shown on the BOJ problem page you opened, when you press a button.
- Article 15 ② says the rights to problem levels, tags and the like belong to solved.ac's operator, and ⑤ lets users use that information for non-commercial purposes, with the operator's explicit prior permission needed for commercial use. This plugin uses the tier only to name folders for personal study; using it commercially needs permission first.
- Article 12 and the [developer terms](https://solved.ac/developer-terms) are about apps using solved.ac's API, which this plugin does not use. The [usage rules](https://solved.ac/rules) are about difficulty contributions, comments, source code ethics and events.

This is a reading of the terms, not a confirmation from solved.ac's operator. The first Solve of a new problem reads the tier once. If in doubt, make the file of a new problem in BaekjoonHub's layout yourself instead of pressing Solve, and the tier is not read.

Programmers' member terms (in force from 2026-05-16), article 19 ⑤ 10, forbid unauthorized copying, transmission, distribution, crawling and scraping of the site's content, information and UI. I asked Programmers about this plugin and got two answers on 2026-12-02:

- Reading the page (its DOM) to extract the level or the examples, and checking samples locally against information extracted that way, are hard to allow. So this plugin reads no Programmers page.
- A local test tool where the user picks the level and types the samples, without reading its pages, may be provided; users publishing solutions should be told to name the source, for non-commercial use only.
- Looking only at the basic information of a tab the user opened (its address and title), without accessing the page body or sending requests to the server, to name local folders and files, is fine for the public "coding-test practice" pages.

## Needs

- Orca 1.4.255 or newer on macOS (nothing else was tried)
- The tools of the languages you use (see [Languages](#languages)). C++ needs Homebrew GCC (`brew install gcc`): clang has no `<bits/stdc++.h>`, which the template includes.
- An Orca workspace; it need not be a Git repository
- On Windows, Run does not work (programs are stopped differently there)

## Limits

- It runs the **saved** file; unsaved edits are unknown to it.
- 5 s per sample, 100 s in all, 1 MiB of output. These are not BOJ's limits.
- "Different" can still be right when a problem has several answers.
- Running here is not running on BOJ:
  - no per-language time multipliers (BOJ gives Python ×3+2 s, and so on);
  - the stack is about 8 MB, so deep recursion can fail here first (C, C++ and Python end with SIGSEGV, Node with `RangeError`); Java runs with `-Xss512m` and is not affected;
  - macOS cannot link statically, so `-static` is left out, and so are Java's memory sizes; `javac` gets `--release 11`;
  - Node gets `--stack-size=7800` instead of BOJ's 65536, and first reads a file that makes standard output blocking, so `process.exit()` does not cut the output;
  - the tools are this computer's (Python 3.10, for one, calls 3.13 syntax a syntax error).
- A tier shows only after a press has read it; when the page has none, you pick it.
- While the tabs cannot be read, only files that exist can be opened and run.
- A child your program moves to another session (`setsid`) is not killed by the limits. If Orca is killed during a run, your program may keep running.
- A new, uncommitted file in its final place can stop a later `git pull` that brings the same path.

## Permissions

`workspace:read` (find the focused workspace), `workspace:write` (open files in the editor), `storage:own` (the last problem of each site, BOJ tier numbers, Programmers levels picked, the file picked, the language picked), `settings:own` (the layout and folder in Orca's Settings). The worker runs `git`, the `orca` CLI, compilers and interpreters, commands that tell what a tool is (`--version`, `xcode-select -p`, `/usr/libexec/java_home`) and **your own program** with your user's access, never through a shell.

## Development

```sh
orca plugin validate .
orca plugin test .
orca plugin check .
```

Folder names follow the table of [BaekjoonHub](https://github.com/BaekjoonHub/BaekjoonHub) (MIT). The tier marks (`assets/tier`) are drawn for this plugin, not solved.ac's artwork; `python3 tools/tier-marks.py` redraws them on macOS.

## License

MIT

// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
import type { ProgrammersLevel, Site } from './sites'

export type { ProgrammersLevel, Site }
export type Tier = 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Diamond' | 'Ruby'
export type TierChoice = Tier | 'unknown'
/** A Programmers level the person picks; `unknown` makes the review file. */
export type LevelChoice = ProgrammersLevel | 'unknown'
export type LanguageId = 'cpp' | 'c' | 'python' | 'java' | 'javascript'

export type FailureCode =
  | 'no-workspace' | 'moved' | 'bad-layout' | 'no-git' | 'bad-input' | 'path' | 'problem-changed' | 'tier-required' | 'choose-file'
  | 'no-title' | 'no-tab' | 'cli' | 'bad-samples' | 'conflict' | 'no-samples' | 'no-source' | 'compile' | 'no-compiler' | 'busy' | 'failed'
  | 'level-required'
export type Failure = { ok: false; code: FailureCode; message: string; detail?: string }
export type Result<T> = { ok: true; value: T } | Failure

/**
 * The problem of the tab the person is on. `level`: for BOJ solved.ac's number, once a press has read it; for Programmers
 * the level the person picked (0 to 5).
 */
export type ProblemView = { site: Site; id: string; title: string | null; level: number | null }
/** Why no problem is shown (`none`, `several`), or that the tabs could not be read and this is the last one (`cli`). */
export type Hint = 'none' | 'several' | 'cli'
/**
 * The file [풀기] would open or make; `choices` when there are several to pick from. `makesFile`: [풀기] would make a new file.
 * `needsTier`: [풀기] needs the tier (BOJ) or the level (Programmers) first.
 */
export type SourceView = { path: string | null; exists: boolean; savedAt: number | null; needsTier: boolean; choices: string[]; makesFile: boolean }
export type SampleView = { name: string; hasOutput: boolean }
export type PanelView = {
  root: string
  problem: ProblemView | null
  hint: Hint | null
  /** Why the tabs could not be read. */
  reason: string | null
  source: SourceView | null
  samples: SampleView[]
  /** Why the problem's files could not be read. */
  issue: string | null
  /** The last run of this workspace, while the worker remembers it. */
  run: RunView | null
  /** What a new file is written in; one for the whole plugin. */
  language: LanguageId
  /** Where solutions are kept here, from Orca's settings and the workspace; null while `layoutIssue` says why it cannot be. */
  layout: { site?: Site; kind: 'hub' | 'simple'; base: string; auto: boolean } | null
  layoutIssue: string | null
}

export type SampleResultView = {
  name: string
  /** `skipped`: it has no expected output. `not-run`: the time for all of them was over. */
  status: 'pass' | 'diff' | 'timeout' | 'runtime' | 'output-limit' | 'skipped' | 'not-run'
  line?: number
  expected?: string
  actual?: string
  exitCode?: number | null
  signal?: string | null
  stderr: string
  /** What a Programmers solution printed; the verdict never comes from it. */
  output?: string
}
/** What it runs may no longer be what a panel shows. `savedAt` is when the file it compiled was saved. */
export type RunView = {
  /** When this was said (ms); of two, the later holds. */
  at: number
  root: string
  site: Site
  id: string
  path: string | null
  savedAt: number | null
  running: boolean
  /** Why it ended without results, and the compiler's output. */
  message?: string
  detail?: string
  results: SampleResultView[]
}

/** `opened` is false when Orca could not show the file; it is there all the same. */
export type SolveValue = { path: string; created: boolean; opened: boolean; view: PanelView }
export type FetchValue = { saved: string[]; same: string[]; view: PanelView }
export type PasteValue = { saved: string[]; view: PanelView }

declare module 'orca' {
  interface PluginRequests {
    /** Reads the list of tabs (addresses and titles), never a page. */
    'tab.current': { output: Result<PanelView> }
    // `root` and `id` are what the panel shows: a request for another workspace or problem than the tab's is refused.
    /** `language`: what a new file is written in, as the panel showed it; without it, the one remembered. */
    // `site` is BOJ when it is not given. `tier` is for BOJ, `level` for Programmers.
    'solve.start': { input: { root: string; site?: Site; id: string; tier?: TierChoice; level?: LevelChoice; file?: string; language?: LanguageId }; output: Result<SolveValue> }
    /** Programmers samples are not fetched: they are put in by hand. */
    'samples.fetch': { input: { root: string; site?: Site; id: string }; output: Result<FetchValue> }
    /** An empty `output` saves the input alone, which is not judged. For Programmers: the arguments and the result, as JSON. */
    'samples.save': { input: { root: string; site?: Site; id: string; input: string; output: string }; output: Result<PasteValue> }
    'run.start': { input: { root: string; site?: Site; id: string; file?: string }; output: Result<RunView> }
    'run.stop': { output: Result<null> }
    /** Remembers the language for new files; `root` is the workspace whose view comes back. */
    'language.set': { input: { root: string; language: LanguageId }; output: Result<PanelView> }
  }
  interface PluginPanelEvents {
    /** Posted while a run goes on, and once when it ends. */
    'run.update': RunView
  }
}

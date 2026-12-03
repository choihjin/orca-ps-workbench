import { join } from 'node:path'
import type { HarnessLanguage } from './harness'
import { parseArguments, parseJson, splitTableRow, stringifyJson } from './jsonValue'
import { DEFAULT_LANGUAGE, isLanguageId, languageById, languageOfPath } from './languages'
import { type Layout, needsTitle, resolveLayout, reviewPath, samplesDir } from './layout'
import { isTitleName, toHubName } from './naming'
import { CliError, type OrcaCli } from './orca-cli'
import type { Failure, FailureCode, FetchValue, LanguageId, LevelChoice, PanelView, PasteValue, Result, RunView, SampleResultView, SampleView, SolveValue, SourceView, TierChoice } from './protocol'
import type { FunctionSample, Runner, RunOutcome, SampleInput } from './runner'
import { FETCH_EXPRESSION, isSampleText, parseFetched, parseLevel, planFetched, planPasted, sampleOrder, TIER_EXPRESSION } from './samples'
import { placeholderFor } from './signature'
import { hostSite, isProblemIdOf, isProgrammersLevel, isSite, type Site } from './sites'
import { decideSolve, type SolvePlan } from './solve'
import { type Last, type Lasts, matchProblemTab, openProblemIds, type Resolved, resolveProblem, type Tab } from './tabs'
import { isLevel, tierOf } from './tier'
import { PathRejected, type WorkspaceFiles } from './workspace-files'

export type Focus = { workspaceId: string; root: string }
export type ServiceDeps = {
  /** The focused workspace, when it is on this computer. */
  focus(): Promise<Focus | null>
  files: WorkspaceFiles
  /** Whether git has code for the problem under `<dir>/백준` (or 프로그래머스); false without git, repository or commit; null when git failed. */
  committed(dir: string, id: string, site: Site): Promise<boolean | null>
  /** Orca's settings for this plugin: `layout` and `folder`. */
  settings: { get(key: string): Promise<unknown> }
  platform: string
  cli: OrcaCli
  runner: Runner
  store: { get(key: string): Promise<unknown>; set(key: string, value: string): Promise<void> }
  openEditor(workspaceId: string, path: string): Promise<void>
  onRunUpdate(v: RunView): void
  /** The sites followed; one not here is not shown, remembered or worked on. Both unless told. */
  sites?: readonly Site[]
}
/**
 * `root`, `site` and `id` are what the person was looking at; a request for another workspace or problem than the tab's is
 * refused. `site` is BOJ when it is not given.
 */
export type Service = {
  current(): Promise<Result<PanelView>>
  /** `language`: what a new file is written in; without it, the one remembered. `tier` is for BOJ, `level` for Programmers. */
  solve(root: string, id: string, tier: TierChoice | null, file: string | null, language?: LanguageId | null, site?: Site, level?: LevelChoice | null): Promise<Result<SolveValue>>
  /** Remembers the language for new files, whatever else happens, and answers with the view of `root`. */
  setLanguage(root: string, language: LanguageId): Promise<Result<PanelView>>
  fetchSamples(root: string, id: string, site?: Site): Promise<Result<FetchValue>>
  pasteSample(root: string, id: string, input: string, output: string, site?: Site): Promise<Result<PasteValue>>
  /** `file`: the person's pick when the problem has several. */
  run(root: string, id: string, file: string | null, signal: AbortSignal, site?: Site): Promise<Result<RunView>>
  /** Runs the problem of the tab in front; answers with one line for the person. */
  runShortcut(): Promise<string>
  stop(): void
  /** Resolves once no run is going on, its cleaning up included. */
  idle(): Promise<void>
}

const MAX_TITLE = 300

const ok = <T>(value: T): Result<T> => ({ ok: true, value })

// Thrown inside a request and answered as its failure.
class Refused extends Error {
  failure: Failure
  constructor(code: FailureCode, message: string, detail?: string) {
    super(message)
    this.failure = { ok: false, code, message, ...(detail === undefined ? {} : { detail }) }
  }
}

function asFailure(error: unknown): Failure {
  if (error instanceof Refused) return error.failure
  const message = error instanceof Error ? error.message : String(error)
  if (error instanceof PathRejected) return { ok: false, code: 'path', message }
  if (error instanceof CliError) return { ok: false, code: 'cli', message }
  return { ok: false, code: 'failed', message }
}

async function guarded<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await work()
  } catch (error) {
    return asFailure(error)
  }
}

const problemChanged = (): Refused => new Refused('problem-changed', '문제가 바뀌었습니다. 확인하고 다시 누르세요.')
const movedPage = (error: unknown): boolean => error instanceof CliError && error.code === 'browser_expected_url_mismatch'

function parseLast(raw: unknown, site: Site): Last | null {
  if (typeof raw !== 'string') return null
  try {
    const { id, title } = JSON.parse(raw) as Record<string, unknown>
    if (typeof id !== 'string' || !isProblemIdOf(site, id)) return null
    if (title !== null && (typeof title !== 'string' || title.length > MAX_TITLE)) return null
    return { site, id, title }
  } catch {
    return null
  }
}

/** The tabs of a workspace and the problem they give. `failed`: why the tabs could not be read; `resolved` is the last problem then. */
type Look = { tabs: readonly Tab[]; resolved: Resolved; failed: string | null }
type Problem = { site: Site; id: string; title: string | null; tab: Tab | null }
type Here = { focus: Focus; look: Look; problem: Problem; layout: Layout }

// A Programmers sample as pasted: the arguments and the result, each JSON, kept with numbers as written. A table row pasted
// whole into the arguments (cells split by tabs, the result last) is split.
function functionSample(input: string, output: string): { input: string; output: string | null } {
  let args = input
  let result = output
  if (result.trim() === '') {
    const row = splitTableRow(input)
    if (row !== null) ({ args, result } = row)
  }
  // No arguments with a result: a solution that takes none.
  const parsed = args.trim() === '' && result.trim() !== '' ? { ok: true as const, args: [] } : parseArguments(args)
  if (!parsed.ok) throw new Refused('bad-input', `인자를 읽지 못했습니다. ${parsed.reason}`)
  if (result.trim() === '') return { input: stringifyJson({ kind: 'array', items: parsed.args }), output: null }
  const value = parseJson(result)
  if (!value.ok) throw new Refused('bad-input', `결과를 읽지 못했습니다. ${value.at + 1}번째 글자: ${value.reason}`)
  return { input: stringifyJson({ kind: 'array', items: parsed.args }), output: stringifyJson(value.value) }
}

export function createService(d: ServiceDeps): Service {
  const { files } = d
  const sites: readonly Site[] = d.sites ?? ['boj', 'programmers']
  const on = (site: Site): boolean => sites.includes(site)
  const SITE_NAMES: Record<Site, string> = { boj: '백준', programmers: '프로그래머스' }
  const tabHint = `${sites.map((s) => SITE_NAMES[s]).join('이나 ')} 문제 탭을 여세요.`
  const offSite = (site: Site): Refused => new Refused('bad-input', `${site === 'programmers' ? '프로그래머스' : '백준'}는 이 버전에서 쓰지 않습니다.`)
  let running: { stop: AbortController; done: Promise<unknown> } | null = null
  let lastRun: RunView | null = null

  // What is remembered or shown along the way is a convenience: failing at it does not undo the work.
  const known = new Map<string, string>()
  async function recall(key: string): Promise<unknown> {
    return known.get(key) ?? (await d.store.get(key).catch(() => null))
  }
  async function remember(key: string, value: string): Promise<void> {
    if (known.get(key) === value) return
    known.set(key, value)
    await d.store.set(key, value).catch(() => {})
  }
  // The keys BOJ had before sites stay as they were.
  const lastKey = (root: string, site: Site): string => (site === 'boj' ? `last:${root}` : `last:programmers:${root}`)
  const lastSiteKey = (root: string): string => `lastsite:${root}`
  // Programmers levels are only ever picked by hand; `plevel:` held levels a build that read pages may have stored.
  const levelKey = (id: string, site: Site): string => (site === 'boj' ? `level:${id}` : `pglevel:${id}`)
  const fileKey = (root: string, id: string, site: Site): string => (site === 'boj' ? `file:${root}:${id}` : `file:${root}:programmers:${id}`)
  const LANGUAGE_KEY = 'language'

  async function languageNow(): Promise<LanguageId> {
    const stored = await recall(LANGUAGE_KEY)
    return isLanguageId(stored) ? stored : DEFAULT_LANGUAGE
  }
  // Programmers has no C: a remembered C makes C++ there, and stays remembered.
  async function languageFor(site: Site): Promise<LanguageId> {
    const language = await languageNow()
    return site === 'programmers' && language === 'c' ? 'cpp' : language
  }

  async function levelOf(id: string, site: Site): Promise<number | null> {
    const raw = await recall(levelKey(id, site))
    const level = typeof raw === 'string' ? Number(raw) : null
    if (site === 'programmers') return isProgrammersLevel(level) ? level : null
    return isLevel(level) ? level : null
  }

  function post(said: Omit<RunView, 'at'>): RunView {
    // Later than what was said before, even within a millisecond.
    const view = { ...said, at: Math.max(Date.now(), (lastRun?.at ?? 0) + 1) }
    lastRun = view
    try {
      d.onRunUpdate(view)
    } catch {
      // The request's own answer still carries the result.
    }
    return view
  }

  async function open(root?: string): Promise<Focus> {
    const focus = await d.focus()
    if (focus === null) throw new Refused('no-workspace', '이 컴퓨터에 있는 작업 공간을 먼저 여세요.')
    if (root !== undefined && focus.root !== root) throw new Refused('moved', '작업 공간이 바뀌었습니다. 확인하고 다시 누르세요.')
    return focus
  }

  // Read on every request, so a change in Settings holds from the next one. A setting that cannot be read is its default.
  // `forWriting`: settings that cannot be read stop a write; a view shows the defaults meanwhile.
  async function layoutOf(focus: Focus, site: Site, forWriting = false): Promise<{ ok: true; layout: Layout } | { ok: false; issue: string }> {
    let unreadable = false
    const [setting, folder] = await Promise.all(['layout', 'folder'].map((key) => d.settings.get(key).catch(() => { unreadable = true; return undefined })))
    if (unreadable && forWriting) return { ok: false, issue: '설정을 읽지 못했습니다. 잠시 뒤 다시 누르세요.' }
    const r = await resolveLayout(setting, folder, (base, marker) => files.isHubDir(focus.root, base, marker), site)
    if (!r.ok) return r
    // Nothing is read or written through a folder that is a file or leads out of the workspace.
    const wrong = await files.checkBase(focus.root, r.layout.base)
    if (wrong === null) return r
    const why = wrong === 'link' ? '설정의 폴더에 심볼릭 링크가 있습니다' : '설정의 폴더가 폴더가 아닙니다'
    return { ok: false, issue: `${why}: ${r.layout.base}. Orca 설정 > PS Workbench에서 고치세요.` }
  }
  async function placed(focus: Focus, site: Site): Promise<Layout> {
    const r = await layoutOf(focus, site, true)
    if (!r.ok) throw new Refused('bad-layout', r.issue)
    return r.layout
  }
  // The simple layout keeps no history, so git is never asked there.
  const committedIn = (focus: Focus, layout: Layout, id: string): Promise<boolean | null> =>
    layout.kind === 'simple' ? Promise.resolve(false) : d.committed(join(focus.root, layout.base), id, layout.site ?? 'boj')

  // Reads the list of tabs (addresses and titles), never a page.
  // The latest lookup of each workspace: an older one that ends later does not set the last problem.
  const lookups = new Map<string, number>()
  async function lookAt(focus: Focus): Promise<Look> {
    const mine = (lookups.get(focus.root) ?? 0) + 1
    lookups.set(focus.root, mine)
    const seen = await recall(lastSiteKey(focus.root))
    // A site turned off has no last problem, and its tabs are as if they were not there.
    const lasts: Lasts = {
      boj: on('boj') ? parseLast(await recall(lastKey(focus.root, 'boj')), 'boj') : null,
      programmers: on('programmers') ? parseLast(await recall(lastKey(focus.root, 'programmers')), 'programmers') : null,
      seen: isSite(seen) && on(seen) ? seen : null,
    }
    let tabs: readonly Tab[]
    try {
      tabs = (await d.cli.listTabs(focus.root)).filter((t) => {
        const site = hostSite(t.url)
        return site === null || on(site)
      })
    } catch (error) {
      if (!(error instanceof CliError)) throw error
      // Without tabs: the last problem of the site seen last.
      return { tabs: [], failed: error.message, resolved: resolveProblem([], lasts) }
    }
    const resolved = resolveProblem(tabs, lasts)
    const latest = (): boolean => lookups.get(focus.root) === mine
    if (resolved.kind === 'problem' && resolved.from !== 'last' && latest()) {
      // A Programmers title has no number to check it by: only one from a tab that has loaded is kept.
      const checked = resolved.site === 'boj' || resolved.tab?.loaded === true
      const title = checked && resolved.title !== null && resolved.title.length <= MAX_TITLE ? resolved.title : null
      await remember(lastKey(focus.root, resolved.site), JSON.stringify({ id: resolved.id, title }))
      // Asked again: a later look may have said another site while this one was writing.
      if (latest()) await remember(lastSiteKey(focus.root), resolved.site)
    }
    return { tabs, resolved, failed: null }
  }

  // The problem a press is for, once the tabs say it is still the one on the person's screen.
  async function press(root: string, id: string, site: Site): Promise<Here> {
    if (!on(site)) throw offSite(site)
    const focus = await open(root)
    const look = await lookAt(focus)
    const { resolved } = look
    if (resolved.kind !== 'problem' || resolved.site !== site || resolved.id !== id) throw problemChanged()
    return { focus, look, problem: resolved, layout: await placed(focus, site) }
  }

  type Group = TierChoice | `lv${number}` | null
  const decide = (focus: Focus, layout: Layout, problem: Problem, committed: boolean, tier: Group, file: string | null, language: LanguageId): Promise<SolvePlan> =>
    files.scanProblem(focus.root, layout, problem.id).then((scan) =>
      decideSolve({ id: problem.id, title: problem.title ?? '', committed, ...scan, tier, file, language: languageById(language), layout }))

  async function pickedFile(focus: Focus, problem: Problem): Promise<string | null> {
    const picked = await recall(fileKey(focus.root, problem.id, problem.site))
    return typeof picked === 'string' ? picked : null
  }

  // The level folder of a Programmers problem: the level picked now, or the one remembered. BOJ reads its tier on a press.
  async function groupOf(problem: Problem, level: LevelChoice | null = null): Promise<Group> {
    if (problem.site === 'boj') return null
    const chosen = level ?? (await levelOf(problem.id, 'programmers'))
    return chosen === null ? null : chosen === 'unknown' ? 'unknown' : `lv${chosen}`
  }

  // What [풀기] would do. null: git cannot tell whether the problem was solved before.
  async function planFor(focus: Focus, layout: Layout, problem: Problem, file: string | null, language: LanguageId): Promise<SolvePlan | null> {
    const committed = await committedIn(focus, layout, problem.id)
    if (committed === null) return null
    const remembered = await pickedFile(focus, problem)
    return decide(focus, layout, problem, committed, await groupOf(problem), file ?? remembered, language)
  }

  // A file the person picked that is no longer there is not swapped for another: they pick again.
  const gonePick = (file: string | null, plan: SolvePlan): boolean =>
    file !== null && (!(plan.kind === 'open' || plan.kind === 'create') || plan.path !== file)
  const pickAgain = (): Refused => new Refused('choose-file', '고른 파일이 없어졌습니다. 다시 고르세요.')

  async function sourceOf(focus: Focus, layout: Layout, problem: Problem, language: LanguageId): Promise<SourceView | null> {
    const plan = await planFor(focus, layout, problem, null, language)
    if (plan === null) return null
    const view: SourceView = { path: null, exists: false, savedAt: null, needsTier: false, choices: [], makesFile: true }
    if (plan.kind === 'needs-tier') return { ...view, needsTier: true }
    const choices = plan.choices ?? []
    if (plan.kind === 'choose') return { ...view, choices, makesFile: plan.makes }
    if (plan.kind === 'open') return { ...view, choices, path: plan.path, exists: true, savedAt: await files.savedAt(focus.root, layout, plan.path), makesFile: false }
    return { ...view, choices, path: namable(problem) || !needsTitle(layout, plan.path) ? plan.path : null }
  }

  const namable = (p: Problem): boolean => p.title !== null && isTitleName(toHubName(p.title))
  // Programmers samples are only those put in by hand (u1, u2 …); others could only have come from reading its page.
  const sampleNames = (saved: ReadonlyMap<string, string>, site: Site = 'boj'): string[] =>
    sampleOrder([...saved.keys()].flatMap((name) => (name.endsWith('.in') ? [name.slice(0, -'.in'.length)] : [])))
      .filter((name) => site === 'boj' || name.startsWith('u'))

  async function viewOf(focus: Focus, look: Look): Promise<PanelView> {
    const { resolved } = look
    const problem = resolved.kind === 'problem' ? resolved : null
    const language = await languageNow()
    const where = await layoutOf(focus, problem?.site ?? 'boj')
    const view: PanelView = {
      root: focus.root,
      problem: problem === null ? null : { site: problem.site, id: problem.id, title: problem.title, level: await levelOf(problem.id, problem.site) },
      hint: look.failed !== null ? 'cli' : resolved.kind === 'problem' ? null : resolved.kind, reason: look.failed,
      source: null, samples: [], issue: null, run: null, language,
      layout: where.ok ? where.layout : null, layoutIssue: where.ok ? null : where.issue,
    }
    if (problem !== null && where.ok) await fill(view, focus, where.layout, problem, await languageFor(problem.site))
    // Taken last: a run may have gone on while the files were read.
    // A run going on in another workspace is shown too, so it can be stopped from here.
    if (lastRun !== null && (lastRun.root === focus.root || lastRun.running)) view.run = lastRun
    return view
  }

  async function fill(view: PanelView, focus: Focus, layout: Layout, problem: Problem, language: LanguageId): Promise<void> {
    try {
      view.source = await sourceOf(focus, layout, problem, language)
      const saved = await files.listSamples(focus.root, layout, problem.id)
      view.samples = sampleNames(saved, problem.site).map((name): SampleView => ({ name, hasOutput: saved.has(`${name}.out`) }))
    } catch (error) {
      // One problem's files: the panel, and so every other problem, stays usable.
      view.issue = asFailure(error).message
    }
  }

  const pickTier = (why: string): Refused => new Refused('tier-required', `${why} 등급을 직접 고를 수도 있습니다. 모르면 "모름"을 고르면 복습 폴더에 만듭니다.`)

  // The number of the tier, from the page the person has open. null: the page says none.
  async function readLevel({ id, tab }: Problem): Promise<number | null> {
    if (tab === null) throw pickTier('티어를 읽으려면 문제 탭을 앞에 두고 다시 누르세요.')
    if (!tab.loaded) throw new Refused('no-tab', `${id}번 탭을 아직 불러오는 중입니다. 잠시 뒤 다시 누르세요.`)
    try {
      return parseLevel(await d.cli.evaluate(tab.pageId, tab.url, TIER_EXPRESSION))
    } catch (error) {
      if (movedPage(error)) throw problemChanged()
      if (error instanceof CliError) throw pickTier(`티어를 읽지 못했습니다(${error.message}). 다시 누르세요.`)
      throw error
    }
  }

  // The file of a problem that is new here: named after the tab's title, in the folder of its tier.
  async function newFile(here: Here, committed: boolean, tier: TierChoice | null, file: string | null, language: LanguageId): Promise<SolvePlan> {
    const { focus, problem, layout } = here
    if (problem.title === null) throw new Refused('no-title', '탭 제목에서 문제 이름을 얻지 못했습니다. 탭을 다시 불러오세요.')
    if (!namable(problem)) return { kind: 'create', path: reviewPath(layout, problem.id, languageById(language)) }
    let chosen = tier
    if (chosen === null) {
      const level = await readLevel(problem)
      if (level !== null) await remember(levelKey(problem.id, 'boj'), String(level))
      chosen = tierOf(level)
    }
    if (chosen === null) throw pickTier('이 페이지에는 티어가 없습니다.')
    return decide(focus, layout, problem, committed, chosen, file, language)
  }

  // A Programmers file named after the tab's title is made only from a tab that has loaded: its title has no number to
  // check it against. One without a level waits for the person to pick one.
  function programmersFile(here: Here, plan: SolvePlan, language: LanguageId): SolvePlan {
    const { problem, layout } = here
    if (plan.kind === 'choose' || (plan.kind === 'create' && !needsTitle(layout, plan.path))) return plan
    if (problem.tab === null) throw new Refused('no-tab', `${problem.id}번 탭이 없습니다. 프로그래머스 문제 탭을 앞에 두고 다시 누르세요.`)
    if (!problem.tab.loaded) throw new Refused('no-tab', `${problem.id}번 탭을 아직 불러오는 중입니다. 잠시 뒤 다시 누르세요.`)
    if (problem.title === null) throw new Refused('no-title', '탭 제목에서 문제 이름을 얻지 못했습니다. 탭을 다시 불러오세요.')
    // A title that cannot be a file name goes to the review folder, where no level is needed.
    if (!namable(problem)) return { kind: 'create', path: reviewPath(layout, problem.id, languageById(language)) }
    if (plan.kind === 'needs-tier') throw new Refused('level-required', '레벨을 고르세요. 모르면 "모름"을 고르면 복습 폴더에 만듭니다.')
    return plan
  }

  // Each sample of a problem, as the runner of its site takes it.
  const samplesOf = (saved: ReadonlyMap<string, string>, site: Site): SampleInput[] =>
    sampleNames(saved, site).map((name) => ({ name, input: saved.get(`${name}.in`) ?? '', expected: saved.get(`${name}.out`) ?? null }))

  async function runSamples(root: string, id: string, file: string | null, stop: AbortController, site: Site): Promise<Result<RunView>> {
    const { focus, problem, layout } = await press(root, id, site)
    const plan = await planFor(focus, layout, problem, file, await languageFor(site))
    if (plan === null) throw new Refused('no-git', 'git 기록을 읽지 못해 어떤 파일인지 정할 수 없습니다.')
    if (gonePick(file, plan)) throw pickAgain()
    if (plan.kind === 'choose') throw new Refused('choose-file', '풀이 파일이 여럿입니다. 먼저 고르세요.')
    if (plan.kind !== 'open') throw new Refused('no-source', '풀이 파일이 없습니다. 먼저 [풀기]를 누르세요.')
    const source = await files.resolveSource(focus.root, layout, plan.path)
    const language = languageOfPath(plan.path)!.id
    if (site === 'programmers' && language === 'c') throw new Refused('failed', 'C는 프로그래머스 로컬 실행을 지원하지 않습니다.')
    if (file !== null && plan.path === file) await remember(fileKey(focus.root, id, site), file)
    const of = { root: focus.root, site, id, path: plan.path, savedAt: await files.savedAt(focus.root, layout, plan.path) }
    const samples = samplesOf(await files.listSamples(focus.root, layout, id), site)
    // Samples saved before their folder had a .gitignore get one now; a run goes on without it.
    await files.keepSamplesOutOfGit(focus.root, layout, id).catch(() => {})
    if (samples.length === 0) throw new Refused('no-samples', site === 'boj' ? '먼저 예제를 가져오거나 붙여넣으세요.' : '먼저 예제를 추가하세요.')

    const results: SampleResultView[] = []
    post({ ...of, running: true, results: [] })
    let ended: Omit<RunView, 'at'> = { ...of, running: false, results, message: '실행하지 못했습니다.' }
    try {
      const onResult = (r: SampleResultView): void => {
        results.push(r)
        post({ ...of, running: true, results: [...results] })
      }
      // A Programmers sample is the JSON of the arguments and of the result.
      const fnSamples = (): FunctionSample[] => samples.map((s) => ({ name: s.name, args: s.input, expected: s.expected }))
      const outcome: RunOutcome = site === 'programmers'
        ? await d.runner.runFunction(source, language as HarnessLanguage, fnSamples(), stop.signal, onResult)
        : await d.runner.run(source, language, samples, stop.signal, onResult)
      if (!outcome.ok) {
        const compile = outcome.code === 'compile'
        const message = compile ? '컴파일하지 못했습니다.' : outcome.message
        ended = { ...of, running: false, message, ...(compile ? { detail: outcome.message } : {}), results }
        throw new Refused(outcome.code, message, compile ? outcome.message : undefined)
      }
      ended = { ...of, running: false, results: outcome.results }
    } finally {
      ended = post(ended)
    }
    return ok(ended as RunView)
  }

  async function run(root: string, id: string, file: string | null, signal: AbortSignal, site: Site = 'boj'): Promise<Result<RunView>> {
    // The process groups that end a program at its limit do not exist on Windows.
    if (d.platform === 'win32') return { ok: false, code: 'failed', message: 'Windows에서는 실행할 수 없습니다.' }
    if (running !== null) return { ok: false, code: 'busy', message: '이미 실행 중입니다.' }
    const stop = new AbortController()
    const onAbort = (): void => stop.abort()
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) stop.abort()
    const done = guarded(() => runSamples(root, id, file, stop, site))
    running = { stop, done }
    try {
      return await done
    } finally {
      signal.removeEventListener('abort', onAbort)
      running = null
    }
  }

  return {
    current: () => guarded(async () => {
      const focus = await open()
      return ok(await viewOf(focus, await lookAt(focus)))
    }),

    solve: (root, id, tier, file, given, site = 'boj', level = null) => guarded(async () => {
      if (site === 'programmers' && given === 'c') throw new Refused('bad-input', 'C는 프로그래머스에서 쓸 수 없습니다. 다른 언어를 고르세요.')
      const here = await press(root, id, site)
      const { focus, look, problem, layout } = here
      // What the panel showed is what is made, even if remembering it fails.
      if (given) await remember(LANGUAGE_KEY, given)
      if (site === 'programmers' && level !== null && level !== 'unknown') await remember(levelKey(id, site), String(level))
      const language = given ?? (await languageFor(site))
      const committed = await committedIn(focus, layout, id)
      if (committed === null) throw new Refused('no-git', 'git 기록을 읽지 못해 파일을 만들지 않았습니다.')
      const picked = file ?? (await pickedFile(focus, problem))
      let plan = await decide(focus, layout, problem, committed, await groupOf(problem, level), picked, language)
      if (gonePick(file, plan)) throw pickAgain()
      if (plan.kind === 'choose') throw new Refused('choose-file', '풀이 파일이 여럿입니다. 하나를 고르세요.')
      if (plan.kind !== 'open') {
        // A file is only made while the tabs say which problem this is.
        if (look.failed !== null) throw new Refused('cli', `탭을 확인하지 못해 새 파일을 만들지 않았습니다. (${look.failed})`)
        if (site === 'programmers') {
          plan = programmersFile(here, plan, language)
        } else {
          const ready = plan.kind === 'create' && (!needsTitle(layout, plan.path) || namable(problem))
          if (!ready) plan = await newFile(here, committed, tier, picked, language)
        }
      }
      if (plan.kind !== 'open' && plan.kind !== 'create') throw new Refused('choose-file', '풀이 파일이 여럿입니다. 하나를 고르세요.')
      const fileLanguage = languageOfPath(plan.path)?.id ?? language
      // A new Programmers file holds the note until the site's starter code is pasted in.
      const template = site === 'programmers' ? placeholderFor(fileLanguage) : languageById(fileLanguage).template
      const created = plan.kind === 'create' && (await files.createExclusive(focus.root, layout, plan.path, template)) === 'created'
      // A file that is there is opened only once it is known to be in the workspace (no link on the way).
      if (plan.kind === 'open') await files.resolveSource(focus.root, layout, plan.path)
      if (file !== null) await remember(fileKey(focus.root, id, site), plan.path)
      const opened = await d.openEditor(focus.workspaceId, plan.path).then(() => true, () => false)
      return ok({ path: plan.path, created, opened, view: await viewOf(focus, look) })
    }),

    setLanguage: (root, language) => guarded(async () => {
      await remember(LANGUAGE_KEY, language)
      const focus = await open(root)
      return ok(await viewOf(focus, await lookAt(focus)))
    }),

    fetchSamples: (root, id, site = 'boj') => guarded(async () => {
      // Nothing is read from a Programmers page.
      if (!on(site)) throw offSite(site)
      if (site === 'programmers') throw new Refused('bad-input', '프로그래머스는 예제를 직접 넣습니다. [예제 추가]를 누르세요.')
      const { focus, look, layout } = await press(root, id, site)
      if (look.failed !== null) throw new Refused('cli', `탭을 확인하지 못해 예제를 읽지 않았습니다. (${look.failed})`)
      const tab = matchProblemTab(look.tabs, id)
      if (tab === null) {
        if (openProblemIds(look.tabs).includes(id)) throw new Refused('no-tab', `${id}번 탭을 아직 불러오는 중입니다. 잠시 뒤 다시 누르세요.`)
        throw new Refused('no-tab', `${id}번 탭이 없습니다. Orca 탭에서 문제를 먼저 여세요.`)
      }
      // Read first: the page is not asked for what could not be saved.
      const existing = await files.listSamples(focus.root, layout, id)
      const raw = await d.cli.evaluate(tab.pageId, tab.url, FETCH_EXPRESSION).catch((error: unknown) => {
        throw movedPage(error) ? problemChanged() : error
      })
      const page = parseFetched(raw)
      if (!page.ok) throw new Refused('bad-samples', page.reason)
      if (page.level !== null) await remember(levelKey(id, 'boj'), String(page.level))
      const plan = planFetched(existing, page.pairs)
      if (!plan.ok) throw new Refused('conflict', '이미 다른 예제가 저장돼 있습니다. 지우고 다시 누르세요.', samplesDir(layout, id))
      await files.saveSamples(focus.root, layout, id, plan.writes)
      return ok({ saved: plan.writes.map((w) => w.name), same: plan.same, view: await viewOf(focus, look) })
    }),

    pasteSample: (root, id, input, output, site = 'boj') => guarded(async () => {
      const { focus, look, layout } = await press(root, id, site)
      if (look.failed !== null) throw new Refused('cli', `탭을 확인하지 못해 예제를 저장하지 않았습니다. (${look.failed})`)
      if (!isSampleText(input) || !isSampleText(output)) throw new Refused('bad-input', '붙여넣은 글이 너무 깁니다.')
      const pair = site === 'programmers' ? functionSample(input, output) : { input, output: output === '' ? null : output }
      const { writes } = planPasted(await files.listSamples(focus.root, layout, id), pair)
      await files.saveSamples(focus.root, layout, id, writes)
      return ok({ saved: writes.map((w) => w.name), view: await viewOf(focus, look) })
    }),

    run,

    runShortcut: async () => {
      let id = ''
      const result = await guarded(async () => {
        const focus = await open()
        const look = await lookAt(focus)
        if (look.failed !== null) throw new Refused('cli', `탭을 확인하지 못해 실행하지 않았습니다. (${look.failed})`)
        if (look.resolved.kind === 'none') throw new Refused('no-tab', tabHint)
        if (look.resolved.kind === 'several') throw new Refused('no-tab', '보려는 문제 탭을 앞으로 두세요.')
        id = look.resolved.id
        // Orca may stop waiting for a command; the run goes on, under its own limits and [중지].
        return run(focus.root, id, null, new AbortController().signal, look.resolved.site)
      })
      const head = id === '' ? '' : `${id}: `
      if (!result.ok) return `${head}${result.message}`
      // Counted as the panel counts: what ran, with what the time left out said apart.
      const ran = result.value.results.filter((r) => r.status !== 'skipped' && r.status !== 'not-run')
      const notRun = result.value.results.filter((r) => r.status === 'not-run').length
      if (ran.length === 0 && notRun === 0) return `${head}비교할 예제가 없습니다.`
      const passed = `${ran.filter((r) => r.status === 'pass').length}/${ran.length} 통과`
      return `${head}${passed}${notRun > 0 ? `, 시간 부족으로 미실행 ${notRun}개` : ''}`
    },

    stop: () => running?.stop.abort(),

    idle: async () => {
      await running?.done
    },
  }
}

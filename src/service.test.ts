import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { assert, test } from 'orca/testing'
import { CliError } from './orca-cli'
import type { FailureCode, Result, RunView, SampleResultView } from './protocol'
import type { FunctionSample, RunOutcome, SampleInput } from './runner'
import { FETCH_EXPRESSION, TIER_EXPRESSION } from './samples'
import { languageById } from './languages'
import { createService, type ServiceDeps } from './service'
import type { Tab } from './tabs'
import { createWorkspaceFiles } from './workspace-files'

const NAMES: Record<string, string> = { 15649: 'N과 M (1)', 1000: 'A+B' }
const tab = (id: string, o: Partial<Tab> = {}): Tab =>
  ({ pageId: `p${id}`, url: `https://acmicpc.net/problem/${id}`, title: `${id}번: ${NAMES[id] ?? id}`, loaded: true, active: true, ...o })
const status = (o: Partial<Tab> = {}): Tab => ({ pageId: 's', url: 'https://acmicpc.net/status', title: '채점 현황', loaded: true, active: true, ...o })
const NEW = '백준/Silver/1000. A＋B/A＋B.cc'
const fetched = (tier: number | null, ...pairs: [string, string][]) => JSON.stringify({ samples: pairs.map(([input, output], i) => ({ n: i + 1, input, output })), tier })

type World = {
  root: string
  service: ReturnType<typeof createService>
  store: Map<string, unknown>
  sets: string[]
  tabs: Tab[] | Error
  evals: { pageId: string; url: string; expression: string }[]
  opened: { workspaceId: string; path: string }[]
  updates: RunView[]
  runs: { source: string; language: string; samples: readonly SampleInput[] }[]
  fnRuns: { source: string; language: string; samples: readonly FunctionSample[] }[]
  /** The folders git was asked about. */
  gitAsked: string[]
  config: Record<string, unknown>
  text(rel: string): Promise<string>
  put(rel: string, text: string): Promise<void>
  names(): Promise<string[]>
}
type Options = Partial<ServiceDeps> & {
  tabs?: Tab[] | Error
  /** What the page answers: a level for the tier alone, everything for a fetch. */
  level?: number | null
  page?: string | Error
  outcome?: (signal: AbortSignal, onResult: (r: SampleResultView) => void) => Promise<RunOutcome>
  /** Orca's settings as the person left them. */
  config?: Record<string, unknown>
  /** No 백준 folder in the workspace. */
  noHub?: boolean
}

async function world(options: Options, run: (w: World) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'ps-service-'))
  try {
    if (!options.noHub) await mkdir(join(root, '백준'))
    const w: World = {
      root, store: new Map(), sets: [], evals: [], opened: [], updates: [], runs: [], fnRuns: [], gitAsked: [], config: { ...options.config }, tabs: options.tabs ?? [tab('1000')],
      service: undefined as unknown as World['service'],
      text: (rel) => readFile(join(root, rel), 'utf8'),
      put: async (rel, text) => {
        await mkdir(dirname(join(root, rel)), { recursive: true })
        await writeFile(join(root, rel), text)
      },
      names: async () => (await readdir(root, { recursive: true })).sort(),
    }
    w.service = createService({
      focus: async () => ({ workspaceId: 'ws', root }),
      files: createWorkspaceFiles(),
      committed: async (dir, id, site) => { w.gitAsked.push(dir); return site === 'programmers' ? id === '12345' : id === '15649' },
      settings: { get: async (key) => w.config[key] },
      platform: 'darwin',
      cli: {
        listTabs: async (at) => {
          assert.equal(at, root)
          if (w.tabs instanceof Error) throw w.tabs
          return w.tabs
        },
        evaluate: async (pageId, url, expression) => {
          w.evals.push({ pageId, url, expression })
          if (options.page instanceof Error) throw options.page
          return expression === TIER_EXPRESSION ? JSON.stringify(options.level === undefined ? 8 : options.level) : (options.page ?? fetched(8))
        },
      },
      runner: {
        run: async (source, language, samples, signal, onResult) => {
          w.runs.push({ source, language, samples })
          return options.outcome ? options.outcome(signal, onResult) : { ok: true, results: [] }
        },
        runFunction: async (source, language, samples) => {
          w.fnRuns.push({ source, language, samples })
          return { ok: true, results: [] }
        },
      },
      store: { get: async (k) => w.store.get(k) ?? null, set: async (k, v) => { w.sets.push(k); w.store.set(k, v) } },
      openEditor: async (workspaceId, path) => void w.opened.push({ workspaceId, path }),
      onRunUpdate: (v) => w.updates.push(v),
      ...options,
    })
    await run(w)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}
function value<V>(r: Result<V>): V {
  assert.ok(r.ok, JSON.stringify(r))
  return r.value
}
function failure(r: Result<unknown>, code: FailureCode) {
  assert.ok(!r.ok, 'expected a failure')
  assert.equal(r.code, code)
  return r
}
const signal = new AbortController().signal
const DOWN = new CliError('cli_timeout', '느림')
async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ready(); i += 1) await new Promise((r) => setTimeout(r, 5))
  assert.ok(ready(), 'waited too long')
}

// --- the problem shown
test('current shows the problem of the tab', () => world({ tabs: [tab('15649')] }, async (w) => {
  const v = value(await w.service.current())
  assert.deepEqual([v.root, v.problem, v.hint, v.issue, v.run], [w.root, { site: 'boj', id: '15649', title: 'N과 M (1)', level: null }, null, null, null])
  assert.deepEqual(v.source, { path: '복습/15649.cpp', exists: false, savedAt: null, needsTier: false, choices: [], makesFile: true })
}))

test('a new problem shows that it needs a tier', () => world({}, async (w) => {
  assert.deepEqual(value(await w.service.current()).source, { path: null, exists: false, savedAt: null, needsTier: true, choices: [], makesFile: true })
}))

test('current remembers the problem for when its tab is not in front', () => world({}, async (w) => {
  await w.service.current()
  w.tabs = [status()]
  assert.deepEqual(value(await w.service.current()).problem, { site: 'boj', id: '1000', title: 'A+B', level: null })
  w.tabs = []
  assert.equal(value(await w.service.current()).hint, null)
}))

test('what is remembered is written only when it changes', () => world({}, async (w) => {
  for (let i = 0; i < 4; i += 1) await w.service.current()
  assert.deepEqual(w.sets, [`last:${w.root}`, `lastsite:${w.root}`])
}))

test('current says why there is no problem', () => world({ tabs: [] }, async (w) => {
  assert.deepEqual([value(await w.service.current()).hint, value(await w.service.current()).problem], ['none', null])
  w.tabs = [tab('1', { active: false }), tab('2', { active: false })]
  assert.equal(value(await w.service.current()).hint, 'several')
}))

test('tabs that cannot be read leave the last problem', () => world({}, async (w) => {
  w.tabs = DOWN
  const down = value(await w.service.current())
  assert.deepEqual([down.hint, down.problem, down.reason], ['cli', null, '느림'])
  w.tabs = [tab('1000')]
  await w.service.current()
  w.tabs = DOWN
  const v = value(await w.service.current())
  assert.deepEqual([v.hint, v.problem?.id], ['cli', '1000'])
}))

test('current tells what is missing', async () => {
  await world({ focus: async () => null }, async (w) => void failure(await w.service.current(), 'no-workspace'))
  await world({}, async (w) => {
    await rm(join(w.root, '백준'), { recursive: true })
    assert.equal(value(await w.service.current()).layout?.kind, 'simple') // no 백준 folder is the simple layout, not a refusal
  })
})

test('what is stored is not trusted', () => world({ tabs: [] }, async (w) => {
  for (const bad of ['x', '{}', '{"id":"../1","title":null}', '{"id":"1","title":3}', `{"id":"1","title":"${'x'.repeat(301)}"}`, 7]) {
    w.store.set(`last:${w.root}`, bad)
    assert.equal(value(await w.service.current()).problem, null, String(bad).slice(0, 40))
  }
}))

// --- a press is for the problem on the screen
test('a press for another problem than the tab\'s changes nothing', () => world({ tabs: [tab('15649')] }, async (w) => {
  await w.put('복습/1000.cpp', 'code')
  await w.put('복습/예제/1000/1.in', 'x')
  const before = await w.names()
  failure(await w.service.solve(w.root, '1000', 'Gold', null), 'problem-changed')
  failure(await w.service.fetchSamples(w.root, '1000'), 'problem-changed')
  failure(await w.service.pasteSample(w.root, '1000', 'a', 'b'), 'problem-changed')
  failure(await w.service.run(w.root, '1000', null, signal), 'problem-changed')
  assert.deepEqual([await w.names(), w.evals, w.runs, w.opened], [before, [], [], []])
}))

test('a press for another workspace changes nothing', () => world({}, async (w) => {
  const before = await w.names()
  failure(await w.service.solve('/elsewhere', '1000', 'Gold', null), 'moved')
  failure(await w.service.fetchSamples('/elsewhere', '1000'), 'moved')
  failure(await w.service.pasteSample('/elsewhere', '1000', 'a', 'b'), 'moved')
  failure(await w.service.run('/elsewhere', '1000', null, signal), 'moved')
  assert.deepEqual([await w.names(), w.evals, w.runs, w.opened], [before, [], [], []])
}))

test('a press while no problem can be told is refused', () => world({ tabs: [] }, async (w) => {
  failure(await w.service.solve(w.root, '1000', 'Gold', null), 'problem-changed')
  failure(await w.service.run(w.root, '1000', null, signal), 'problem-changed')
}))

test('the last problem can still be worked on from the status page', () => world({}, async (w) => {
  await w.service.current()
  await w.put('복습/예제/1000/1.in', 'x')
  await w.put(NEW, 'code')
  w.tabs = [status()]
  assert.equal(value(await w.service.run(w.root, '1000', null, signal)).path, NEW)
  assert.equal(value(await w.service.solve(w.root, '1000', null, null)).created, false)
}))

// --- what reads the page
test('only new files and fetch read the page', () => world({ tabs: [tab('15649')] }, async (w) => {
  await w.put('복습/예제/15649/1.in', 'x')
  await w.service.current()
  value(await w.service.solve(w.root, '15649', null, null))
  value(await w.service.run(w.root, '15649', null, signal))
  assert.match(await w.service.runShortcut(), /^15649: /)
  assert.equal(w.runs.length, 2)
  value(await w.service.pasteSample(w.root, '15649', 'a', 'b'))
  assert.equal(w.evals.length, 0)
  await w.service.fetchSamples(w.root, '15649')
  assert.deepEqual(w.evals.map((e) => e.expression), [FETCH_EXPRESSION])
  w.tabs = [tab('1000')]
  value(await w.service.solve(w.root, '1000', null, null))
  assert.deepEqual(w.evals.slice(1), [{ pageId: 'p1000', url: 'https://acmicpc.net/problem/1000', expression: TIER_EXPRESSION }])
  value(await w.service.solve(w.root, '1000', null, null)) // it is there now
  assert.equal(w.evals.length, 2)
}))

// --- solve
test('a committed problem is solved again in the review folder', () => world({ tabs: [tab('15649')] }, async (w) => {
  await w.put('백준/Silver/15649. N/N.cc', 'old solution')
  const first = value(await w.service.solve(w.root, '15649', null, null))
  assert.deepEqual([first.path, first.created, first.opened], ['복습/15649.cpp', true, true])
  assert.ok((await w.text('복습/15649.cpp')).startsWith('#include <bits/stdc++.h>\nusing namespace std;\n'))
  await w.put('복습/15649.cpp', 'mine')
  assert.equal(value(await w.service.solve(w.root, '15649', null, null)).created, false)
  assert.deepEqual([await w.text('복습/15649.cpp'), await w.text('백준/Silver/15649. N/N.cc')], ['mine', 'old solution'])
  assert.deepEqual(w.opened.map((o) => o.path), ['복습/15649.cpp', '복습/15649.cpp'])
}))

test('a new problem goes to the folder of its tier', () => world({ level: 8 }, async (w) => {
  const v = value(await w.service.solve(w.root, '1000', null, null))
  assert.deepEqual([v.path, v.created, v.view.problem?.level], [NEW, true, 8])
  assert.equal(value(await w.service.current()).problem?.level, 8)
}))

test('the tier is read again for a new file', () => world({ level: 12 }, async (w) => {
  w.store.set('level:1000', '8')
  assert.equal(value(await w.service.solve(w.root, '1000', null, null)).path, '백준/Gold/1000. A＋B/A＋B.cc')
}))

test('no tier on the page asks the person, and their pick is used without reading it', () => world({ level: null }, async (w) => {
  failure(await w.service.solve(w.root, '1000', null, null), 'tier-required')
  assert.deepEqual(await readdir(join(w.root, '백준')), [])
  assert.equal(value(await w.service.solve(w.root, '1000', 'Gold', null)).path, '백준/Gold/1000. A＋B/A＋B.cc')
  assert.equal(w.evals.length, 1)
}))

test('an unknown tier makes a review file', () => world({}, async (w) => {
  assert.equal(value(await w.service.solve(w.root, '1000', 'unknown', null)).path, '복습/1000.cpp')
  assert.deepEqual(w.evals, [])
}))

test('a page that cannot be asked for the tier says why, and a pick still works', () => world({ page: new CliError('cli_timeout', '느림') }, async (w) => {
  assert.match(failure(await w.service.solve(w.root, '1000', null, null), 'tier-required').message, /느림/)
  assert.equal(value(await w.service.solve(w.root, '1000', 'Gold', null)).path, '백준/Gold/1000.\u2005A＋B/A＋B.cc')
}))

test('a tab that moved while the tier was read makes nothing', () => world({ page: new CliError('browser_expected_url_mismatch', 'm') }, async (w) => {
  failure(await w.service.solve(w.root, '1000', null, null), 'problem-changed')
  assert.deepEqual(await readdir(join(w.root, '백준')), [])
}))

test('a page that is loading asks to press again', () => world({ tabs: [tab('1000', { loaded: false })] }, async (w) => {
  assert.match(failure(await w.service.solve(w.root, '1000', null, null), 'no-tab').message, /불러오는 중/)
  assert.deepEqual([w.evals, await readdir(join(w.root, '백준'))], [[], []])
}))

test('a new problem away from its tab asks for the tab or a pick', () => world({}, async (w) => {
  await w.service.current()
  w.tabs = [status()]
  assert.match(failure(await w.service.solve(w.root, '1000', null, null), 'tier-required').message, /문제 탭을 앞에/)
  assert.deepEqual(w.evals, [])
}))

test('a new file needs a name', () => world({ tabs: [tab('1000', { title: 'acmicpc.net' })] }, async (w) => {
  failure(await w.service.solve(w.root, '1000', 'Gold', null), 'no-title')
  assert.deepEqual([await readdir(join(w.root, '백준')), w.evals], [[], []])
}))

test('a name no file can have makes a review file', async () => {
  for (const name of ['a\u0007b', 'a\u202eb', '가'.repeat(300)]) {
    await world({ tabs: [tab('1000', { title: `1000번: ${name}` })] }, async (w) => {
      assert.equal(value(await w.service.solve(w.root, '1000', 'Gold', null)).path, '복습/1000.cpp')
      w.tabs = [status()]
      assert.equal(value(await w.service.current()).problem?.id, '1000')
    })
  }
})

test('a folder without code gets its file, when the name is known', () => world({}, async (w) => {
  await w.put('백준/Gold/1000. A＋B/README.md', 'x')
  assert.equal(value(await w.service.solve(w.root, '1000', null, null)).path, '백준/Gold/1000. A＋B/A＋B.cc')
  assert.deepEqual(w.evals, [])
}))

test('a folder without code and without a name is left alone', () => world({ tabs: [tab('1000', { title: '' })] }, async (w) => {
  await w.put('백준/Gold/1000. A＋B/README.md', 'x')
  assert.equal(value(await w.service.current()).source?.path, null)
  failure(await w.service.solve(w.root, '1000', null, null), 'no-title')
}))

test('solve never writes when git is unreadable', () => world({ committed: async () => null }, async (w) => {
  const before = await w.names()
  failure(await w.service.solve(w.root, '1000', 'Gold', null), 'no-git')
  assert.equal(value(await w.service.current()).source, null)
  assert.deepEqual([await w.names(), w.opened, w.evals], [before, [], []])
}))

test('solve pressed twice at once makes one file', () => world({}, async (w) => {
  const both = await Promise.all([w.service.solve(w.root, '1000', null, null), w.service.solve(w.root, '1000', null, null)])
  assert.deepEqual(both.map((r) => value(r).created).sort(), [false, true])
}))

test('several files are offered, and another can be picked later', () => world({}, async (w) => {
  for (const f of ['a.cc', 'b.py']) await w.put(`백준/Gold/1000. A/${f}`, 'x')
  failure(await w.service.solve(w.root, '1000', null, null), 'choose-file')
  assert.equal(value(await w.service.solve(w.root, '1000', null, '백준/Gold/1000. A/b.py')).path, '백준/Gold/1000. A/b.py')
  const source = value(await w.service.current()).source
  assert.deepEqual([source?.path, source?.choices.length], ['백준/Gold/1000. A/b.py', 2])
  assert.equal(value(await w.service.solve(w.root, '1000', null, '백준/Gold/1000. A/a.cc')).path, '백준/Gold/1000. A/a.cc')
}))

test('solve still tells the path when the editor does not open', () => world({ openEditor: async () => { throw new Error('x') } }, async (w) => {
  const v = value(await w.service.solve(w.root, '1000', null, null))
  assert.deepEqual([v.path, v.created, v.opened], [NEW, true, false])
}))

// --- tabs that cannot be read
test('without the tabs, what is there can be opened and run, and nothing is made or read', () => world({}, async (w) => {
  await w.service.current()
  const before = await w.names()
  w.tabs = DOWN
  failure(await w.service.solve(w.root, '1000', 'Gold', null), 'cli')
  failure(await w.service.fetchSamples(w.root, '1000'), 'cli')
  assert.deepEqual([await w.names(), w.evals], [before, []])
  await w.put(NEW, 'code')
  await w.put('복습/예제/1000/1.in', 'x')
  assert.equal(value(await w.service.solve(w.root, '1000', null, null)).created, false)
  assert.equal(value(await w.service.run(w.root, '1000', null, signal)).path, NEW)
  failure(await w.service.run(w.root, '15649', null, signal), 'problem-changed')
}))

test('without the tabs a review file is not made either', () => world({ tabs: [tab('15649')] }, async (w) => {
  await w.service.current()
  w.tabs = DOWN
  failure(await w.service.solve(w.root, '15649', null, null), 'cli')
  assert.equal((await w.names()).some((n) => n.startsWith('복습')), false)
}))

// --- samples
test('fetch saves the samples and the tier of the tab', () => world({ page: fetched(8, ['1 2\n', '3\n'], ['2 2\n', '4\n']) }, async (w) => {
  const v = value(await w.service.fetchSamples(w.root, '1000'))
  assert.deepEqual([v.saved, v.same, v.view.problem?.level], [['1.in', '1.out', '2.in', '2.out'], [], 8])
  assert.deepEqual(v.view.samples, [{ name: '1', hasOutput: true }, { name: '2', hasOutput: true }])
  assert.equal(await w.text('복습/예제/1000/1.in'), '1 2\n')
  assert.deepEqual(w.evals, [{ pageId: 'p1000', url: 'https://acmicpc.net/problem/1000', expression: FETCH_EXPRESSION }])
  assert.deepEqual(value(await w.service.fetchSamples(w.root, '1000')).same, ['1.in', '1.out', '2.in', '2.out'])
}))

test('fetch without a tier keeps the one it knew', () => world({ page: fetched(null, ['a', 'b']) }, async (w) => {
  w.store.set('level:1000', '8')
  assert.equal(value(await w.service.fetchSamples(w.root, '1000')).view.problem?.level, 8)
}))

test('fetch waits for a page that is loading', () => world({ tabs: [tab('1000', { loaded: false })] }, async (w) => {
  assert.match(failure(await w.service.fetchSamples(w.root, '1000'), 'no-tab').message, /불러오는 중/)
  assert.deepEqual(w.evals, [])
}))

test('fetch needs the tab itself, not only a remembered problem', () => world({}, async (w) => {
  await w.service.current()
  w.tabs = [status()]
  failure(await w.service.fetchSamples(w.root, '1000'), 'no-tab')
  assert.deepEqual(w.evals, [])
}))

test('fetch on a conflict saves nothing', () => world({ page: fetched(8, ['a', 'b'], ['c', 'd']) }, async (w) => {
  await w.put('복습/예제/1000/2.out', 'mine')
  failure(await w.service.fetchSamples(w.root, '1000'), 'conflict')
  assert.deepEqual(await readdir(join(w.root, '복습/예제/1000')), ['2.out'])
}))

test('fetch reports a page that moved, and other CLI errors', async () => {
  await world({ page: new CliError('browser_expected_url_mismatch', 'm') }, async (w) => void failure(await w.service.fetchSamples(w.root, '1000'), 'problem-changed'))
  await world({ page: new CliError('cli_timeout', '느림') }, async (w) => {
    assert.equal(failure(await w.service.fetchSamples(w.root, '1000'), 'cli').message, '느림')
  })
})

test('fetch refuses a page without samples', () => world({ page: fetched(8) }, async (w) => void failure(await w.service.fetchSamples(w.root, '1000'), 'bad-samples')))

test('paste saves own samples beside fetched ones', () => world({}, async (w) => {
  await w.put('복습/예제/1000/1.in', 'x')
  assert.deepEqual(value(await w.service.pasteSample(w.root, '1000', 'a\n', 'b\n')).saved, ['u1.in', 'u1.out'])
  assert.deepEqual(value(await w.service.pasteSample(w.root, '1000', 'c', '')).saved, ['u2.in'])
  assert.deepEqual(value(await w.service.current()).samples, [{ name: '1', hasOutput: false }, { name: 'u1', hasOutput: true }, { name: 'u2', hasOutput: false }])
}))

// --- run
const pass: SampleResultView = { name: '1', status: 'pass', exitCode: 0, signal: null, stderr: '' }
const ready = async (w: World): Promise<void> => {
  await w.put('복습/1000.cpp', 'code')
  await w.put('복습/예제/1000/1.in', 'x')
}
const untilAborted = (s: AbortSignal) => new Promise<RunOutcome>((r) => s.addEventListener('abort', () => r({ ok: false, code: 'failed', message: '중지했습니다.' })))

test('run passes the source and samples in order and posts each step', () => world({
  outcome: async (_s, onResult) => { onResult(pass); return { ok: true, results: [pass] } },
}, async (w) => {
  await w.put('복습/1000.cpp', 'code')
  for (const [name, text] of [['u1.in', 'u'], ['10.in', 'j'], ['10.out', 'J'], ['2.in', 'b'], ['2.out', 'B']]) await w.put(`복습/예제/1000/${name}`, text!)
  const at = (await stat(join(w.root, '복습/1000.cpp'))).mtimeMs
  const v = value(await w.service.run(w.root, '1000', null, signal))
  assert.deepEqual({ ...v, at: 0 }, { at: 0, root: w.root, site: 'boj', id: '1000', path: '복습/1000.cpp', savedAt: at, running: false, results: [pass] })
  assert.ok(w.runs[0]!.source.endsWith('/복습/1000.cpp'))
  assert.deepEqual(w.runs[0]!.samples, [{ name: '2', input: 'b', expected: 'B' }, { name: '10', input: 'j', expected: 'J' }, { name: 'u1', input: 'u', expected: null }])
  assert.deepEqual(w.updates.map((u) => [u.id, u.savedAt, u.running, u.results]), [['1000', at, true, []], ['1000', at, true, [pass]], ['1000', at, false, [pass]]])
}))

test('the last run is part of what is shown, while it goes and after', () => world({ outcome: untilAborted }, async (w) => {
  await ready(w)
  const run = w.service.run(w.root, '1000', null, signal)
  await until(() => w.runs.length > 0)
  assert.deepEqual([value(await w.service.current()).run?.running, value(await w.service.current()).run?.id], [true, '1000'])
  w.service.stop()
  failure(await run, 'failed')
  assert.equal(value(await w.service.current()).run?.running, false)
}))

test('run needs a source and samples', () => world({}, async (w) => {
  failure(await w.service.run(w.root, '1000', null, signal), 'no-source')
  await w.put('복습/1000.cpp', 'code')
  failure(await w.service.run(w.root, '1000', null, signal), 'no-samples')
  assert.equal(w.runs.length, 0)
}))

test('a Python file is run too', () => world({}, async (w) => {
  await w.put('백준/Gold/1000. A＋B/a.py', 'print(1)')
  await w.put('복습/예제/1000/1.in', 'x')
  assert.ok((await w.service.run(w.root, '1000', null, signal)).ok)
  assert.ok(w.runs[0]!.source.endsWith('/백준/Gold/1000. A＋B/a.py'))
}))

test('a compile error carries its output, in the answer and in the run', () => world({ outcome: async () => ({ ok: false, code: 'compile', message: 'error: x' }) }, async (w) => {
  await ready(w)
  assert.equal(failure(await w.service.run(w.root, '1000', null, signal), 'compile').detail, 'error: x')
  const run = value(await w.service.current()).run
  assert.deepEqual([run?.running, run?.message, run?.detail], [false, '컴파일하지 못했습니다.', 'error: x'])
  assert.deepEqual({ ...w.updates.at(-1) }, { ...run })
}))

test('the shortcut leaves why it failed in the run', () => world({ outcome: async () => ({ ok: false, code: 'no-compiler', message: '컴파일러 없음' }) }, async (w) => {
  await ready(w)
  assert.equal(await w.service.runShortcut(), '1000: 컴파일러 없음')
  assert.equal(value(await w.service.current()).run?.message, '컴파일러 없음')
}))

test('run is busy while running, and stop ends it', () => world({ outcome: untilAborted }, async (w) => {
  await ready(w)
  const first = w.service.run(w.root, '1000', null, signal)
  failure(await w.service.run(w.root, '1000', null, signal), 'busy')
  await until(() => w.runs.length > 0)
  w.service.stop()
  failure(await first, 'failed')
  assert.equal(w.updates.at(-1)?.running, false)
}))

test('closing the panel ends its run, and the next one may start', () => world({ outcome: untilAborted }, async (w) => {
  await ready(w)
  const panel = new AbortController()
  const first = w.service.run(w.root, '1000', null, panel.signal)
  await until(() => w.runs.length > 0)
  panel.abort()
  failure(await first, 'failed')
  const second = w.service.run(w.root, '1000', null, signal)
  await until(() => w.runs.length > 1)
  w.service.stop()
  failure(await second, 'failed')
}))

test('stop before the program starts still ends the run', () => world({ outcome: async (s) => (s.aborted ? { ok: false, code: 'failed', message: '중지했습니다.' } : { ok: true, results: [] }) }, async (w) => {
  await ready(w)
  const run = w.service.run(w.root, '1000', null, signal)
  w.service.stop()
  failure(await run, 'failed')
}))

test('a result says which saved file it is of', () => world({}, async (w) => {
  await ready(w)
  const first = value(await w.service.run(w.root, '1000', null, signal))
  await new Promise((r) => setTimeout(r, 20))
  await w.put('복습/1000.cpp', 'two')
  assert.ok(value(await w.service.run(w.root, '1000', null, signal)).savedAt! > first.savedAt!)
}))

// --- the shortcut
const result = (name: string, st: SampleResultView['status']): SampleResultView => ({ name, status: st, stderr: '' })
test('the shortcut runs the problem of the tab and answers in a line', () => world({
  outcome: async () => ({ ok: true, results: [result('1', 'pass'), result('2', 'diff'), result('3', 'not-run'), result('u1', 'skipped')] }),
}, async (w) => {
  await ready(w)
  assert.equal(await w.service.runShortcut(), '1000: 1/2 통과, 시간 부족으로 미실행 1개') // counted as the panel does
  assert.equal(value(await w.service.current()).run?.results.length, 4)
}))

test('the shortcut says when nothing was judged', () => world({ outcome: async () => ({ ok: true, results: [result('u1', 'skipped')] }) }, async (w) => {
  await ready(w)
  assert.match(await w.service.runShortcut(), /1000: 비교할 예제가 없습니다/)
}))

test('the shortcut follows the tab in front, not what a panel showed', () => world({}, async (w) => {
  await w.service.current()
  w.tabs = [tab('15649')]
  await w.put('복습/15649.cpp', 'code')
  await w.put('복습/예제/15649/1.in', 'x')
  await w.service.runShortcut()
  assert.ok(w.runs[0]!.source.endsWith('/복습/15649.cpp'))
}))

test('the shortcut says why it does not run', async () => {
  await world({ tabs: [] }, async (w) => assert.match(await w.service.runShortcut(), /백준이나 프로그래머스 문제 탭을 여세요/))
  await world({ tabs: [tab('1', { active: false }), tab('2', { active: false })] }, async (w) => assert.match(await w.service.runShortcut(), /앞으로 두세요/))
  await world({ focus: async () => null }, async (w) => assert.match(await w.service.runShortcut(), /작업 공간/))
  await world({}, async (w) => assert.match(await w.service.runShortcut(), /1000: 풀이 파일이 없습니다/))
  await world({}, async (w) => {
    await w.put('복습/1000.cpp', 'code')
    assert.match(await w.service.runShortcut(), /1000: 먼저 예제를/)
  })
  await world({}, async (w) => {
    await w.service.current()
    await ready(w)
    w.tabs = DOWN
    assert.match(await w.service.runShortcut(), /탭을 확인하지 못해.*느림/)
    assert.equal(w.runs.length, 0)
  })
})

test('the shortcut does not start a second run', () => world({ outcome: untilAborted }, async (w) => {
  await ready(w)
  const first = w.service.run(w.root, '1000', null, signal)
  await until(() => w.runs.length > 0)
  assert.match(await w.service.runShortcut(), /이미 실행 중/)
  w.service.stop()
  await first
}))

// --- failures on the side
test('a problem that cannot be read leaves the rest usable', () => world({}, async (w) => {
  const outside = await mkdtemp(join(tmpdir(), 'ps-service-out-'))
  try {
    await writeFile(join(outside, '1.in'), 'x')
    await mkdir(join(w.root, '복습/예제'), { recursive: true })
    await symlink(outside, join(w.root, '복습/예제/1000'))
    const v = value(await w.service.current())
    assert.deepEqual([v.problem?.id, v.samples], ['1000', []])
    assert.match(v.issue ?? '', /심볼릭 링크/)
    w.tabs = [tab('15649')]
    assert.equal(value(await w.service.current()).issue, null)
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
}))

test('a store that fails does not undo what was done', () => world({ store: { get: async () => { throw new Error('x') }, set: async () => { throw new Error('rate_limited') } } }, async (w) => {
  assert.equal(value(await w.service.current()).problem?.id, '1000')
  assert.equal(value(await w.service.solve(w.root, '1000', null, null)).path, NEW)
}))

test('an update that cannot be posted does not end the run', () => world({
  onRunUpdate: () => { throw new Error('too large') },
  outcome: async (_s, onResult) => { onResult(pass); return { ok: true, results: [pass] } },
}, async (w) => {
  await ready(w)
  assert.deepEqual(value(await w.service.run(w.root, '1000', null, signal)).results, [pass])
}))

test('idle waits for the run to end', () => {
  let cleaned = false
  return world({ outcome: async (s) => {
    const r = await untilAborted(s)
    await new Promise((done) => setTimeout(done, 50))
    cleaned = true
    return r
  } }, async (w) => {
    await w.service.idle()
    await ready(w)
    const run = w.service.run(w.root, '1000', null, signal)
    await until(() => w.runs.length > 0)
    w.service.stop()
    await w.service.idle()
    assert.equal(cleaned, true)
    failure(await run, 'failed')
  })
})

test('an unexpected error is a failure, not a rejection', () => world({ focus: async () => { throw new Error('boom') } }, async (w) => {
  assert.equal(failure(await w.service.current(), 'failed').message, 'boom')
  assert.equal(failure(await w.service.run(w.root, '1000', null, signal), 'failed').message, 'boom')
  assert.match(await w.service.runShortcut(), /boom/)
}))

test('run uses the file the person picked, and remembers it', () => world({}, async (w) => {
  for (const f of ['a.cc', 'b.cc']) await w.put(`백준/Gold/1000.\u2005A/${f}`, 'x')
  await w.put('복습/예제/1000/1.in', 'x')
  value(await w.service.solve(w.root, '1000', null, '백준/Gold/1000.\u2005A/a.cc'))
  assert.equal(value(await w.service.run(w.root, '1000', '백준/Gold/1000.\u2005A/b.cc', signal)).path, '백준/Gold/1000.\u2005A/b.cc')
  assert.equal(value(await w.service.current()).source?.path, '백준/Gold/1000.\u2005A/b.cc')
  failure(await w.service.run(w.root, '1000', '/etc/passwd', signal), 'choose-file')
}))

test('samples that cannot be read are not fetched from the page', () => world({ page: fetched(8, ['a', 'b']) }, async (w) => {
  const outside = await mkdtemp(join(tmpdir(), 'ps-service-out-'))
  try {
    await writeFile(join(outside, '1.in'), 'x')
    await mkdir(join(w.root, '복습/예제'), { recursive: true })
    await symlink(outside, join(w.root, '복습/예제/1000'))
    failure(await w.service.fetchSamples(w.root, '1000'), 'path')
    assert.deepEqual([w.evals, await readdir(outside)], [[], ['1.in']])
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
}))

test('an error that is not of the CLI is not taken for one', () => world({}, async (w) => {
  w.tabs = new TypeError('bug')
  assert.equal(failure(await w.service.current(), 'failed').message, 'bug')
}))

test('what is shown has the run as it is when it is answered', () => world({}, async (w) => {
  await ready(w)
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => { release = r })
  const real = createWorkspaceFiles()
  let reads = 0
  const slow = createService({
    focus: async () => ({ workspaceId: 'ws', root: w.root }),
    files: { ...real, listSamples: async (r, l, i) => { if ((reads += 1) === 1) await gate; return real.listSamples(r, l, i) } },
    committed: async () => false, cli: { listTabs: async () => [tab('1000')], evaluate: async () => '' },
    runner: { run: async (_src, _language, _samples, _signal, onResult) => { onResult(pass); return { ok: true, results: [pass] } }, runFunction: async () => ({ ok: true, results: [] }) },
    store: { get: async () => null, set: async () => {} }, openEditor: async () => {}, onRunUpdate: () => {},
    settings: { get: async () => undefined }, platform: 'darwin',
  })
  const shown = slow.current()
  await until(() => reads === 1)
  value(await slow.run(w.root, '1000', null, signal))
  release()
  const run = value(await shown).run
  assert.deepEqual([run?.running, run?.results.length], [false, 1])
}))

// --- languages
test('a new file is made in the language picked, and the pick is remembered', () => world({ level: 8 }, async (w) => {
  const py = NEW.replace(/\.cc$/, '.py')
  const made = value(await w.service.solve(w.root, '1000', null, null, 'python'))
  assert.deepEqual([made.path, made.created], [py, true])
  assert.equal(await w.text(py), languageById('python').template)
  assert.equal(w.store.get('language'), 'python')
  assert.equal(value(await w.service.current()).language, 'python')
}))

test('C++ stays the first language', () => world({ level: 8 }, async (w) => {
  assert.equal(value(await w.service.current()).language, 'cpp')
  const made = value(await w.service.solve(w.root, '1000', null, null))
  assert.equal(made.path, NEW)
  assert.equal(await w.text(NEW), languageById('cpp').template)
}))

test('the language does not change a file that is there', () => world({}, async (w) => {
  await w.put(NEW, 'mine')
  const before = await w.names()
  const opened = value(await w.service.solve(w.root, '1000', null, null, 'java'))
  assert.deepEqual([opened.path, opened.created], [NEW, false])
  assert.deepEqual(await w.names(), before)
}))

test('a review file is made in the language picked; C++ keeps .cpp', async () => {
  await world({ tabs: [tab('15649')] }, async (w) => {
    assert.equal(value(await w.service.solve(w.root, '15649', null, null, 'cpp')).path, '복습/15649.cpp')
  })
  await world({ tabs: [tab('15649')] }, async (w) => {
    assert.equal(value(await w.service.solve(w.root, '15649', null, null, 'java')).path, '복습/15649.java')
    assert.equal(await w.text('복습/15649.java'), languageById('java').template)
  })
})

test('language.set remembers and answers the new view', () => world({}, async (w) => {
  await w.put(NEW.slice(0, NEW.lastIndexOf('/')) + '/README.md', 'x')
  const v = value(await w.service.setLanguage(w.root, 'javascript'))
  assert.equal(v.language, 'javascript')
  assert.ok(v.source?.path?.endsWith('/A＋B.js'), v.source?.path ?? 'no path')
  assert.equal(w.store.get('language'), 'javascript')
}))

test('language.set for a workspace no longer in front still remembers', () => world({}, async (w) => {
  failure(await w.service.setLanguage('/elsewhere', 'c'), 'moved')
  assert.equal(value(await w.service.current()).language, 'c')
}))

test('a stored language that is not known is C++', async () => {
  for (const stored of ['kotlin', 42, '{"x":1}', null]) {
    await world({}, async (w) => {
      w.store.set('language', stored)
      const v = value(await w.service.current())
      assert.equal(v.language, 'cpp', String(stored))
    })
  }
})

test('run hands the runner the language of the file', () => world({}, async (w) => {
  const py = NEW.replace(/\.cc$/, '.py')
  await w.put(py, 'print(1)')
  await w.put('복습/예제/1000/1.in', 'x')
  value(await w.service.run(w.root, '1000', null, signal))
  assert.equal(w.runs[0]!.language, 'python')
}))

test('the view says whether [풀기] makes a file', () => world({}, async (w) => {
  const makes = async () => value(await w.service.current()).source?.makesFile
  assert.equal(await makes(), true) // a new problem
  const dir = NEW.slice(0, NEW.lastIndexOf('/'))
  await w.put(`${dir}/a.cc`, 'x')
  await w.put(`${dir}/b.py`, 'x')
  assert.equal(await makes(), false) // two files there to pick from
  await w.put('복습/1000.cpp', 'x')
  assert.equal(await makes(), false) // a review file there
}))

test('a choice among folders without code makes a file', () => world({}, async (w) => {
  const dir = NEW.slice(0, NEW.lastIndexOf('/'))
  await w.put(`${dir}/README.md`, 'x')
  await w.put(dir.replace('/Silver/', '/Gold/') + '/README.md', 'x')
  const source = value(await w.service.current()).source
  assert.deepEqual([source?.choices.length, source?.makesFile], [2, true])
}))

// --- layouts
const SIMPLE_FILE = 'boj/1000.cpp'

test('the default setup writes nothing', () => world({}, async (w) => {
  const before = await w.names()
  const v = value(await w.service.current())
  value(await w.service.current())
  assert.deepEqual(v.layout, { kind: 'hub', base: '', auto: true })
  assert.equal(v.layoutIssue, null)
  assert.deepEqual(w.sets.filter((k) => !k.startsWith('last:') && !k.startsWith('lastsite:')), [])
  assert.deepEqual(await w.names(), before)
}))

test('a workspace without 백준 uses the simple layout', () => world({ noHub: true, tabs: [tab('1000', { title: '1000번: A+B' })] }, async (w) => {
  const v = value(await w.service.current())
  assert.deepEqual([v.layout, v.source?.path], [{ kind: 'simple', base: 'boj', auto: true }, SIMPLE_FILE])
  const made = value(await w.service.solve(w.root, '1000', null, null))
  assert.deepEqual([made.path, made.created], [SIMPLE_FILE, true])
  assert.equal(await w.text(SIMPLE_FILE), languageById('cpp').template)
  assert.deepEqual([w.evals, w.gitAsked], [[], []])
}))

test('the simple layout makes a file without a title', () => world({ noHub: true, tabs: [tab('1000', { title: '' })] }, async (w) => {
  assert.equal(value(await w.service.solve(w.root, '1000', null, null)).path, SIMPLE_FILE)
}))

test('settings choose the layout and folder', () => world({ config: { layout: 'simple', folder: 'ps' } }, async (w) => {
  assert.equal(value(await w.service.current()).source?.path, 'ps/1000.cpp')
  await w.put('ps/samples/1000/1.in', '1 2\n')
  await w.put('ps/samples/1000/1.out', '3\n')
  assert.deepEqual(value(await w.service.current()).samples, [{ name: '1', hasOutput: true }])
  w.config.layout = 'hub'
  w.config.folder = 'algo'
  await w.put('algo/백준/.keep', '')
  assert.deepEqual(value(await w.service.current()).layout, { kind: 'hub', base: 'algo', auto: false })
}))

test('a setting that cannot be used is said and blocks writing', () => world({ config: { folder: '../x' } }, async (w) => {
  const before = await w.names()
  const v = value(await w.service.current())
  assert.equal(v.layoutIssue, '설정의 폴더 값을 쓸 수 없습니다: ../x. Orca 설정 > PS Workbench에서 고치세요.')
  assert.deepEqual([v.layout, v.source], [null, null])
  failure(await w.service.solve(w.root, '1000', null, null), 'bad-layout')
  failure(await w.service.fetchSamples(w.root, '1000'), 'bad-layout')
  failure(await w.service.pasteSample(w.root, '1000', 'a', 'b'), 'bad-layout')
  failure(await w.service.run(w.root, '1000', null, signal), 'bad-layout')
  assert.deepEqual(await w.names(), before)
}))

test('a press uses the settings of the moment and tells the path', () => world({ level: 8 }, async (w) => {
  assert.equal(value(await w.service.current()).source?.path, null) // a new BaekjoonHub problem waits for its tier
  w.config.layout = 'simple'
  assert.equal(value(await w.service.solve(w.root, '1000', null, null)).path, SIMPLE_FILE)
}))

test('git that is missing is no history, git that fails is refused', async () => {
  await world({ committed: async () => false, level: 8 }, async (w) => {
    assert.equal(value(await w.service.solve(w.root, '1000', null, null)).path, NEW)
  })
  await world({ committed: async () => null }, async (w) => void failure(await w.service.solve(w.root, '1000', null, null), 'no-git'))
})

test('git is asked inside the folder', () => world({ config: { layout: 'hub', folder: 'algo' }, tabs: [tab('15649')] }, async (w) => {
  value(await w.service.current())
  assert.deepEqual(w.gitAsked, [join(w.root, 'algo')])
}))

test('runs are refused on Windows', () => world({ platform: 'win32' }, async (w) => {
  await w.put(NEW, 'x')
  await w.put('복습/예제/1000/1.in', 'x')
  const r = failure(await w.service.run(w.root, '1000', null, signal), 'failed')
  assert.equal(r.message, 'Windows에서는 실행할 수 없습니다.')
  assert.deepEqual(w.runs, [])
}))

test('a folder that is a file is a settings issue, in every layout', async () => {
  for (const layout of ['auto', 'simple', 'hub']) {
    await world({ config: { layout, folder: 'README.md' } }, async (w) => {
      await w.put('README.md', 'keep')
      const v = value(await w.service.current())
      assert.equal(v.layoutIssue, '설정의 폴더가 폴더가 아닙니다: README.md. Orca 설정 > PS Workbench에서 고치세요.', layout)
      assert.equal(v.problem?.id, '1000')
      failure(await w.service.solve(w.root, '1000', null, null), 'bad-layout')
      assert.equal(await w.text('README.md'), 'keep')
    })
  }
})

test('a link in the folder is a settings issue, and nothing is read through it', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'ps-outside-'))
  try {
    await mkdir(join(outside, '백준/Gold/1000. A'), { recursive: true })
    await writeFile(join(outside, '백준/Gold/1000. A/A.cc'), 'theirs')
    await world({ config: { folder: 'l' } }, async (w) => {
      await symlink(outside, join(w.root, 'l'))
      const v = value(await w.service.current())
      assert.equal(v.layoutIssue, '설정의 폴더에 심볼릭 링크가 있습니다: l. Orca 설정 > PS Workbench에서 고치세요.')
      assert.equal(v.source, null)
      failure(await w.service.solve(w.root, '1000', null, null), 'bad-layout')
      assert.deepEqual(w.opened, [])
    })
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
})

test('settings that cannot be read show the defaults but make nothing', () => world({ settings: { get: async () => { throw new Error('busy') } } }, async (w) => {
  const v = value(await w.service.current())
  assert.deepEqual([v.layout, v.layoutIssue], [{ kind: 'hub', base: '', auto: true }, null])
  const r = failure(await w.service.solve(w.root, '1000', null, null), 'bad-layout')
  assert.equal(r.message, '설정을 읽지 못했습니다. 잠시 뒤 다시 누르세요.')
}))

// --- review fixes
test('a run going in another workspace is still shown', async () => {
  const where = { root: '' }
  const other = await mkdtemp(join(tmpdir(), 'ps-other-'))
  try {
    await mkdir(join(other, '백준'))
    await world({ outcome: untilAborted, focus: async () => ({ workspaceId: 'ws', root: where.root }), cli: { listTabs: async () => [tab('1000')], evaluate: async () => '' } }, async (w) => {
      where.root = w.root
      await ready(w)
      const going = w.service.run(w.root, '1000', null, signal)
      await until(() => w.updates.some((u) => u.running))
      where.root = other
      const v = value(await w.service.current())
      assert.deepEqual([v.run?.running, v.run?.root], [true, w.root])
      w.service.stop()
      await going
    })
  } finally {
    await rm(other, { recursive: true, force: true })
  }
})

test('a picked file that is gone is not swapped for another', () => world({}, async (w) => {
  for (const f of ['a.cc', 'b.py']) await w.put(`백준/Gold/1000.\u2005A/${f}`, 'x')
  await w.put('복습/예제/1000/1.in', 'x')
  value(await w.service.solve(w.root, '1000', null, '백준/Gold/1000.\u2005A/b.py'))
  await rm(join(w.root, '백준/Gold/1000.\u2005A/b.py'))
  failure(await w.service.run(w.root, '1000', '백준/Gold/1000.\u2005A/b.py', signal), 'choose-file')
  failure(await w.service.solve(w.root, '1000', null, '백준/Gold/1000.\u2005A/b.py'), 'choose-file')
  assert.deepEqual(w.runs, [])
}))

test('nothing is listed or opened through a linked 백준 or 복습 folder', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'ps-outside-'))
  try {
    await mkdir(join(outside, 'Gold/1000. A'), { recursive: true })
    await writeFile(join(outside, 'Gold/1000. A/A.cc'), 'theirs')
    await writeFile(join(outside, '15649.cpp'), 'theirs')
    await world({ config: { layout: 'hub' }, level: 8 }, async (w) => {
      await rm(join(w.root, '백준'), { recursive: true })
      await symlink(outside, join(w.root, '백준'))
      assert.deepEqual(value(await w.service.current()).source?.choices, [])
      failure(await w.service.solve(w.root, '1000', null, null), 'path')
      assert.deepEqual(w.opened, [])
    })
    await world({ config: { layout: 'hub' }, tabs: [tab('15649')] }, async (w) => {
      await symlink(outside, join(w.root, '복습'))
      failure(await w.service.solve(w.root, '15649', null, null), 'path')
      assert.deepEqual(w.opened, [])
    })
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
})

test('samples are not saved while the tabs cannot be read', () => world({}, async (w) => {
  value(await w.service.current())
  w.tabs = new CliError('cli_down', '연결 안 됨')
  failure(await w.service.pasteSample(w.root, '1000', 'a', 'b'), 'cli')
  assert.equal((await w.names()).some((n) => n.includes('예제')), false)
}))

test('a stale tab lookup does not overwrite a newer last problem', () => world({}, async (w) => {
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => { release = r })
  let calls = 0
  const slow = createService({
    focus: async () => ({ workspaceId: 'ws', root: w.root }), files: createWorkspaceFiles(), committed: async () => false,
    cli: { listTabs: async () => { calls += 1; if (calls === 1) { await gate; return [tab('1000')] } return calls === 2 ? [tab('15649')] : [] }, evaluate: async () => '' },
    runner: { run: async () => ({ ok: true, results: [] }), runFunction: async () => ({ ok: true, results: [] }) }, settings: { get: async () => undefined }, platform: 'darwin',
    store: { get: async (k) => w.store.get(k) ?? null, set: async (k, v) => { w.store.set(k, v) } }, openEditor: async () => {}, onRunUpdate: () => {},
  })
  const older = slow.current()
  await until(() => calls === 1)
  value(await slow.current())
  release()
  value(await older)
  assert.equal(value(await slow.current()).problem?.id, '15649')
}))

// --- Programmers
const PG_NAMES: Record<string, string> = { 42748: 'K번째수', 1000: '천', 12345: '다시 풀 문제' }
const pg = (id: string, o: Partial<Tab> = {}): Tab => ({
  pageId: `g${id}`, url: `https://school.programmers.co.kr/learn/courses/30/lessons/${id}`,
  title: `코딩테스트 연습 - ${PG_NAMES[id] ?? id} | 프로그래머스 스쿨`, loaded: true, active: true, ...o,
})
// A new file starts with the source Programmers asks for, then the note.
const SOURCE = '출처: 프로그래머스 코딩 테스트 연습, https://school.programmers.co.kr/learn/challenges'
const NOTE = '프로그래머스 편집기의 초기 코드를 이 줄 아래에 붙여 넣으세요. 풀이를 공개할 때는 위의 출처를 남겨 두세요.'
const HUB_CONFIG = { config: { layout: 'hub' } }
const K = '프로그래머스/lv1/42748. K번째수/K번째수.cpp'

test('a Programmers tab shows its site, and auto decides its layout apart from BOJ', () => world({ tabs: [pg('42748')] }, async (w) => {
  const v = value(await w.service.current())
  assert.deepEqual(v.problem, { site: 'programmers', id: '42748', title: 'K번째수', level: null })
  // There is a 백준 folder but no 프로그래머스 folder: Programmers is simple, BOJ stays BaekjoonHub.
  assert.deepEqual([v.source?.path, v.source?.needsTier, v.layout], ['programmers/42748.cpp', false, { site: 'programmers', kind: 'simple', base: 'programmers', auto: true }])
  w.tabs = [tab('1000')]
  const b = value(await w.service.current())
  assert.deepEqual([b.problem?.site, b.source?.needsTier, b.layout], ['boj', true, { kind: 'hub', base: '', auto: true }])
}))

test('BaekjoonHub asks for the level once, then makes lv<n>/<id>. <title>/<title>.cpp with the note', () => world({ ...HUB_CONFIG, tabs: [pg('42748')] }, async (w) => {
  assert.equal(value(await w.service.current()).source?.needsTier, true)
  failure(await w.service.solve(w.root, '42748', null, null, null, 'programmers'), 'level-required')
  assert.ok(!(await w.names()).some((n) => n.startsWith('프로그래머스/')))
  const made = value(await w.service.solve(w.root, '42748', null, null, null, 'programmers', 1))
  assert.deepEqual([made.path, made.created], [K, true])
  assert.equal(await w.text(K), `// ${SOURCE}\n// ${NOTE}\n`)
  assert.equal(w.store.get('pglevel:42748'), '1')
  const v = value(await w.service.current())
  assert.deepEqual([v.problem?.level, v.source?.path, v.source?.exists], [1, K, true])
  assert.equal(w.evals.length, 0)
}))

test('a remembered level is used without asking again', () => world({ ...HUB_CONFIG, tabs: [pg('42748')] }, async (w) => {
  w.store.set('pglevel:42748', '3')
  assert.equal(value(await w.service.current()).source?.path, K.replace('lv1', 'lv3'))
  assert.equal(value(await w.service.solve(w.root, '42748', null, null, null, 'programmers')).path, K.replace('lv1', 'lv3'))
}))

test('an unknown level makes the review file, and Python gets the # note', () => world({ ...HUB_CONFIG, tabs: [pg('42748')] }, async (w) => {
  const made = value(await w.service.solve(w.root, '42748', null, null, 'python', 'programmers', 'unknown'))
  assert.equal(made.path, '복습/프로그래머스/42748.py')
  assert.equal(await w.text(made.path), `# ${SOURCE}\n# ${NOTE}\n`)
}))

test('a new BaekjoonHub file waits for the Programmers tab to load', () => world({ ...HUB_CONFIG, tabs: [pg('42748', { loaded: false })] }, async (w) => {
  failure(await w.service.solve(w.root, '42748', null, null, null, 'programmers', 1), 'no-tab')
  assert.ok(!(await w.names()).some((n) => n.startsWith('프로그래머스/')))
}))

test('a remembered C stays, and Programmers makes C++ until another language is picked', () => world({ tabs: [pg('42748')] }, async (w) => {
  w.store.set('language', 'c')
  assert.equal(value(await w.service.solve(w.root, '42748', null, null, null, 'programmers')).path, 'programmers/42748.cpp')
  assert.equal(w.store.get('language'), 'c')
  failure(await w.service.solve(w.root, '42748', null, null, 'c', 'programmers'), 'bad-input')
  w.tabs = [pg('1000')]
  assert.equal(value(await w.service.solve(w.root, '1000', null, null, 'java', 'programmers')).path, 'programmers/1000.java')
  assert.equal(w.store.get('language'), 'java')
}))

test('the same number on two sites stays apart', () => world(HUB_CONFIG, async (w) => {
  assert.equal(value(await w.service.solve(w.root, '1000', null, null)).path, NEW)
  value(await w.service.pasteSample(w.root, '1000', '1 2\n', '3\n'))
  w.tabs = [pg('1000')]
  // The BOJ problem 1000 is not the one on the screen any more.
  failure(await w.service.pasteSample(w.root, '1000', '1 2\n', '3\n'), 'problem-changed')
  const made = value(await w.service.solve(w.root, '1000', null, null, null, 'programmers', 2))
  assert.equal(made.path, '프로그래머스/lv2/1000. 천/천.cpp')
  assert.deepEqual([w.store.get('level:1000'), w.store.get('pglevel:1000')], ['8', '2'])
  value(await w.service.pasteSample(w.root, '1000', '[1, 2]', '3', 'programmers'))
  assert.deepEqual([await w.text('복습/예제/1000/u1.in'), await w.text('복습/예제/프로그래머스/1000/u1.in')], ['1 2\n', '[[1, 2]]'])
  await w.put(made.path, 'int solution(int a) { return a; }')
  const ran = value(await w.service.run(w.root, '1000', null, signal, 'programmers'))
  assert.equal(ran.site, 'programmers')
  assert.deepEqual([w.runs.length, w.fnRuns.length], [0, 1])
  assert.deepEqual([w.fnRuns[0]!.language, w.fnRuns[0]!.samples], ['cpp', [{ name: 'u1', args: '[[1, 2]]', expected: '3' }]])
  assert.ok(w.fnRuns[0]!.source.endsWith('천.cpp'))
  w.tabs = [tab('1000')]
  const boj = value(await w.service.run(w.root, '1000', null, signal))
  assert.equal(boj.site, 'boj')
  assert.deepEqual(w.runs[0]!.samples, [{ name: 'u1', input: '1 2\n', expected: '3\n' }])
}))

test('BOJ keys stay as they were, and Programmers keeps its own beside them', () => world({ tabs: [] }, async (w) => {
  w.store.set(`last:${w.root}`, JSON.stringify({ id: '15649', title: 'N과 M (1)' }))
  assert.deepEqual(value(await w.service.current()).problem, { site: 'boj', id: '15649', title: 'N과 M (1)', level: null })
  w.tabs = [pg('42748')]
  await w.service.current()
  assert.deepEqual([w.store.get(`last:programmers:${w.root}`), w.store.get(`lastsite:${w.root}`)], [JSON.stringify({ id: '42748', title: 'K번째수' }), 'programmers'])
  assert.equal(w.store.get(`last:${w.root}`), JSON.stringify({ id: '15649', title: 'N과 M (1)' }))
  // Without a problem tab, the site seen last; on a site's other page, that site's last problem.
  w.tabs = []
  assert.deepEqual(value(await w.service.current()).problem?.id, '42748')
  w.tabs = [tab('1000')]
  await w.service.current()
  w.tabs = []
  assert.deepEqual(value(await w.service.current()).problem?.id, '1000')
  w.tabs = [pg('42748', { active: false }), status()]
  assert.deepEqual(value(await w.service.current()).problem?.id, '1000')
  w.tabs = [tab('1000', { active: false }), pg('1', { url: 'https://school.programmers.co.kr/learn/challenges', title: '코딩테스트 연습 | 프로그래머스 스쿨' })]
  assert.deepEqual(value(await w.service.current()).problem, { site: 'programmers', id: '42748', title: 'K번째수', level: null })
}))

test('Programmers samples are JSON, saved as written', () => world({ tabs: [pg('42748')] }, async (w) => {
  failure(await w.service.pasteSample(w.root, '42748', '[1,', '3', 'programmers'), 'bad-input')
  const bad = failure(await w.service.pasteSample(w.root, '42748', '[1]', '[3', 'programmers'), 'bad-input')
  assert.ok(bad.message.includes('결과'), bad.message)
  assert.ok(!(await w.names()).some((n) => n.includes('samples')))
  value(await w.service.pasteSample(w.root, '42748', '[1, 2]\t[[1]]\t[3]', '', 'programmers'))
  value(await w.service.pasteSample(w.root, '42748', '9007199254740993,9007199254740992', '[9007199254740993]', 'programmers'))
  value(await w.service.pasteSample(w.root, '42748', '"a"', '', 'programmers'))
  const dir = 'programmers/samples/42748'
  assert.deepEqual(
    [await w.text(`${dir}/u1.in`), await w.text(`${dir}/u1.out`), await w.text(`${dir}/u2.in`), await w.text(`${dir}/u2.out`), await w.text(`${dir}/u3.in`)],
    ['[[1, 2], [[1]]]', '[3]', '[9007199254740993, 9007199254740992]', '[9007199254740993]', '["a"]'])
  assert.ok(!(await w.names()).includes(`${dir}/u3.out`))
}))

test('samples are not fetched from Programmers, and its page is never read', () => world({ ...HUB_CONFIG, tabs: [pg('42748')] }, async (w) => {
  const r = failure(await w.service.fetchSamples(w.root, '42748', 'programmers'), 'bad-input')
  assert.ok(r.message.includes('직접'), r.message)
  await w.service.current()
  value(await w.service.solve(w.root, '42748', null, null, null, 'programmers', 1))
  value(await w.service.pasteSample(w.root, '42748', '[1]', '1', 'programmers'))
  value(await w.service.run(w.root, '42748', null, signal, 'programmers'))
  await w.service.runShortcut()
  assert.equal(w.fnRuns.length, 2)
  assert.deepEqual(w.evals, [])
}))

test('a C file on Programmers can be opened but not run', () => world({ ...HUB_CONFIG, tabs: [pg('42748')] }, async (w) => {
  await w.put('복습/프로그래머스/42748.c', 'int main(void) { return 0; }')
  value(await w.service.pasteSample(w.root, '42748', '[1]', '1', 'programmers'))
  assert.equal(value(await w.service.solve(w.root, '42748', null, null, null, 'programmers')).path, '복습/프로그래머스/42748.c')
  const r = failure(await w.service.run(w.root, '42748', null, signal, 'programmers'), 'failed')
  assert.equal(r.message, 'C는 프로그래머스 로컬 실행을 지원하지 않습니다.')
  assert.equal(w.fnRuns.length, 0)
}))

test('the commit check is asked for the site', () => world({ ...HUB_CONFIG, tabs: [pg('12345')] }, async (w) => {
  assert.equal(value(await w.service.solve(w.root, '12345', null, null, null, 'programmers')).path, '복습/프로그래머스/12345.cpp')
}))

test('a sample of a solution without parameters has empty arguments', () => world({ tabs: [pg('42748')] }, async (w) => {
  value(await w.service.pasteSample(w.root, '42748', '', '7', 'programmers'))
  assert.deepEqual([await w.text('programmers/samples/42748/u1.in'), await w.text('programmers/samples/42748/u1.out')], ['[]', '7'])
  failure(await w.service.pasteSample(w.root, '42748', '  ', '', 'programmers'), 'bad-input')
}))

test('a title that cannot be a file name makes the review file without asking for the level', () => world({ ...HUB_CONFIG, tabs: [pg('42748', { title: `코딩테스트 연습 - ${'가'.repeat(100)} | 프로그래머스 스쿨` })] }, async (w) => {
  assert.equal(value(await w.service.solve(w.root, '42748', null, null, null, 'programmers')).path, '복습/프로그래머스/42748.cpp')
}))

test('a title from a tab still loading is not remembered', () => world({ tabs: [pg('42748', { loaded: false })] }, async (w) => {
  await w.service.current()
  assert.equal(w.store.get(`last:programmers:${w.root}`), JSON.stringify({ id: '42748', title: null }))
}))

test('a slow write of an older look does not undo the site seen last', async () => {
  let release = (): void => {}
  const held = new Promise<void>((r) => { release = r })
  const kept = new Map<string, string>()
  let hold = true
  await world({
    tabs: [tab('1000')],
    store: {
      get: async (k) => kept.get(k) ?? null,
      set: async (k, v) => {
        if (hold && k.startsWith('last:') && !k.startsWith('last:programmers')) { hold = false; await held }
        kept.set(k, v)
      },
    },
  }, async (w) => {
    const older = w.service.current()
    await until(() => !hold)
    w.tabs = [pg('42748')]
    value(await w.service.current())
    release()
    await older
    assert.equal(kept.get(`lastsite:${w.root}`), 'programmers')
  })
})

test('the file picked is remembered for its site', () => world({ ...HUB_CONFIG, tabs: [pg('1000')] }, async (w) => {
  await w.put('복습/프로그래머스/1000.cpp', 'a')
  await w.put('복습/프로그래머스/1000.py', 'b')
  failure(await w.service.solve(w.root, '1000', null, null, null, 'programmers'), 'choose-file')
  value(await w.service.solve(w.root, '1000', null, '복습/프로그래머스/1000.py', null, 'programmers'))
  assert.deepEqual([w.store.get(`file:${w.root}:programmers:1000`), w.store.get(`file:${w.root}:1000`)], ['복습/프로그래머스/1000.py', undefined])
  assert.equal(value(await w.service.current()).source?.path, '복습/프로그래머스/1000.py')
}))

test('a site that is turned off is not followed, remembered or worked on', () => world({ sites: ['boj'], tabs: [pg('42748')] }, async (w) => {
  w.store.set(`last:programmers:${w.root}`, JSON.stringify({ id: '42748', title: 'K번째수' }))
  w.store.set(`lastsite:${w.root}`, 'programmers')
  const v = value(await w.service.current())
  assert.deepEqual([v.problem, v.hint], [null, 'none'])
  w.tabs = []
  assert.equal(value(await w.service.current()).problem, null)
  failure(await w.service.solve(w.root, '42748', null, null, null, 'programmers', 1), 'bad-input')
  failure(await w.service.fetchSamples(w.root, '42748', 'programmers'), 'bad-input')
  failure(await w.service.pasteSample(w.root, '42748', '[1]', '1', 'programmers'), 'bad-input')
  failure(await w.service.run(w.root, '42748', null, signal, 'programmers'), 'bad-input')
  assert.equal(await w.service.runShortcut(), '백준 문제 탭을 여세요.')
  assert.deepEqual([w.evals.length, w.store.get(`lastsite:${w.root}`)], [0, 'programmers'])
  // BOJ is as it was.
  w.tabs = [pg('42748', { active: false }), tab('1000')]
  assert.deepEqual(value(await w.service.current()).problem, { site: 'boj', id: '1000', title: 'A+B', level: null })
}))

test('a run keeps samples saved before out of git too', () => world({}, async (w) => {
  await w.put('복습/1000.cpp', 'code')
  await w.put('복습/예제/1000/1.in', 'x')
  await w.put('복습/예제/1000/1.out', 'y')
  value(await w.service.run(w.root, '1000', null, signal))
  assert.ok((await w.text('복습/예제/1000/.gitignore')).includes('*'))
}))

test('Programmers uses only samples put in by hand and a level picked by hand', () => world({ ...HUB_CONFIG, tabs: [pg('42748')] }, async (w) => {
  // What a build that read pages could have left: samples named as fetched ones, and a level under the old key.
  await w.put('복습/예제/프로그래머스/42748/1.in', '[[9]]')
  await w.put('복습/예제/프로그래머스/42748/1.out', '9')
  await w.put('복습/예제/프로그래머스/42748/u1.in', '[[1]]')
  await w.put('복습/예제/프로그래머스/42748/u1.out', '1')
  w.store.set('plevel:42748', '3')
  const v = value(await w.service.current())
  assert.deepEqual([v.samples.map((s) => s.name), v.problem?.level, v.source?.needsTier], [['u1'], null, true])
  failure(await w.service.solve(w.root, '42748', null, null, null, 'programmers'), 'level-required')
  await w.put('복습/프로그래머스/42748.cpp', 'int solution(vector<int> a) { return 0; }')
  value(await w.service.run(w.root, '42748', null, signal, 'programmers'))
  assert.deepEqual(w.fnRuns[0]!.samples.map((s) => s.name), ['u1'])
}))

test('the hint names only the sites followed', () => world({ sites: ['programmers'], tabs: [] }, async (w) => {
  assert.equal(await w.service.runShortcut(), '프로그래머스 문제 탭을 여세요.')
}))

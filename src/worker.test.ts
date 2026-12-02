import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { ExecFile } from './exec'
import type { RunnerDeps, SpawnResult } from './runner'
import type { Site } from './sites'
import { createWorkerModule } from './worker'

const good: SpawnResult = { code: 0, signal: null, timedOut: false, outputLimit: false, aborted: false, stdout: '', stderr: '' }

const tabList = (...ids: string[]) => JSON.stringify({ ok: true, result: { tabs: ids.map((id) => ({ browserPageId: `p${id}`, url: `https://acmicpc.net/problem/${id}`, title: `${id}번: 이름 ${id}`, loaded: true, active: true })) } })

type Setup = { root: string; execs: string[][]; spawns: string[] }
async function inWorkspace(
  o: { row?: Record<string, unknown>; context?: unknown; exec?: ExecFile; spawn?: RunnerDeps['spawn']; removeDir?: RunnerDeps['removeDir']; sites?: readonly Site[] },
  run: (t: Setup & { worker: Awaited<ReturnType<typeof mountWorker>>; host: ReturnType<typeof mockHost> }) => Promise<void>,
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'ps-worker-'))
  const execs: string[][] = []
  const spawns: string[] = []
  try {
    await mkdir(join(root, '백준'))
    const row = { id: 'ws1', kind: 'worktree', name: 'PS', path: root, branch: 'main', hostId: 'local', ...o.row }
    const host = mockHost({ results: {
      'workspace.readContext': o.context === undefined ? { workspaceId: 'ws1', branch: 'main', displayName: 'PS', terminals: [] } : o.context,
      'workspace.list': { workspaces: [{ ...row, id: 'other', path: '/other' }, row], truncated: false },
      'editor.open': { opened: true },
    } })
    const worker = await mountWorker(createWorkerModule({
      ...(o.sites ? { sites: o.sites } : {}),
      exec: async (file, args, opts) => {
        execs.push([file, ...args])
        return o.exec ? o.exec(file, args, opts) : { code: 0, stdout: file === 'git' ? '백준/Gold/15649. N/N.cc\0' : tabList('15649'), stderr: '' }
      },
      cliPath: () => '/bin/orca',
      gitPath: async () => 'git',
      runner: {
        spawn: async (file, args, opts) => {
          spawns.push(file)
          return o.spawn ? o.spawn(file, args, opts) : good
        },
        findTools: async () => ({ ok: true, tools: ['/bin/g++-16'] }), makeTempDir: async () => '/tmp/none', copyFile: async () => {}, writeFile: async () => {},
        removeDir: o.removeDir ?? (async () => {}), now: () => 0,
      },
    }), { host })
    try {
      await run({ root, execs, spawns, worker, host })
      assert.deepEqual(worker.refusals, [])
    } finally {
      await worker.deactivate()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}
type Reply = { ok: boolean; code?: string; value?: any; message?: string }

test('starting runs no process and asks the host nothing', () => inWorkspace({}, async ({ execs, spawns, host }) => {
  assert.deepEqual([execs, spawns, host.calls.length], [[], [], 0])
}))

test('reads the tabs of the focused workspace', () => inWorkspace({}, async ({ worker, root, execs }) => {
  const r = (await worker.request('tab.current')) as Reply
  assert.deepEqual([r.ok, r.value.root, r.value.problem], [true, root, { site: 'boj', id: '15649', title: '이름 15649', level: null }])
  assert.deepEqual(execs.map((e) => e.slice(0, 4)), [['/bin/orca', 'tab', 'list', '--worktree'], ['git', '-C', root, 'rev-parse'], ['git', '-C', root, 'rev-parse'], ['git', '-C', root, 'ls-tree']])
  assert.equal(execs[0]![4], `path:${root}`)
}))

test('answers no-workspace without a local focused workspace', async () => {
  const code = async (o: Parameters<typeof inWorkspace>[0]) => {
    let seen: unknown
    await inWorkspace(o, async ({ worker }) => { seen = ((await worker.request('tab.current')) as Reply).code })
    return seen
  }
  assert.equal(await code({ row: { hostId: 'ssh:x' } }), 'no-workspace')
  assert.equal(await code({ row: { hostId: 'runtime:x' } }), 'no-workspace')
  assert.equal(await code({ context: null }), 'no-workspace')
  assert.equal(await code({ context: { workspaceId: 'gone', branch: 'main', displayName: 'PS', terminals: [] } }), 'no-workspace')
})

test('without a workspace id the name and branch must name exactly one workspace', async () => {
  await inWorkspace({ context: { branch: 'main', displayName: 'PS', terminals: [] } }, async ({ worker }) => {
    assert.equal(((await worker.request('tab.current')) as Reply).code, 'no-workspace') // two rows match
  })
  await inWorkspace({ context: { branch: 'main', displayName: 'nope', terminals: [] } }, async ({ worker }) => {
    assert.equal(((await worker.request('tab.current')) as Reply).code, 'no-workspace')
  })
})

test('rejects bad input for every request', () => inWorkspace({}, async ({ worker, root, execs, spawns, host }) => {
  const long = 'x'.repeat(301)
  const longPath = 'x'.repeat(1025)
  const bad: [string, unknown][] = [
    ['solve.start', null], ['solve.start', { root, id: '../1' }], ['solve.start', { root, id: 1 }], ['solve.start', { id: '1000' }],
    ['solve.start', { root, id: '1000', tier: 'Foo' }], ['solve.start', { root, id: '1000', file: longPath }], ['solve.start', { root, id: '1000', file: 3 }],
    ['samples.fetch', { root }], ['samples.fetch', { id: '1000' }], ['samples.fetch', { id: '1000', root: 3 }], ['samples.fetch', { id: '1000', root: 'x'.repeat(1025) }], ['samples.fetch', { root, id: '1234567' }],
    ['samples.save', { root, id: '1000', input: 'a' }], ['samples.save', { root, id: '1000', input: 'x'.repeat(65_537), output: 'b' }],
    ['run.start', []], ['run.start', { root, id: '' }], ['run.start', { root, id: '1000', file: longPath }], ['run.start', { root, id: '1000', file: 3 }],
    ['solve.start', { root, id: '1000', language: 'kotlin' }], ['solve.start', { root, id: '1000', language: 1 }],
    ['language.set', { root, language: 'kotlin' }], ['language.set', { root }], ['language.set', { language: 'python' }], ['language.set', null],
  ]
  for (const [name, input] of bad) {
    const r = (await worker.request(name as 'run.stop', input as never)) as unknown as Reply
    assert.deepEqual([r.ok, r.code], [false, 'bad-input'], `${name} ${JSON.stringify(input)?.slice(0, 60)}`)
  }
  assert.deepEqual([execs, spawns, host.calls.length], [[], [], 0])
  assert.deepEqual(await readdir(root), ['백준'])
}))

test('solve makes the file and opens it by its relative path', () => inWorkspace({}, async ({ worker, host, root }) => {
  const r = (await worker.request('solve.start', { root, id: '15649' })) as Reply
  assert.deepEqual([r.ok, r.value.path, r.value.created, r.value.opened], [true, '복습/15649.cpp', true, true])
  assert.deepEqual(host.callsOf('editor.open'), [{ workspaceId: 'ws1', path: '복습/15649.cpp' }])
}))

test('a press for another problem asks for nothing but the tabs', () => inWorkspace({}, async ({ worker, root, execs }) => {
  assert.equal(((await worker.request('samples.fetch', { root, id: '1000' })) as Reply).code, 'problem-changed')
  assert.deepEqual(execs, [['/bin/orca', 'tab', 'list', '--worktree', `path:${root}`, '--json']])
}))

async function ready(root: string): Promise<void> {
  await mkdir(join(root, '복습/예제/15649'), { recursive: true })
  await writeFile(join(root, '복습/15649.cpp'), 'code')
  await writeFile(join(root, '복습/예제/15649/1.in'), 'i')
  await writeFile(join(root, '복습/예제/15649/1.out'), 'o')
}

test('run posts its progress in order', () => inWorkspace({ spawn: async () => ({ ...good, stdout: 'o\n' }) }, async ({ worker, root, spawns }) => {
  await ready(root)
  const r = (await worker.request('run.start', { root, id: '15649' })) as Reply
  assert.deepEqual([r.ok, r.value.results.map((x: any) => x.status)], [true, ['pass']])
  assert.deepEqual(worker.posts.map((p) => [p.event, (p.payload as any).running, (p.payload as any).results.length]), [['run.update', true, 0], ['run.update', true, 1], ['run.update', false, 1]])
  assert.deepEqual(spawns, ['/bin/g++-16', '/tmp/none/Main'])
}))

const untilAborted: RunnerDeps['spawn'] = (_f, _a, o) => new Promise((r) => {
  const end = () => r({ ...good, aborted: true, code: null })
  if (o.signal?.aborted) end()
  else o.signal?.addEventListener('abort', end)
})
async function started(spawns: string[]): Promise<void> {
  for (let i = 0; i < 200 && spawns.length === 0; i += 1) await new Promise((r) => setTimeout(r, 5))
  assert.equal(spawns.length, 1)
}

test('run.stop ends a run', () => inWorkspace({ spawn: untilAborted }, async ({ worker, root, spawns }) => {
  await ready(root)
  const run = worker.request('run.start', { root, id: '15649' })
  await started(spawns)
  assert.deepEqual(await worker.request('run.stop'), { ok: true, value: null })
  assert.equal(((await run) as Reply).code, 'failed')
}))

test('deactivate stops a running run and waits until it has cleaned up', () => {
  let removed = false
  const slow = async () => { await new Promise((r) => setTimeout(r, 50)); removed = true }
  return inWorkspace({ spawn: untilAborted, removeDir: slow }, async ({ worker, root, spawns }) => {
    await ready(root)
    const run = worker.request('run.start', { root, id: '15649' }).catch(() => null)
    await started(spawns)
    await worker.deactivate()
    assert.equal(removed, true)
    await run
  })
})

test('remembers the problem in storage', () => inWorkspace({}, async ({ worker, root, host }) => {
  await worker.request('tab.current')
  assert.deepEqual(host.data().storage, { [`last:${root}`]: JSON.stringify({ id: '15649', title: '이름 15649' }), [`lastsite:${root}`]: 'boj' })
}))

test('the command runs the problem in front and answers with a line', () => inWorkspace({ spawn: async () => ({ ...good, stdout: 'o\n' }) }, async ({ worker, root, execs }) => {
  await ready(root)
  assert.equal(await worker.command('ps.run'), '15649: 1/1 통과')
  assert.equal(execs.some((e) => e.includes('eval')), false)
}))

test('the command says what is missing', () => inWorkspace({ exec: async (file) => ({ code: 0, stdout: file === 'git' ? '' : tabList(), stderr: '' }) }, async ({ worker }) => {
  assert.equal(await worker.command('ps.run'), '백준이나 프로그래머스 문제 탭을 여세요.')
}))

test('language.set and solve.start take a language', () => inWorkspace({}, async ({ worker, root }) => {
  const set = (await worker.request('language.set', { root, language: 'java' })) as Reply
  assert.deepEqual([set.ok, set.value.language], [true, 'java'])
  const made = (await worker.request('solve.start', { root, id: '15649' })) as Reply
  assert.deepEqual([made.ok, made.value.path], [true, '복습/15649.java'])
}))

test('solve.start uses the language it is given', () => inWorkspace({}, async ({ worker, root }) => {
  const made = (await worker.request('solve.start', { root, id: '15649', language: 'python' })) as Reply
  assert.deepEqual([made.ok, made.value.path, made.value.view.language], [true, '복습/15649.py', 'python'])
}))

test('settings are read through orca.settings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ps-worker-'))
  try {
    await mkdir(join(root, '백준'))
    const row = { id: 'ws1', kind: 'worktree', name: 'PS', path: root, branch: 'main', hostId: 'local' }
    const host = mockHost({
      settings: { layout: 'simple', folder: 'ps' },
      results: {
        'workspace.readContext': { workspaceId: 'ws1', branch: 'main', displayName: 'PS', terminals: [] },
        'workspace.list': { workspaces: [row], truncated: false },
      },
    })
    const worker = await mountWorker(createWorkerModule({
      exec: async (file) => ({ code: 0, stdout: file === 'git' ? '' : tabList('15649'), stderr: '' }),
      cliPath: () => '/bin/orca', gitPath: async () => 'git',
      runner: { spawn: async () => good, findTools: async () => ({ ok: true, tools: ['/bin/x'] }), makeTempDir: async () => '/tmp/none', copyFile: async () => {}, writeFile: async () => {}, removeDir: async () => {}, now: () => 0 },
    }), { host })
    try {
      const r = (await worker.request('tab.current')) as Reply
      assert.deepEqual([r.ok, r.value.layout, r.value.source.path], [true, { kind: 'simple', base: 'ps', auto: false }, 'ps/15649.cpp'])
    } finally {
      await worker.deactivate()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a git that is gone is looked for again', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ps-worker-'))
  try {
    await mkdir(join(root, '백준'))
    const row = { id: 'ws1', kind: 'worktree', name: 'PS', path: root, branch: 'main', hostId: 'local' }
    const host = mockHost({ results: {
      'workspace.readContext': { workspaceId: 'ws1', branch: 'main', displayName: 'PS', terminals: [] },
      'workspace.list': { workspaces: [row], truncated: false },
    } })
    const gits = ['/a/git', '/b/git']
    const there = new Set(['/a/git', '/b/git'])
    const used: string[] = []
    const worker = await mountWorker(createWorkerModule({
      exec: async (file) => {
        if (file.endsWith('/git')) used.push(file)
        return { code: 0, stdout: file.endsWith('/git') ? '' : tabList('15649'), stderr: '' }
      },
      cliPath: () => '/bin/orca', gitPath: async () => gits.shift() ?? null, isFile: (p) => there.has(p),
      runner: { spawn: async () => good, findTools: async () => ({ ok: true, tools: ['/bin/x'] }), makeTempDir: async () => '/tmp/none', copyFile: async () => {}, writeFile: async () => {}, removeDir: async () => {}, now: () => 0 },
    }), { host })
    try {
      await worker.request('tab.current')
      there.delete('/a/git')
      await worker.request('tab.current')
      assert.deepEqual([...new Set(used)], ['/a/git', '/b/git'])
    } finally {
      await worker.deactivate()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a long file path can be picked', () => inWorkspace({}, async ({ worker, root }) => {
  const r = (await worker.request('solve.start', { root, id: '15649', file: `백준/Platinum/15649.${'가'.repeat(200)}/${'가'.repeat(200)}.cc` })) as Reply
  assert.notEqual(r.code, 'bad-input')
}))

test('a git that leads into /usr/bin is looked for each time', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ps-worker-'))
  try {
    await mkdir(join(root, '백준'))
    const row = { id: 'ws1', kind: 'worktree', name: 'PS', path: root, branch: 'main', hostId: 'local' }
    const host = mockHost({ results: { 'workspace.readContext': { workspaceId: 'ws1', branch: 'main', displayName: 'PS', terminals: [] }, 'workspace.list': { workspaces: [row], truncated: false } } })
    let found = 0
    const worker = await mountWorker(createWorkerModule({
      exec: async (file) => ({ code: 0, stdout: file.endsWith('/git') ? '' : tabList('15649'), stderr: '' }),
      cliPath: () => '/bin/orca', gitPath: async () => { found += 1; return '/x/git' }, isFile: () => true, realpath: (p) => (p === '/x/git' ? '/usr/bin/git' : p),
      runner: { spawn: async () => good, findTools: async () => ({ ok: true, tools: ['/bin/x'] }), makeTempDir: async () => '/tmp/none', copyFile: async () => {}, writeFile: async () => {}, removeDir: async () => {}, now: () => 0 },
    }), { host })
    try {
      await worker.request('tab.current')
      await worker.request('tab.current')
      assert.equal(found, 2)
    } finally {
      await worker.deactivate()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// --- Programmers
const pgTabList = (id: string) => JSON.stringify({ ok: true, result: { tabs: [{ browserPageId: `g${id}`, url: `https://school.programmers.co.kr/learn/courses/30/lessons/${id}`, title: '코딩테스트 연습 - K번째수 | 프로그래머스 스쿨', loaded: true, active: true }] } })
const pgExec: ExecFile = async (file) => ({ code: 0, stdout: file === 'git' ? '' : pgTabList('1234567'), stderr: '' })

const BOTH: readonly Site[] = ['boj', 'programmers']

test('requests are checked for the number and the tier or level of their site', () => inWorkspace({ exec: pgExec, sites: BOTH }, async ({ worker, root }) => {
  // Inputs a panel could not send, as any JSON can arrive.
  const code = async (input: Record<string, unknown>) => ((await worker.request('solve.start', { root, ...input } as never)) as Reply).code
  assert.equal(await code({ id: '1234567' }), 'bad-input') // seven digits are not a BOJ number
  assert.equal(await code({ id: '1234567', site: 'atcoder' }), 'bad-input')
  assert.equal(await code({ id: '1234567', site: 'programmers', level: 6 }), 'bad-input')
  assert.equal(await code({ id: '1234567', site: 'programmers', tier: 'Gold' }), 'bad-input')
  assert.equal(await code({ id: '1000', level: 1 }), 'bad-input')
  assert.equal(((await worker.request('run.start', { root, id: '12345678', site: 'programmers' })) as Reply).code, 'bad-input')
  const made = (await worker.request('solve.start', { root, id: '1234567', site: 'programmers', level: 'unknown' })) as Reply
  assert.equal(made.value?.path, 'programmers/1234567.cpp') // no 프로그래머스 folder: the simple layout
}))

test('a Programmers file with only the note says to paste the code, and runs nothing', () => inWorkspace({ exec: pgExec, sites: BOTH }, async ({ worker, root, spawns, execs }) => {
  await mkdir(join(root, 'programmers/samples/1234567'), { recursive: true })
  await writeFile(join(root, 'programmers/1234567.cpp'), '// 프로그래머스 편집기의 초기 코드를 여기에 붙여 넣으세요.\n')
  await writeFile(join(root, 'programmers/samples/1234567/u1.in'), '[1]')
  await writeFile(join(root, 'programmers/samples/1234567/u1.out'), '1')
  const r = (await worker.request('run.start', { root, id: '1234567', site: 'programmers' })) as Reply
  assert.deepEqual([r.ok, r.message], [false, '초기 코드를 붙여 넣은 뒤 실행하세요.'])
  assert.deepEqual(spawns, [])
  assert.equal(execs.some((e) => e.includes('eval')), false)
}))

test('a build with Programmers off shows no Programmers problem and refuses its requests', () => inWorkspace({ exec: pgExec, sites: ['boj'] }, async ({ worker, root, execs }) => {
  const r = (await worker.request('tab.current')) as Reply
  assert.deepEqual([r.ok, r.value.problem, r.value.hint], [true, null, 'none'])
  for (const [name, input] of [['solve.start', { level: 1 }], ['samples.fetch', {}], ['samples.save', { input: '[1]', output: '1' }], ['run.start', {}]] as const) {
    const got = (await worker.request(name as 'run.stop', { root, id: '1234567', site: 'programmers', ...input } as never)) as unknown as Reply
    assert.deepEqual([got.code, got.message], ['bad-input', '프로그래머스는 이 버전에서 쓰지 않습니다.'], name)
  }
  assert.equal(execs.some((e) => e.includes('eval')), false)
}))

test('the public build follows a Programmers tab by its address and title only', () => inWorkspace({ exec: pgExec }, async ({ worker, execs }) => {
  const r = (await worker.request('tab.current')) as Reply
  assert.deepEqual([r.ok, r.value.problem], [true, { site: 'programmers', id: '1234567', title: 'K번째수', level: null }])
  assert.equal(execs.some((e) => e.includes('eval')), false)
}))

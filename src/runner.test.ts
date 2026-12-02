import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { LANGUAGES } from './languages'
import type { LanguageId, SampleResultView } from './protocol'
import { commandsFor, createRunner, LIMITS, nodeRunnerDeps, nodeSpawn, type RunnerDeps, type Spawn, type SpawnResult, STDOUT_SYNC } from './runner'

const spawn = nodeSpawn()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const node = (code: string, o: Partial<Parameters<Spawn>[2]> = {}, ...args: string[]) =>
  spawn(process.execPath, ['-e', code, ...args], { cwd: tmpdir(), input: '', timeoutMs: 5000, stdoutBytes: 1_048_576, stderrBytes: 8192, ...o })

test('feeds input and keeps output and exit code', async () => {
  const r = await node('process.stdin.pipe(process.stdout); process.stdin.on("end",()=>{console.error("e"); process.exitCode=3})', { input: '1 2\n' })
  assert.deepEqual([r.stdout, r.stderr, r.code, r.signal, r.timedOut], ['1 2\n', 'e\n', 3, null, false])
})

test('timeout kills grandchildren', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ps-run-'))
  try {
    const mark = join(dir, 'alive')
    const grandchild = `setTimeout(()=>require("fs").writeFileSync(${JSON.stringify(mark)},"x"),1500)`
    const r = await node(`require("child_process").spawn(process.execPath,["-e",${JSON.stringify(grandchild)}],{stdio:"ignore"}); while(true){}`, { timeoutMs: 600 })
    assert.equal(r.timedOut, true)
    await wait(2500)
    assert.equal(existsSync(mark), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('children left behind by a program that ends are killed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ps-run-'))
  try {
    const mark = join(dir, 'alive')
    const grandchild = `setTimeout(()=>require("fs").writeFileSync(${JSON.stringify(mark)},"x"),1500)`
    const started = Date.now()
    const r = await node(`require("child_process").spawn(process.execPath,["-e",${JSON.stringify(grandchild)}],{stdio:"inherit"}); setTimeout(()=>process.exit(0),300)`, { timeoutMs: 5000 })
    assert.equal(r.code, 0)
    assert.ok(Date.now() - started < 3000, 'waited for the child it left')
    await wait(2000)
    assert.equal(existsSync(mark), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('output limit stops a flood', async () => {
  const r = await node('const s="x".repeat(4096); (function f(){ while(process.stdout.write(s)); process.stdout.once("drain",f) })()', { stdoutBytes: 10_000 })
  assert.deepEqual([r.outputLimit, r.timedOut, r.stdout.length], [true, false, 10_000])
})

test('error output is cut without stopping the program', async () => {
  const r = await node('process.stderr.write("e".repeat(50000)); process.stdout.write("done")', { stderrBytes: 8192 })
  assert.deepEqual([r.code, r.stdout, r.stderr.length], [0, 'done', 8192])
})

test('unread stdin does not fail', async () => {
  assert.equal((await node('', { input: 'x'.repeat(1_048_576) })).code, 0)
})

test('abort kills the process', async () => {
  const stop = new AbortController()
  const started = Date.now()
  setTimeout(() => stop.abort(), 200)
  const r = await node('while(true){}', { signal: stop.signal })
  assert.deepEqual([r.aborted, r.timedOut], [true, false])
  assert.ok(Date.now() - started < 3000)
})

test('an aborted signal starts nothing', async () => {
  const r = await node('console.log("ran")', { signal: AbortSignal.abort() })
  assert.deepEqual([r.aborted, r.stdout], [true, ''])
})

test('a program that cannot start is reported', async () => {
  const r = await spawn('/no/such/file', [], { cwd: tmpdir(), input: '', timeoutMs: 1000, stdoutBytes: 10, stderrBytes: 1000 })
  assert.equal(r.code, null)
  assert.match(r.stderr, /ENOENT/)
})

test('environment is minimal', async () => {
  process.env.PS_SECRET = 'x'
  try {
    assert.equal((await node('process.stdout.write(process.env.PS_SECRET ?? "none")')).stdout, 'none')
    assert.equal((await node('process.stdout.write(String(process.env.PATH !== undefined))')).stdout, 'true')
  } finally {
    delete process.env.PS_SECRET
  }
})

// --- the runner over a fake spawn
const good: SpawnResult = { code: 0, signal: null, timedOut: false, outputLimit: false, aborted: false, stdout: '', stderr: '' }
type Call = { file: string; args: readonly string[]; o: Parameters<Spawn>[2] }
function setup(answers: Partial<SpawnResult>[], over: Partial<RunnerDeps> = {}) {
  const calls: Call[] = []
  const removed: string[] = []
  const copied: [string, string][] = []
  const written: [string, string][] = []
  let made = 0
  const deps: RunnerDeps = {
    spawn: async (file, args, o) => {
      calls.push({ file, args, o })
      return { ...good, ...answers[calls.length - 1] }
    },
    findTools: async () => ({ ok: true, tools: ['/bin/T'] }),
    makeTempDir: async () => { made += 1; return '/tmp/t' },
    copyFile: async (from, to) => { copied.push([from, to]) },
    writeFile: async (path, text) => { written.push([path, text]) },
    removeDir: async (p) => { removed.push(p) },
    now: () => 0,
    ...over,
  }
  return { runner: createRunner(deps), calls, removed, copied, written, made: () => made }
}
const sample = (name: string, input = 'i', expected: string | null = 'o') => ({ name, input, expected })
const none = new AbortController().signal

test('compiles with fixed arguments, then runs each sample in order', async () => {
  const { runner, calls, removed, copied } = setup([{}, { stdout: 'o\n' }, { stdout: 'x' }])
  const seen: string[] = []
  const r = await runner.run('/ws/복습/1.cpp', 'cpp', [sample('1'), sample('2')], none, (s) => seen.push(s.name))
  assert.ok(r.ok)
  assert.deepEqual(r.results.map((s) => [s.name, s.status, s.line, s.expected, s.actual]), [['1', 'pass', undefined, undefined, undefined], ['2', 'diff', 1, 'o', 'x']])
  assert.deepEqual(seen, ['1', '2'])
  assert.deepEqual(copied, [['/ws/복습/1.cpp', '/tmp/t/Main.cc']])
  assert.deepEqual([calls[0]!.file, [...calls[0]!.args], calls[0]!.o.cwd], ['/bin/T', ['Main.cc', '-o', 'Main', '-O2', '-Wall', '-lm', '-std=gnu++17', '-DONLINE_JUDGE', '-DBOJ'], '/tmp/t'])
  assert.equal(calls[0]!.o.timeoutMs, 30_000)
  assert.deepEqual([calls[1]!.file, [...calls[1]!.args], calls[1]!.o.cwd, calls[1]!.o.input, calls[1]!.o.timeoutMs, calls[1]!.o.stdoutBytes], ['/tmp/t/Main', [], '/tmp/t', 'i', 5_000, 1_048_576])
  assert.deepEqual(removed, ['/tmp/t'])
})

test('tells the ways a program fails apart', async () => {
  const { runner } = setup([{}, { timedOut: true, code: null, signal: 'SIGKILL' }, { outputLimit: true, code: null, signal: 'SIGKILL' }, { code: 3, stderr: 'boom' }, { code: null, signal: 'SIGSEGV' }])
  const r = await runner.run('/s.cpp', 'cpp', ['1', '2', '3', '4'].map((n) => sample(n)), none, () => {})
  assert.ok(r.ok)
  assert.deepEqual(r.results.map((s) => [s.status, s.exitCode, s.signal, s.stderr]), [['timeout', null, 'SIGKILL', ''], ['output-limit', null, 'SIGKILL', ''], ['runtime', 3, null, 'boom'], ['runtime', null, 'SIGSEGV', '']])
})

test('a compile error stops before running', async () => {
  const { runner, calls, removed } = setup([{ code: 1, stderr: 'error: x' }])
  assert.deepEqual(await runner.run('/s.cpp', 'cpp', [sample('1')], none, () => {}), { ok: false, code: 'compile', message: 'error: x' })
  assert.deepEqual([calls.length, removed], [1, ['/tmp/t']])
  assert.equal(calls[0]!.o.stderrBytes, 8192)
})

test('a compile that takes too long says so', async () => {
  const r = await setup([{ timedOut: true, code: null }]).runner.run('/s.cpp', 'cpp', [sample('1')], none, () => {})
  assert.ok(!r.ok && r.code === 'compile' && r.message.includes('30초'))
})

test('a tool that is not found stops before anything is made', async () => {
  const { runner, calls, made } = setup([], { findTools: async () => ({ ok: false, message: 'M' }) })
  assert.deepEqual(await runner.run('/s.cpp', 'cpp', [sample('1')], none, () => {}), { ok: false, code: 'no-compiler', message: 'M' })
  assert.deepEqual([calls.length, made()], [0, 0])
})

test('the time budget skips the rest and shortens the last one', async () => {
  let t = 0
  const limits: number[] = []
  const { runner } = setup([], {
    now: () => t,
    spawn: async (_file, _args, o) => {
      limits.push(o.timeoutMs)
      t += limits.length === 1 ? 97_000 : 4_000 // the compile, then each program
      return { ...good, stdout: 'o' }
    },
  })
  const r = await runner.run('/s.cpp', 'cpp', [sample('1'), sample('2')], none, () => {})
  assert.ok(r.ok)
  assert.deepEqual(r.results.map((s) => s.status), ['pass', 'not-run'])
  assert.deepEqual(limits, [30_000, 3_000])
})

test('a sample without an expected output is skipped', async () => {
  const { runner, calls } = setup([{}])
  const r = await runner.run('/s.cpp', 'cpp', [sample('u1', 'i', null)], none, () => {})
  assert.ok(r.ok && r.results[0]!.status === 'skipped')
  assert.equal(calls.length, 1)
})

test('stopping ends the run and removes the folder', async () => {
  const stop = new AbortController()
  const { runner, calls, removed } = setup([{}, { aborted: true, code: null }])
  const results: SampleResultView[] = []
  const r = await runner.run('/s.cpp', 'cpp', [sample('1'), sample('2')], stop.signal, (s) => results.push(s))
  assert.ok(!r.ok && r.code === 'failed' && r.message.includes('중지'))
  assert.deepEqual([calls.length, results.length, removed], [2, 0, ['/tmp/t']])
})

test('the folder is removed when something throws', async () => {
  const { runner, removed } = setup([], { spawn: async () => { throw new Error('x') } })
  await assert.rejects(runner.run('/s.cpp', 'cpp', [sample('1')], none, () => {}))
  assert.deepEqual(removed, ['/tmp/t'])
})

test('limits are those of the design', () => {
  assert.deepEqual(LIMITS, { compileMs: 30_000, sampleMs: 5_000, totalMs: 100_000, stdoutBytes: 1_048_576, stderrBytes: 8_192 })
})

// --- the real tools, when this machine has them
const SOURCES: Record<LanguageId, { ok: string; bad: string }> = {
  cpp: { ok: '#include <bits/stdc++.h>\nusing namespace std;\nint main(){int a,b;cin>>a>>b;cout<<a+b<<"\\n";}\n', bad: 'int main(){ oops }\n' },
  c: { ok: '#include <stdio.h>\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%d\\n",a+b);return 0;}\n', bad: 'int main(void){ oops }\n' },
  python: { ok: 'a, b = map(int, input().split())\nprint(a + b)\n', bad: 'def f(:\n    oops\n' },
  java: { ok: 'import java.util.*;\npublic class Main { public static void main(String[] x) { Scanner s = new Scanner(System.in); System.out.println(s.nextInt() + s.nextInt()); } }\n', bad: 'public class Other { public static void main(String[] x) { oops } }\n' },
  javascript: { ok: "const [a, b] = require('fs').readFileSync('/dev/stdin', 'utf8').trim().split(/\\s+/).map(Number)\nconsole.log(a + b)\n", bad: '' },
}
const realDeps = nodeRunnerDeps()
for (const language of LANGUAGES) {
  const found = await realDeps.findTools(language.id)
  if (!found.ok) {
    test(`real tools: ${language.label} is not on this machine`, () => {})
    continue
  }
  test(`real tools: ${language.label} adds two numbers`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ps-src-'))
    try {
      // Named like a BaekjoonHub file, not Main: the runner copies it.
      const src = join(dir, `타임머신.${language.ext}`)
      await writeFile(src, SOURCES[language.id].ok)
      const run = createRunner(realDeps)
      const r = await run.run(src, language.id, [sample('1', '1 2\n', '3\n'), sample('2', '2 2\n', '5\n')], none, () => {})
      assert.ok(r.ok, JSON.stringify(r))
      assert.deepEqual(r.results.map((s) => [s.status, s.line, s.expected, s.actual]), [['pass', undefined, undefined, undefined], ['diff', 1, '5', '4']])
      if (language.id === 'javascript') return
      await writeFile(src, SOURCES[language.id].bad)
      const bad = await run.run(src, language.id, [sample('1')], none, () => {})
      assert.ok(!bad.ok && bad.code === 'compile' && bad.message !== '', JSON.stringify(bad))
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
}

test('a Node program keeps all its output when it exits at once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ps-src-'))
  try {
    const src = join(dir, 'a.js')
    await writeFile(src, "let s='';for(let i=0;i<50000;i++)s+=i+'\\n';process.stdout.write(s);process.exit(0)\n")
    const expected = Array.from({ length: 50000 }, (_, i) => `${i}\n`).join('')
    const run = createRunner({ ...realDeps, findTools: async () => ({ ok: true, tools: [process.execPath] }) })
    const r = await run.run(src, 'javascript', [sample('1', '', expected)], none, () => {})
    assert.ok(r.ok && r.results[0]!.status === 'pass', JSON.stringify(r).slice(0, 300))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a folder that cannot be removed does not change the result', async () => {
  const { runner } = setup([{}, { stdout: 'o' }], { removeDir: async () => { throw new Error('EACCES') } })
  const r = await runner.run('/s.cpp', 'cpp', [sample('1')], none, () => {})
  assert.ok(r.ok && r.results[0]!.status === 'pass')
})

test('the real folder is gone after a run that could not compile', async () => {
  const dirs: string[] = []
  const deps = nodeRunnerDeps()
  const runner = createRunner({ ...deps, findTools: async () => ({ ok: true, tools: [process.execPath] }), copyFile: async () => {}, makeTempDir: async () => { const d = await deps.makeTempDir(); dirs.push(d); return d } })
  await runner.run('/s.cpp', 'cpp', [sample('1')], none, () => {}) // node refuses these arguments: a compile error
  assert.equal(dirs.length, 1)
  assert.equal(existsSync(dirs[0]!), false)
})

test('the real folder is gone after a stopped run', async () => {
  const dirs: string[] = []
  const deps = nodeRunnerDeps()
  const stop = new AbortController()
  const runner = createRunner({ ...deps, findTools: async () => ({ ok: true, tools: ['/bin/sleep'] }), copyFile: async () => {}, makeTempDir: async () => { const d = await deps.makeTempDir(); dirs.push(d); return d }, spawn: (_f, _a, o) => deps.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], o) })
  setTimeout(() => stop.abort(), 100)
  const r = await runner.run('/s.cpp', 'cpp', [sample('1')], stop.signal, () => {})
  assert.ok(!r.ok && r.code === 'failed')
  assert.deepEqual([dirs.length, existsSync(dirs[0]!)], [1, false])
})

test('each language is prepared and run with the fixed arguments', () => {
  const at = (l: LanguageId, tools: string[]) => {
    const c = commandsFor(l, tools, '/tmp/t')
    return [c.prepare === null ? null : [c.prepare.file, c.prepare.args], [c.run.file, c.run.args]]
  }
  assert.deepEqual(at('cpp', ['/g']), [['/g', ['Main.cc', '-o', 'Main', '-O2', '-Wall', '-lm', '-std=gnu++17', '-DONLINE_JUDGE', '-DBOJ']], ['/tmp/t/Main', []]])
  assert.deepEqual(at('c', ['/g']), [['/g', ['Main.c', '-o', 'Main', '-O2', '-Wall', '-lm', '-std=gnu11', '-DONLINE_JUDGE', '-DBOJ']], ['/tmp/t/Main', []]])
  assert.deepEqual(at('python', ['/p']), [['/p', ['-W', 'ignore', '-c', "import py_compile; py_compile.compile(r'Main.py', doraise=True)"]], ['/p', ['-W', 'ignore', 'Main.py']]])
  assert.deepEqual(at('java', ['/jc', '/j']), [['/jc', ['--release', '11', '-J-Xss512m', '-encoding', 'UTF-8', 'Main.java']], ['/j', ['-Xss512m', '-Dfile.encoding=UTF-8', '-XX:+UseSerialGC', '-DONLINE_JUDGE=1', '-DBOJ=1', 'Main']]])
  assert.deepEqual(at('javascript', ['/n']), [null, ['/n', ['--stack-size=7800', '--require', '/tmp/t/stdout-sync.cjs', 'Main.js']]])
})

test("the source is copied as Main with the language's extension", async () => {
  const cpp = setup([{}, { stdout: 'o' }])
  await cpp.runner.run('/ws/복습/1.cpp', 'cpp', [sample('1')], none, () => {})
  const java = setup([{}, { stdout: 'o' }])
  await java.runner.run('/ws/백준/Gold/1. 타임머신/타임머신.java', 'java', [sample('1')], none, () => {})
  assert.deepEqual([...cpp.copied, ...java.copied], [['/ws/복습/1.cpp', '/tmp/t/Main.cc'], ['/ws/백준/Gold/1. 타임머신/타임머신.java', '/tmp/t/Main.java']])
  assert.deepEqual([java.calls[0]!.o.cwd, java.calls[1]!.o.cwd], ['/tmp/t', '/tmp/t'])
})

test('a language without a preparing step runs at once', async () => {
  const { runner, calls, written } = setup([{ stdout: 'o' }])
  const r = await runner.run('/ws/a.js', 'javascript', [sample('1')], none, () => {})
  assert.ok(r.ok && r.results[0]!.status === 'pass')
  assert.deepEqual([calls.length, calls[0]!.o.input, calls[0]!.o.timeoutMs, calls[0]!.args.at(-1)], [1, 'i', 5_000, 'Main.js'])
  assert.deepEqual(written, [['/tmp/t/stdout-sync.cjs', STDOUT_SYNC], ['/tmp/t/package.json', '{"type":"commonjs"}\n']])
  assert.ok(STDOUT_SYNC.includes('setBlocking(true)'))
})

test('a failed preparing step is a compile failure, for every language', async () => {
  const py = await setup([{ code: 1, stderr: 'SyntaxError' }]).runner.run('/a.py', 'python', [sample('1')], none, () => {})
  assert.deepEqual(py, { ok: false, code: 'compile', message: 'SyntaxError' })
  const java = await setup([{ code: 1, stderr: 'error: class Other is public' }]).runner.run('/a.java', 'java', [sample('1')], none, () => {})
  assert.ok(!java.ok && java.code === 'compile')
})

// --- deferred minors
test('a Node program runs as CommonJS whatever is above its folder', async () => {
  const { runner, written } = setup([{ stdout: 'o' }])
  await runner.run('/ws/a.js', 'javascript', [sample('1')], none, () => {})
  assert.deepEqual(written.find(([p]) => p === '/tmp/t/package.json'), ['/tmp/t/package.json', '{"type":"commonjs"}\n'])
})

test('finding the tools counts toward the time budget', async () => {
  let t = 0
  const limits: number[] = []
  const { runner } = setup([], {
    now: () => t,
    findTools: async () => { t += 96_000; return { ok: true, tools: ['/bin/T'] } },
    spawn: async (_f, _a, o) => { limits.push(o.timeoutMs); return { ...good, stdout: 'o' } },
  })
  const r = await runner.run('/s.cpp', 'cpp', [sample('1')], none, () => {})
  assert.ok(r.ok)
  assert.deepEqual(limits, [4_000, 4_000])
})

test('nothing is compiled once the time for the run is over', async () => {
  let t = 0
  const { runner, calls } = setup([], { now: () => t, findTools: async () => { t += 100_000; return { ok: true, tools: ['/bin/T'] } } })
  const r = await runner.run('/s.cpp', 'cpp', [sample('1')], none, () => {})
  assert.ok(!r.ok && r.message.includes('100초'), JSON.stringify(r))
  assert.equal(calls.length, 0)
})

// --- Programmers: running a solution function
type FnAnswer = Partial<SpawnResult> & { result?: string }
function fnSetup(source: string, answers: FnAnswer[], over: Partial<RunnerDeps> = {}) {
  const results = new Map<string, string>()
  let k = 0
  const base = setup([], {
    spawn: async (file, args, o) => {
      base.calls.push({ file, args, o })
      const a = answers[k] ?? {}
      k += 1
      if (a.result !== undefined) results.set(String(args.at(-1)), a.result)
      return { ...good, ...a }
    },
    readFile: async (path) => {
      if (path === '/ws/sol') return { ok: true, text: source }
      const r = results.get(path)
      return r === undefined ? { ok: false, reason: 'missing' } : { ok: true, text: r }
    },
    ...over,
  })
  return base
}
const fs = (name: string, args: string, expected: string | null = '0') => ({ name, args, expected })
const RESULT = /^\/tmp\/t\/result-[0-9a-f]{16}\.json$/
// The arguments with a result file in last place shown as R.
const resultAs = (args: readonly string[]): string[] => args.map((a, k) => (k === args.length - 1 && RESULT.test(a) ? 'R' : a))
const CPP_FN = '#include <vector>\nusing namespace std;\nint solution(vector<int> a) {\n  return 0;\n}\n'

test('a function run writes the harness, compiles once and runs each sample with its arguments and a result file', async () => {
  const { runner, calls, written, removed } = fnSetup(CPP_FN, [{}, { result: '3', stdout: 'dbg' }, { result: '7' }])
  const seen: string[] = []
  const r = await runner.runFunction('/ws/sol', 'cpp', [fs('u1', '[[1, 2]]', '3'), fs('u2', '[[5]]', '6')], none, (s) => seen.push(s.name))
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(r.results.map((s) => [s.name, s.status, s.expected, s.actual, s.output]), [['u1', 'pass', undefined, undefined, 'dbg'], ['u2', 'diff', '6', '7', undefined]])
  assert.deepEqual(seen, ['u1', 'u2'])
  assert.deepEqual(written.map(([p]) => p), ['/tmp/t/Main.cpp'])
  assert.ok(written[0]![1].startsWith(CPP_FN) && written[0]![1].includes('int main(int argc, char** argv)'))
  assert.deepEqual([calls[0]!.file, [...calls[0]!.args], calls[0]!.o.timeoutMs], ['/bin/T', ['Main.cpp', '-o', 'Main', '-O2', '-Wall', '-lm', '-std=gnu++17'], 30_000])
  assert.deepEqual([calls[1]!.file, calls[1]!.o.input, calls[1]!.o.timeoutMs], ['/tmp/t/Main', '[[1, 2]]', 5_000])
  // Each sample writes to a file of its own whose name no sample before it could know.
  const [first, second] = [calls[1]!.args, calls[2]!.args].map((a) => String(a.at(-1)))
  assert.ok(RESULT.test(first!) && RESULT.test(second!) && first !== second, `${first} ${second}`)
  assert.deepEqual([calls[1]!.args.length, calls[2]!.args.length], [1, 1])
  assert.deepEqual(removed, ['/tmp/t'])
})

test('Java compiles Solution.java with Main.java and passes the result file to Main', async () => {
  const java = 'class Solution {\n  public int solution(int[][] grid) {\n    return 0;\n  }\n}'
  const { runner, calls, written } = fnSetup(java, [{}, { result: '0' }], { findTools: async () => ({ ok: true, tools: ['/jc', '/j'] }) })
  const r = await runner.runFunction('/ws/sol', 'java', [fs('u1', '[[[1]]]')], none, () => {})
  assert.ok(r.ok && r.results[0]!.status === 'pass', JSON.stringify(r))
  assert.deepEqual(written.map(([p]) => p), ['/tmp/t/Solution.java', '/tmp/t/Main.java'])
  assert.deepEqual([calls[0]!.file, [...calls[0]!.args]], ['/jc', ['--release', '11', '-J-Xss512m', '-encoding', 'UTF-8', 'Solution.java', 'Main.java']])
  assert.deepEqual([calls[1]!.file, resultAs(calls[1]!.args)], ['/j', ['-Xss512m', '-Dfile.encoding=UTF-8', '-XX:+UseSerialGC', 'Main', 'R']])
})

test('Python and JavaScript run Main with the result file', async () => {
  const py = fnSetup('def solution(a):\n    return a\n', [{}, { result: '1' }], { findTools: async () => ({ ok: true, tools: ['/p'] }) })
  await py.runner.runFunction('/ws/sol', 'python', [fs('u1', '[1]', '1')], none, () => {})
  assert.deepEqual(py.calls.map((c) => [c.file, resultAs(c.args)]), [
    ['/p', ['-W', 'ignore', '-c', "import py_compile; py_compile.compile(r'Main.py', doraise=True)"]],
    ['/p', ['-W', 'ignore', 'Main.py', 'R']],
  ])
  const js = fnSetup('function solution(a) { return a }', [{ result: '1' }], { findTools: async () => ({ ok: true, tools: ['/n'] }) })
  const r = await js.runner.runFunction('/ws/sol', 'javascript', [fs('u1', '[1]', '1')], none, () => {})
  assert.ok(r.ok && r.results[0]!.status === 'pass')
  assert.deepEqual(js.calls.map((c) => [c.file, resultAs(c.args)]), [['/n', ['--stack-size=7800', '--require', '/tmp/t/stdout-sync.cjs', 'Main.js', 'R']]])
  assert.deepEqual(js.written.map(([p]) => p).sort(), ['/tmp/t/Main.js', '/tmp/t/package.json', '/tmp/t/stdout-sync.cjs'])
})

test('the number mode comes from the declared return type (C++, Java) or the expected value (Python, JavaScript)', async () => {
  const verdict = async (language: 'cpp' | 'python', source: string, expected: string, result: string) => {
    const { runner } = fnSetup(source, language === 'cpp' ? [{}, { result }] : [{}, { result }])
    const r = await runner.runFunction('/ws/sol', language, [fs('u1', '[1]', expected)], none, () => {})
    return r.ok ? r.results[0]!.status : r.message
  }
  const dbl = 'double solution(int n) {\n  return 0;\n}'
  const vecDbl = '#include <vector>\nstd::vector<double> solution(int n) {\n  return {};\n}'
  const int = 'long long solution(int n) {\n  return 0;\n}'
  const py = 'def solution(n):\n    return n\n'
  assert.deepEqual([
    await verdict('cpp', dbl, '0.5', '0.5000001'), await verdict('cpp', vecDbl, '[1, 2]', '[1.0000001, 2]'),
    await verdict('cpp', int, '1', '1.0'), await verdict('cpp', int, '9007199254740993', '9007199254740992'),
    await verdict('python', py, '1.0', '1'), await verdict('python', py, '1', '1.0'),
  ], ['pass', 'pass', 'diff', 'diff', 'pass', 'diff'])
})

test('what a function run cannot judge is told apart', async () => {
  const big = 'x'.repeat(9_000)
  const { runner } = fnSetup(CPP_FN, [{}, {}, { result: 'NaN' }, { timedOut: true }, { code: 1, stderr: 'boom' }, { outputLimit: true }, { result: '0', stdout: big }])
  const r = await runner.runFunction('/ws/sol', 'cpp', ['1', '2', '3', '4', '5'].map((n) => fs(n, '[[1]]')).concat([fs('6', '[[1]]', null), fs('7', '[[1]]')]), none, () => {})
  assert.ok(r.ok, JSON.stringify(r))
  const [missing, nan, timeout, runtime, limit, skipped, shown] = r.results
  assert.deepEqual([missing!.status, missing!.exitCode], ['runtime', 0])
  assert.ok(missing!.stderr.includes('결과'), missing!.stderr) // ended before solution returned
  assert.deepEqual([nan!.status, nan!.actual], ['diff', 'NaN']) // not JSON: shown as written, never equal
  assert.deepEqual([timeout!.status, runtime!.status, runtime!.stderr, limit!.status, skipped!.status], ['timeout', 'runtime', 'boom', 'output-limit', 'skipped'])
  assert.ok(shown!.status === 'pass' && shown!.output!.length < 8_300 && shown!.output!.startsWith('xxx'))
})

test('a result file too big to read is an output limit', async () => {
  const { runner } = fnSetup(CPP_FN, [{}, {}], {
    readFile: async (path) => (path === '/ws/sol' ? { ok: true, text: CPP_FN } : { ok: false, reason: 'too-big' }),
  })
  const r = await runner.runFunction('/ws/sol', 'cpp', [fs('1', '[[1]]')], none, () => {})
  assert.ok(r.ok && r.results[0]!.status === 'output-limit', JSON.stringify(r))
})

test('a function run stops before anything is made when the code or the samples cannot be run', async () => {
  const stops = async (language: 'cpp' | 'java' | 'python', source: string, samples = [fs('u1', '[[1]]')]) => {
    const s = fnSetup(source, [])
    const r = await s.runner.runFunction('/ws/sol', language, samples, none, () => {})
    assert.equal(s.made(), 0)
    assert.equal(s.calls.length, 0)
    return r.ok ? 'ran' : r.message
  }
  assert.equal(await stops('cpp', '// 프로그래머스 편집기의 초기 코드를 여기에 붙여 넣으세요.\n'), '초기 코드를 붙여 넣은 뒤 실행하세요.')
  assert.equal(await stops('python', '# 프로그래머스 편집기의 초기 코드를 여기에 붙여 넣으세요.\n'), '초기 코드를 붙여 넣은 뒤 실행하세요.')
  assert.equal(await stops('cpp', 'int main() { return 0; }'), 'solution 함수를 찾지 못했습니다(입출력형 문제는 로컬 실행을 지원하지 않습니다)')
  assert.ok((await stops('java', 'class Solution {\n  public int solution(java.util.List<Integer> x) { return 0; }\n}')).includes('2번째 줄'))
  assert.equal(await stops('cpp', CPP_FN, [fs('u1', '[[1]]'), fs('u2', '[[1], 2]')]), '예제 u2의 인자가 2개인데 solution은 1개를 받습니다.')
  assert.ok((await stops('cpp', CPP_FN, [fs('u1', '[[1]')])).startsWith('예제 u1의 인자를 읽지 못했습니다'))
  assert.ok((await stops('cpp', CPP_FN, [fs('u1', '{"a": 1}')])).startsWith('예제 u1의 인자를 읽지 못했습니다'))
  assert.ok((await stops('cpp', CPP_FN, [fs('u1', '[[1]]', '[1')])).startsWith('예제 u1의 결과를 읽지 못했습니다'))
})

test('a function run that is stopped removes its folder', async () => {
  const stop = new AbortController()
  const { runner, removed } = fnSetup(CPP_FN, [{}, { aborted: true }])
  const r = await runner.runFunction('/ws/sol', 'cpp', [fs('1', '[[1]]')], stop.signal, () => {})
  assert.deepEqual(r, { ok: false, code: 'failed', message: '중지했습니다.' })
  assert.deepEqual(removed, ['/tmp/t'])
})

// The real tools: values come back as they went, and what is printed after the return changes nothing.
const ROUND_TRIP: Record<'cpp' | 'java' | 'python' | 'javascript', { source: string; samples: ReturnType<typeof fs>[] }[]> = {
  cpp: [
    { source: '#include <string>\n#include <vector>\nusing namespace std;\nvector<string> solution(vector<string> s) {\n  return s;\n}\n',
      samples: [fs('empty', '[[]]', '[]'), fs('text', '[["", " ", "a\\nb\\t\\"\\\\", "한글 😀", "\\u0001"]]', '["", " ", "a\\nb\\t\\"\\\\", "한글 😀", "\\u0001"]'), fs('escaped', '[["\\uac00\\ud83d\\ude00"]]', '["가😀"]'), fs('lone', '[["\\ud800X가"]]', '["\\ud800X가"]')] },
    { source: '#include <vector>\nusing namespace std;\nvector<vector<long long>> solution(vector<vector<long long>> a) {\n  return a;\n}\n',
      samples: [fs('nested', '[[[9007199254740993, -9223372036854775808], [], [0]]]', '[[9007199254740993, -9223372036854775808], [], [0]]')] },
    { source: 'double solution(double x, bool twice) {\n  return twice ? x * 2 : x;\n}\n', samples: [fs('float', '[0.1, true]', '0.2'), fs('third', '[0.3333333333333333, false]', '0.3333333333333333')] },
  ],
  java: [
    { source: 'class Solution {\n  public String[] solution(String[] s) {\n    return s;\n  }\n}\n',
      samples: [fs('empty', '[[]]', '[]'), fs('text', '[["", " ", "a\\nb\\t\\"\\\\", "한글 😀", "\\u0001"]]', '["", " ", "a\\nb\\t\\"\\\\", "한글 😀", "\\u0001"]'), fs('escaped', '[["\\uac00\\ud83d\\ude00"]]', '["가😀"]'), fs('lone', '[["\\ud800X가"]]', '["\\ud800X가"]')] },
    { source: 'class Solution {\n  public long[][] solution(long[][] a) {\n    return a;\n  }\n}\n',
      samples: [fs('nested', '[[[9007199254740993, -9223372036854775808], [], [0]]]', '[[9007199254740993, -9223372036854775808], [], [0]]')] },
    { source: 'public class Solution {\n  public double solution(double x, boolean twice) {\n    return twice ? x * 2 : x;\n  }\n}\n', samples: [fs('float', '[0.1, true]', '0.2')] },
  ],
  python: [
    { source: 'import atexit\natexit.register(lambda: print("bye"))\n\ndef solution(x):\n    print("no newline", end="")\n    return x\n',
      samples: [fs('empty', '[[]]', '[]'), fs('nested', '[[[1, 2], [3]]]', '[[1, 2], [3]]'), fs('text', '["a\\nb 한글 😀"]', '"a\\nb 한글 😀"'), fs('big', '[9007199254740993]', '9007199254740993'), fs('float', '[0.5]', '0.5'), fs('huge', `[1${'0'.repeat(5000)}]`, `1${'0'.repeat(5000)}`)] },
  ],
  javascript: [
    { source: 'function solution(x) {\n  setTimeout(() => console.log("later"), 10)\n  process.stdout.write("no newline")\n  return x\n}\n',
      samples: [fs('empty', '[[]]', '[]'), fs('nested', '[[[1, 2], [3]]]', '[[1, 2], [3]]'), fs('text', '["a\\nb 한글 😀"]', '"a\\nb 한글 😀"'), fs('float', '[0.5]', '0.5')] },
  ],
}
for (const language of ['cpp', 'java', 'python', 'javascript'] as const) {
  const found = await realDeps.findTools(language)
  if (!found.ok) {
    test(`real tools: ${language} functions are not on this machine`, () => {})
    continue
  }
  test(`real tools: ${language} solution values round trip`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ps-fn-'))
    try {
      for (const [k, c] of ROUND_TRIP[language].entries()) {
        const src = join(dir, `${k}.src`)
        await writeFile(src, c.source)
        const r = await createRunner(realDeps).runFunction(src, language, c.samples, none, () => {})
        assert.ok(r.ok, JSON.stringify(r))
        assert.deepEqual(r.results.map((s) => [s.name, s.status]), c.samples.map((s) => [s.name, 'pass']), JSON.stringify(r.results))
        if (language === 'python') assert.ok(r.results.every((s) => s.output === 'no newlinebye\n'), JSON.stringify(r.results.map((s) => s.output)))
        if (language === 'javascript') assert.ok(r.results.every((s) => s.output === 'no newlinelater\n'), JSON.stringify(r.results.map((s) => s.output)))
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
}

test('a result written before the output went past its limit still decides', async () => {
  const { runner } = fnSetup(CPP_FN, [{}, { outputLimit: true, result: '0', stdout: 'x'.repeat(10) }, { outputLimit: true }])
  const r = await runner.runFunction('/ws/sol', 'cpp', [fs('1', '[[1]]'), fs('2', '[[1]]')], none, () => {})
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(r.results.map((s) => [s.status, s.output]), [['pass', 'xxxxxxxxxx'], ['output-limit', undefined]])
})

// JSON.stringify writes NaN, Infinity and a missing return as null, and 1e21 in an exponent.
const JS_VERDICTS = 'function solution(k) {\n  if (k === 0) return NaN\n  if (k === 1) return undefined\n  if (k === 2) return [Infinity, -Infinity]\n  if (k === 3) return 1e21\n  return [-0, 2 ** 60]\n}\n'
if ((await realDeps.findTools('javascript')).ok) {
  test('real tools: javascript values JSON cannot hold are never equal to null, and big integers keep their digits', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ps-fn-'))
    try {
      const src = join(dir, 'v.js')
      await writeFile(src, JS_VERDICTS)
      const samples = [fs('nan', '[0]', 'null'), fs('undefined', '[1]', 'null'), fs('inf', '[2]', '[null, null]'), fs('e21', '[3]', '1000000000000000000000'), fs('ints', '[4]', '[0, 1152921504606846976]')]
      const r = await createRunner(realDeps).runFunction(src, 'javascript', samples, none, () => {})
      assert.ok(r.ok, JSON.stringify(r))
      assert.deepEqual(r.results.map((s) => [s.name, s.status]), [['nan', 'diff'], ['undefined', 'diff'], ['inf', 'diff'], ['e21', 'pass'], ['ints', 'pass']], JSON.stringify(r.results))
      assert.deepEqual(r.results.slice(0, 3).map((s) => s.actual), ['NaN', 'undefined', '[Infinity, -Infinity]'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
}

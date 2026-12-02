// Prepares one file (compiles it, or checks its syntax) and runs it on each sample, on this machine. The file is copied
// into a folder of its own as Main.<ext>, the name the judge gives it. Every program gets its own process group, and the
// whole group is killed when it is over or past its limit. A child that leaves the group on purpose (setsid) is out of reach.
// A Programmers solution is a function: it runs inside a harness that writes what it returns to a result file.
import { spawn as spawnChild } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareOutput } from './compare'
import { type HarnessLanguage, harnessFor, NODE_PACKAGE, STDOUT_SYNC, STDOUT_SYNC_FILE } from './harness'
import { compareJson, type JsonValue, type NumberMode, parseJson, stringifyJson } from './jsonValue'
import { languageById } from './languages'
import type { LanguageId, SampleResultView } from './protocol'
import { isPlaceholderOnly, readSignature, type TypedSignature, type ValueType } from './signature'
import { cachedTools, findTools, type Found, isExecutableFile, nodeToolEnv, realpathOf } from './toolchain'

export const LIMITS = { compileMs: 30_000, sampleMs: 5_000, totalMs: 100_000, stdoutBytes: 1_048_576, stderrBytes: 8_192 } as const

export type SpawnResult = {
  code: number | null
  signal: string | null
  timedOut: boolean
  outputLimit: boolean
  aborted: boolean
  stdout: string
  stderr: string
}
export type Spawn = (file: string, args: readonly string[], o: {
  cwd: string
  input: string
  timeoutMs: number
  stdoutBytes: number
  stderrBytes: number
  signal?: AbortSignal
}) => Promise<SpawnResult>

const ENV_KEPT = ['PATH', 'HOME', 'LANG']
/** How long to wait for the pipes of a program that has ended, in case something it started still holds them. */
const DRAIN_MS = 500

// What fits under the limit; the rest is dropped.
function collector(limit: number): { add(chunk: Buffer): boolean; text(): string } {
  const chunks: Buffer[] = []
  let size = 0
  return {
    add(chunk) {
      const room = limit - size
      if (room > 0) chunks.push(chunk.subarray(0, room))
      size += chunk.length
      return size <= limit
    },
    text: () => Buffer.concat(chunks).toString('utf8'),
  }
}

export function nodeSpawn(): Spawn {
  return (file, args, o) =>
    new Promise((resolve) => {
      const result: SpawnResult = { code: null, signal: null, timedOut: false, outputLimit: false, aborted: false, stdout: '', stderr: '' }
      if (o.signal?.aborted) return resolve({ ...result, aborted: true })
      const env = Object.fromEntries(ENV_KEPT.flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k]]])))
      const out = collector(o.stdoutBytes)
      const err = collector(o.stderrBytes)
      const child = spawnChild(file, [...args], { cwd: o.cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] })
      let settled = false
      let drain: ReturnType<typeof setTimeout> | undefined

      const killGroup = (): void => {
        if (child.pid === undefined) return
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          // Nothing is left in the group.
        }
      }
      const onAbort = (): void => {
        result.aborted = true
        killGroup()
      }
      const timer = setTimeout(() => {
        result.timedOut = true
        killGroup()
      }, o.timeoutMs)
      const finish = (): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        clearTimeout(drain)
        o.signal?.removeEventListener('abort', onAbort)
        child.stdout.destroy()
        child.stderr.destroy()
        resolve({ ...result, stdout: out.text(), stderr: err.text() })
      }

      o.signal?.addEventListener('abort', onAbort, { once: true })
      child.stdout.on('data', (chunk: Buffer) => {
        if (out.add(chunk) || result.outputLimit) return
        result.outputLimit = true
        killGroup()
      })
      child.stderr.on('data', (chunk: Buffer) => void err.add(chunk))
      // A program may end without reading its input.
      child.stdin.on('error', () => {})
      child.on('error', (error) => {
        err.add(Buffer.from(error.message))
        finish()
      })
      child.on('exit', (code, signal) => {
        clearTimeout(timer)
        result.code = code
        result.signal = signal
        killGroup()
        drain = setTimeout(finish, DRAIN_MS)
      })
      child.on('close', finish)
      child.stdin.end(o.input)
    })
}

export type Command = { file: string; args: string[] }

export { STDOUT_SYNC }
const JUDGE = ['-DONLINE_JUDGE', '-DBOJ']

/** The judge's commands, without what macOS cannot do (-static) and the memory sizes of Java. `tools` is what findTools found. */
export function commandsFor(language: LanguageId, tools: readonly string[], dir: string): { prepare: Command | null; run: Command } {
  const [tool = '', second = ''] = tools
  switch (language) {
    case 'cpp':
      return { prepare: { file: tool, args: ['Main.cc', '-o', 'Main', '-O2', '-Wall', '-lm', '-std=gnu++17', ...JUDGE] }, run: { file: join(dir, 'Main'), args: [] } }
    case 'c':
      return { prepare: { file: tool, args: ['Main.c', '-o', 'Main', '-O2', '-Wall', '-lm', '-std=gnu11', ...JUDGE] }, run: { file: join(dir, 'Main'), args: [] } }
    case 'python':
      return {
        prepare: { file: tool, args: ['-W', 'ignore', '-c', "import py_compile; py_compile.compile(r'Main.py', doraise=True)"] },
        run: { file: tool, args: ['-W', 'ignore', 'Main.py'] },
      }
    case 'java':
      return {
        prepare: { file: tool, args: ['--release', '11', '-J-Xss512m', '-encoding', 'UTF-8', 'Main.java'] },
        run: { file: second, args: ['-Xss512m', '-Dfile.encoding=UTF-8', '-XX:+UseSerialGC', '-DONLINE_JUDGE=1', '-DBOJ=1', 'Main'] },
      }
    case 'javascript':
      return { prepare: null, run: { file: tool, args: ['--stack-size=7800', '--require', join(dir, STDOUT_SYNC_FILE), 'Main.js'] } }
  }
}

/** A Programmers solution's commands: `Main.cpp`, or `Solution.java` with `Main.java`; the result file is added when it runs. */
export function functionCommandsFor(language: HarnessLanguage, tools: readonly string[], dir: string): { prepare: Command | null; run: Command } {
  const [tool = '', second = ''] = tools
  switch (language) {
    case 'cpp':
      return { prepare: { file: tool, args: ['Main.cpp', '-o', 'Main', '-O2', '-Wall', '-lm', '-std=gnu++17'] }, run: { file: join(dir, 'Main'), args: [] } }
    case 'java':
      return {
        prepare: { file: tool, args: ['--release', '11', '-J-Xss512m', '-encoding', 'UTF-8', 'Solution.java', 'Main.java'] },
        run: { file: second, args: ['-Xss512m', '-Dfile.encoding=UTF-8', '-XX:+UseSerialGC', 'Main'] },
      }
    case 'python':
    case 'javascript':
      return commandsFor(language, tools, dir)
  }
}

export type SampleInput = { name: string; input: string; expected: string | null }
/** `args`: the JSON array of arguments; `expected`: the JSON of what it should return. */
export type FunctionSample = { name: string; args: string; expected: string | null }
export type RunOutcome =
  | { ok: true; results: SampleResultView[] }
  | { ok: false; code: 'compile' | 'no-compiler' | 'failed'; message: string }
export type Runner = {
  run(source: string, language: LanguageId, samples: readonly SampleInput[], signal: AbortSignal, onResult: (r: SampleResultView) => void): Promise<RunOutcome>
  runFunction(source: string, language: HarnessLanguage, samples: readonly FunctionSample[], signal: AbortSignal, onResult: (r: SampleResultView) => void): Promise<RunOutcome>
}
export type ReadResult = { ok: true; text: string } | { ok: false; reason: 'missing' | 'too-big' }
export type RunnerDeps = {
  spawn: Spawn
  findTools(language: LanguageId): Promise<Found>
  makeTempDir(): Promise<string>
  copyFile(from: string, to: string): Promise<void>
  writeFile(path: string, text: string): Promise<void>
  /** A regular file's text, up to `maxBytes`; a link, a pipe or a folder is missing. */
  readFile?(path: string, maxBytes: number): Promise<ReadResult>
  removeDir(path: string): Promise<void>
  now(): number
}

/** The source of a function run, and the result file a run writes, are read up to this many bytes. */
export const SOURCE_BYTES = 1_048_576
// What a sample printed, and the values of a difference, are shown up to this many characters.
const SHOWN_CHARS = 8_192

export async function readFileCapped(path: string, maxBytes: number): Promise<ReadResult> {
  let handle
  try {
    // Without following a link, and without waiting on a pipe a program may have left in its place.
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch {
    return { ok: false, reason: 'missing' }
  }
  try {
    const st = await handle.stat()
    if (!st.isFile()) return { ok: false, reason: 'missing' }
    if (st.size > maxBytes) return { ok: false, reason: 'too-big' }
    const buf = Buffer.alloc(maxBytes + 1)
    const { bytesRead } = await handle.read(buf, 0, maxBytes + 1, 0)
    if (bytesRead > maxBytes) return { ok: false, reason: 'too-big' }
    return { ok: true, text: buf.subarray(0, bytesRead).toString('utf8') }
  } catch {
    return { ok: false, reason: 'missing' }
  } finally {
    await handle.close().catch(() => {})
  }
}

export function nodeRunnerDeps(): RunnerDeps {
  const spawn = nodeSpawn()
  return {
    spawn,
    findTools: cachedTools((language) => findTools(language, nodeToolEnv(spawn)), isExecutableFile, realpathOf),
    makeTempDir: () => mkdtemp(join(tmpdir(), 'ps-workbench-')),
    copyFile: (from, to) => copyFile(from, to),
    writeFile: (path, text) => writeFile(path, text),
    readFile: readFileCapped,
    removeDir: (path) => rm(path, { recursive: true, force: true }),
    now: Date.now,
  }
}

function judge(name: string, expected: string, r: SpawnResult): SampleResultView {
  const ended = { name, exitCode: r.code, signal: r.signal, stderr: r.stderr }
  if (r.outputLimit) return { ...ended, status: 'output-limit' }
  if (r.timedOut) return { ...ended, status: 'timeout' }
  if (r.code !== 0) return { ...ended, status: 'runtime' }
  const compared = compareOutput(expected, r.stdout)
  if (compared.equal) return { ...ended, status: 'pass' }
  return { ...ended, status: 'diff', line: compared.line, expected: compared.expected, actual: compared.actual }
}

const STOPPED = { ok: false, code: 'failed', message: '중지했습니다.' } as const
const failed = (message: string): RunOutcome => ({ ok: false, code: 'failed', message })
const cut = (text: string): string => (text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}\n…(줄임)` : text)
const hasDouble = (t: ValueType): boolean => t.kind === 'double' || (t.kind === 'array' && hasDouble(t.of))

// A run of a function: the verdict comes from the result file; standard output is only shown.
async function judgeFunction(
  name: string, r: SpawnResult, read: () => Promise<ReadResult>, expected: JsonValue, mode: NumberMode,
): Promise<SampleResultView> {
  const ended: SampleResultView = { name, status: 'runtime', exitCode: r.code, signal: r.signal, stderr: r.stderr, ...(r.stdout === '' ? {} : { output: cut(r.stdout) }) }
  const judged = (actual: JsonValue): SampleResultView => (compareJson(expected, actual, mode).equal
    ? { ...ended, status: 'pass' }
    : { ...ended, status: 'diff', expected: cut(stringifyJson(expected)), actual: cut(stringifyJson(actual)) })
  // Printing past the limit stops the program; a value it wrote before that still decides.
  if (r.outputLimit) {
    const file = await read()
    const value = file.ok ? parseJson(file.text.trim()) : null
    return value?.ok ? judged(value.value) : { ...ended, status: 'output-limit' }
  }
  if (r.timedOut) return { ...ended, status: 'timeout' }
  if (r.code !== 0) return ended
  const file = await read()
  if (!file.ok) {
    if (file.reason === 'too-big') return { ...ended, status: 'output-limit' }
    const note = 'solution이 값을 돌려주기 전에 프로그램이 끝났습니다(결과 파일 없음).'
    return { ...ended, stderr: ended.stderr === '' ? note : `${ended.stderr}${ended.stderr.endsWith('\n') ? '' : '\n'}${note}` }
  }
  const actual = parseJson(file.text.trim())
  // What is not JSON (NaN, Infinity) is shown as written, and is never equal.
  if (!actual.ok) return { ...ended, status: 'diff', expected: cut(stringifyJson(expected)), actual: cut(file.text.trim()) }
  return judged(actual.value)
}

export function createRunner(deps: RunnerDeps): Runner {
  const readFile = deps.readFile ?? readFileCapped

  // Compiling takes its own limit, or what is left of the whole run if that is less. null: it compiled.
  async function prepareStep(prepare: Command, limits: { cwd: string; stderrBytes: number; signal: AbortSignal }, deadline: number): Promise<RunOutcome | null> {
    const left = deadline - deps.now()
    if (left <= 0) return failed('실행 시간(100초)을 도구 찾기에 다 써서 컴파일하지 않았습니다.')
    const timeoutMs = Math.min(LIMITS.compileMs, left)
    const prepared = await deps.spawn(prepare.file, prepare.args, { ...limits, input: '', timeoutMs, stdoutBytes: LIMITS.stderrBytes })
    if (prepared.aborted) return STOPPED
    if (prepared.timedOut) {
      return { ok: false, code: 'compile', message: timeoutMs === LIMITS.compileMs ? '컴파일이 30초를 넘어 멈췄습니다.' : '실행 시간(100초) 안에 컴파일이 끝나지 않아 멈췄습니다.' }
    }
    // Java and Python say some of what went wrong on standard output.
    if (prepared.code !== 0) return { ok: false, code: 'compile', message: prepared.stderr || prepared.stdout }
    return null
  }

  // Each sample in order: one without an expected value is skipped, one past the time for the run is not run.
  async function eachSample<S extends { name: string; expected: unknown }>(
    samples: readonly S[], deadline: number, onResult: (r: SampleResultView) => void,
    runOne: (sample: S, k: number, timeoutMs: number) => Promise<SampleResultView | null>,
  ): Promise<RunOutcome> {
    const results: SampleResultView[] = []
    for (const [k, sample] of samples.entries()) {
      const left = deadline - deps.now()
      let result: SampleResultView
      if (sample.expected === null || left <= 0) {
        result = { name: sample.name, status: sample.expected === null ? 'skipped' : 'not-run', stderr: '' }
      } else {
        const ran = await runOne(sample, k, Math.min(LIMITS.sampleMs, left))
        if (ran === null) return STOPPED
        result = ran
      }
      results.push(result)
      onResult(result)
    }
    return { ok: true, results }
  }

  return {
    async run(source, language, samples, signal, onResult) {
      // Finding the tools (a probe may wait) counts toward the time for the whole run.
      const deadline = deps.now() + LIMITS.totalMs
      const found = await deps.findTools(language)
      if (!found.ok) return { ok: false, code: 'no-compiler', message: found.message }
      const dir = await deps.makeTempDir()
      try {
        const limits = { cwd: dir, stderrBytes: LIMITS.stderrBytes, signal }
        await deps.copyFile(source, join(dir, `Main.${languageById(language).ext}`))
        if (language === 'javascript') {
          await deps.writeFile(join(dir, STDOUT_SYNC_FILE), STDOUT_SYNC)
          await deps.writeFile(join(dir, 'package.json'), NODE_PACKAGE)
        }
        const { prepare, run } = commandsFor(language, found.tools, dir)
        if (prepare !== null) {
          const stop = await prepareStep(prepare, limits, deadline)
          if (stop !== null) return stop
        }
        return await eachSample(samples, deadline, onResult, async (sample, _k, timeoutMs) => {
          const ran = await deps.spawn(run.file, run.args, { ...limits, input: sample.input, timeoutMs, stdoutBytes: LIMITS.stdoutBytes })
          return ran.aborted ? null : judge(sample.name, sample.expected ?? '', ran)
        })
      } finally {
        // A folder that stays behind (a program may lock one it made) does not change how the samples went.
        await deps.removeDir(dir).catch(() => {})
      }
    },

    async runFunction(source, language, samples, signal, onResult) {
      const deadline = deps.now() + LIMITS.totalMs
      // The code and every sample are checked before anything is made.
      const read = await readFile(source, SOURCE_BYTES)
      if (!read.ok) return failed(read.reason === 'too-big' ? '풀이 파일이 1MiB보다 커서 실행하지 않았습니다.' : '풀이 파일을 읽지 못했습니다.')
      if (isPlaceholderOnly(read.text)) return failed('초기 코드를 붙여 넣은 뒤 실행하세요.')
      let signature: TypedSignature | null = null
      if (language === 'cpp' || language === 'java') {
        const shape = readSignature(language, read.text)
        if ('error' in shape) return failed(shape.error)
        signature = shape
      }
      const expected = new Map<string, JsonValue>()
      for (const sample of samples) {
        const args = parseJson(sample.args)
        if (!args.ok || args.value.kind !== 'array') return failed(`예제 ${sample.name}의 인자를 읽지 못했습니다: ${args.ok ? '인자 배열이 아닙니다' : args.reason}`)
        if (signature !== null && args.value.items.length !== signature.params.length) {
          return failed(`예제 ${sample.name}의 인자가 ${args.value.items.length}개인데 solution은 ${signature.params.length}개를 받습니다.`)
        }
        if (sample.expected === null) continue
        const value = parseJson(sample.expected)
        if (!value.ok) return failed(`예제 ${sample.name}의 결과를 읽지 못했습니다: ${value.reason}`)
        expected.set(sample.name, value.value)
      }
      // C++ and Java say by the declared return type; Python and JavaScript by how each expected number is written.
      const mode: NumberMode = signature === null ? 'by-expected' : hasDouble(signature.returns) ? 'float' : 'exact'

      const found = await deps.findTools(language)
      if (!found.ok) return { ok: false, code: 'no-compiler', message: found.message }
      const dir = await deps.makeTempDir()
      try {
        const limits = { cwd: dir, stderrBytes: LIMITS.stderrBytes, signal }
        for (const f of harnessFor(language, read.text, signature).files) await deps.writeFile(join(dir, f.name), f.content)
        const { prepare, run } = functionCommandsFor(language, found.tools, dir)
        if (prepare !== null) {
          const stop = await prepareStep(prepare, limits, deadline)
          if (stop !== null) return stop
        }
        return await eachSample(samples, deadline, onResult, async (sample, _k, timeoutMs) => {
          // A name no sample before this one could know, so none can leave a value, a pipe or a link in its place.
          const resultFile = join(dir, `result-${randomBytes(8).toString('hex')}.json`)
          const ran = await deps.spawn(run.file, [...run.args, resultFile], { ...limits, input: sample.args, timeoutMs, stdoutBytes: LIMITS.stdoutBytes })
          if (ran.aborted) return null
          return judgeFunction(sample.name, ran, () => readFile(resultFile, LIMITS.stdoutBytes), expected.get(sample.name) as JsonValue, mode)
        })
      } finally {
        await deps.removeDir(dir).catch(() => {})
      }
    },
  }
}

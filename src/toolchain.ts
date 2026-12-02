// Finds the programs that compile and run each language. Nothing here runs a solution; the probes ask a program what it
// is (`--version`, `xcode-select -p`, `java_home`) under a short limit. On macOS the commands in /usr/bin may be stand-ins
// that open an install dialog when run, so they are used last, and only once the tools behind them are known to be there.
import { accessSync, constants, readdirSync, realpathSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, posix } from 'node:path'
import type { LanguageId } from './protocol'
import type { Spawn } from './runner'

export type Probe = (file: string, args: readonly string[]) => Promise<{ code: number | null; stdout: string }>
export type ToolEnv = {
  platform: string
  path: string | undefined
  /** A program that can be run. */
  isFile(path: string): boolean
  /** Where a path leads once links are followed; the path itself when it cannot be told. */
  realpath(path: string): string
  list(dir: string): string[]
  probe: Probe
}
/** java is [javac, java]; the others are one program. */
export type Found = { ok: true; tools: string[] } | { ok: false; message: string }

export const KNOWN_DIRS: readonly string[] = ['/opt/homebrew/bin', '/usr/local/bin']
export const PROBE_MS = 5_000

const USR_BIN = '/usr/bin'
const XCODE_SELECT = '/usr/bin/xcode-select'
const JAVA_HOME = '/usr/libexec/java_home'
const LOOKED = `PATH, ${KNOWN_DIRS.join(', ')}`

const MISSING: Record<LanguageId, string> = {
  cpp: `C++ 컴파일러(g++)를 찾지 못했습니다. 본 곳: ${LOOKED}. 설치: brew install gcc`,
  c: `C 컴파일러(gcc)를 찾지 못했습니다. 본 곳: ${LOOKED}, ${USR_BIN}(개발 도구가 있을 때). 설치: xcode-select --install 또는 brew install gcc`,
  python: `Python(python3)을 찾지 못했습니다. 본 곳: ${LOOKED}, ${USR_BIN}(개발 도구가 있을 때). 설치: brew install python`,
  java: `Java(javac, java)를 찾지 못했습니다. 본 곳: ${JAVA_HOME}, ${LOOKED}. JDK 11 이상을 설치하세요.`,
  javascript: `Node.js(node)를 찾지 못했습니다. 본 곳: ${LOOKED}. 설치: brew install node`,
}

/** What a /usr/bin command needs before it is used: nothing, the developer tools, or it is never used. */
type StandIn = 'free' | 'clt' | 'never'

// PATH (without /usr/bin on macOS), then the known folders; each folder once.
function folders(env: ToolEnv): string[] {
  const mac = env.platform === 'darwin'
  // /usr//bin and /usr/bin/ are /usr/bin too.
  const fromPath = (env.path ?? '').split(':').filter((d) => isAbsolute(d)).map((d) => posix.normalize(d).replace(/(.)\/+$/, '$1'))
    .filter((d) => !(mac && d === USR_BIN))
  return [...new Set([...fromPath, ...KNOWN_DIRS])]
}

async function cltReady(env: ToolEnv): Promise<boolean> {
  return env.isFile(XCODE_SELECT) && (await env.probe(XCODE_SELECT, ['-p'])).code === 0
}

async function standIn(env: ToolEnv, name: string, rule: StandIn): Promise<string | null> {
  if (env.platform !== 'darwin' || rule === 'never') return null
  const path = join(USR_BIN, name)
  if (!env.isFile(path)) return null
  return rule === 'free' || (await cltReady(env)) ? path : null
}

async function plain(env: ToolEnv, name: string, rule: StandIn, accept: (path: string) => Promise<boolean> = async () => true): Promise<string | null> {
  for (const dir of folders(env)) {
    const path = join(dir, name)
    if (!env.isFile(path)) continue
    // A link into /usr/bin is the stand-in under another name, and takes its rule.
    if (env.platform === 'darwin' && env.realpath(path).startsWith(`${USR_BIN}/`)) {
      if (rule === 'never' || (rule === 'clt' && !(await cltReady(env)))) continue
    }
    if (await accept(path)) return path
  }
  return standIn(env, name, rule)
}

const intoUsrBin = (env: ToolEnv, path: string): boolean => env.platform === 'darwin' && env.realpath(path).startsWith(`${USR_BIN}/`)

// The folder that first has a numbered one (g++-16) gives its highest number. One that leads into /usr/bin is not GCC.
function numbered(env: ToolEnv, base: string): string | null {
  const pattern = new RegExp(`^${base.replace(/\+/g, '\\+')}-([0-9]{1,3})$`)
  for (const dir of folders(env)) {
    const best = env.list(dir)
      .flatMap((name) => {
        const m = pattern.exec(name)
        return m !== null && env.isFile(join(dir, name)) && !intoUsrBin(env, join(dir, name)) ? [{ name, n: Number(m[1]) }] : []
      })
      .sort((a, b) => b.n - a.n)[0]
    if (best !== undefined) return join(dir, best.name)
  }
  return null
}

const isGcc = (env: ToolEnv) => async (path: string): Promise<boolean> => {
  const r = await env.probe(path, ['--version'])
  return r.code === 0 && r.stdout.includes('Free Software Foundation')
}

async function java(env: ToolEnv): Promise<string[] | null> {
  if (env.platform === 'darwin' && env.isFile(JAVA_HOME)) {
    const r = await env.probe(JAVA_HOME, [])
    const home = r.code === 0 ? r.stdout.trim() : ''
    const pair = [join(home, 'bin', 'javac'), join(home, 'bin', 'java')]
    if (isAbsolute(home) && pair.every((p) => env.isFile(p))) return pair
  }
  // One folder with both, so the compiler and the runtime are one JDK; else each where it is found.
  for (const dir of folders(env)) {
    const pair = [join(dir, 'javac'), join(dir, 'java')]
    if (pair.every((p) => env.isFile(p) && !(env.platform === 'darwin' && env.realpath(p).startsWith(`${USR_BIN}/`)))) return pair
  }
  const javac = await plain(env, 'javac', 'never')
  const run = await plain(env, 'java', 'never')
  return javac !== null && run !== null ? [javac, run] : null
}

async function search(language: LanguageId, env: ToolEnv): Promise<string[] | null> {
  const one = (path: string | null): string[] | null => (path === null ? null : [path])
  // Off macOS /usr/bin is an ordinary folder of PATH: a g++ there is asked what it is like any other.
  switch (language) {
    case 'cpp': return one(numbered(env, 'g++') ?? (await plain(env, 'g++', 'never', isGcc(env))))
    case 'c': return one(numbered(env, 'gcc') ?? (await plain(env, 'gcc', 'clt')))
    case 'python': return one(await plain(env, 'python3', 'clt'))
    case 'java': return java(env)
    case 'javascript': return one(await plain(env, 'node', 'free'))
  }
}

/** git, found like the tools: the /usr/bin stand-in only once the developer tools are there. */
export function findGit(env: ToolEnv): Promise<string | null> {
  return plain(env, 'git', 'clt')
}

export async function findTools(language: LanguageId, env: ToolEnv): Promise<Found> {
  const tools = await search(language, env)
  return tools === null ? { ok: false, message: MISSING[language] } : { ok: true, tools }
}

/** Keeps what was found while it is there; what was not found, or is gone, is looked for again. */
export function cachedTools(
  find: (language: LanguageId) => Promise<Found>, isFile: (path: string) => boolean, realpath: (path: string) => string = (p) => p,
): (language: LanguageId) => Promise<Found> {
  const kept = new Map<LanguageId, string[]>()
  return async (language) => {
    const tools = kept.get(language)
    if (tools !== undefined && tools.every(isFile)) return { ok: true, tools: [...tools] }
    kept.delete(language)
    const found = await find(language)
    // A /usr/bin stand-in is only good while the developer tools are there, so it is asked about each time.
    // So is a link into it under another name.
    if (found.ok && !found.tools.some((p) => isStandIn(p, realpath))) kept.set(language, [...found.tools])
    return found
  }
}

/** A path that is, or leads to, a /usr/bin command: good only while the developer tools are there. */
export function isStandIn(path: string, realpath: (path: string) => string): boolean {
  return path.startsWith(`${USR_BIN}/`) || realpath(path).startsWith(`${USR_BIN}/`)
}

export function realpathOf(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

export function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function nodeToolEnv(spawn: Spawn): ToolEnv {
  return {
    platform: process.platform,
    path: process.env.PATH,
    isFile: isExecutableFile,
    realpath: realpathOf,
    list: (dir) => {
      try {
        return readdirSync(dir)
      } catch {
        return []
      }
    },
    probe: async (file, args) => {
      const r = await spawn(file, args, { cwd: tmpdir(), input: '', timeoutMs: PROBE_MS, stdoutBytes: 8_192, stderrBytes: 8_192 })
      return { code: r.timedOut ? null : r.code, stdout: r.stdout }
    },
  }
}

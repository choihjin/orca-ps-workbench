import { assert, test } from 'orca/testing'
import type { LanguageId } from './protocol'
import type { Spawn } from './runner'
import { cachedTools, findGit, findTools, type Found, KNOWN_DIRS, nodeToolEnv, PROBE_MS, type ToolEnv } from './toolchain'

type Answer = { code: number | null; stdout: string }
/** `files`: the paths that are programs. `probes`: what a program answers, by `file args`. */
function env(files: string[], o: { path?: string; probes?: Record<string, Answer>; platform?: string; links?: Record<string, string> } = {}) {
  const probed: string[] = []
  const e: ToolEnv = {
    platform: o.platform ?? 'darwin',
    path: o.path ?? '/x:/usr/bin:/y',
    isFile: (p) => files.includes(p),
    realpath: (p) => o.links?.[p] ?? p,
    list: (dir) => files.filter((f) => f.startsWith(`${dir}/`) && !f.slice(dir.length + 1).includes('/')).map((f) => f.slice(dir.length + 1)),
    probe: async (file, args) => {
      const key = [file, ...args].join(' ')
      probed.push(key)
      return o.probes?.[key] ?? { code: 1, stdout: '' }
    },
  }
  return { e, probed }
}
const tools = async (l: LanguageId, ...a: Parameters<typeof env>) => {
  const found = await findTools(l, env(...a).e)
  return found.ok ? found.tools : null
}
const CLT = { '/usr/bin/xcode-select -p': { code: 0, stdout: '/Library/Developer/CommandLineTools\n' } }

test('the known folders and the probe limit are those of the design', () => {
  assert.deepEqual([...KNOWN_DIRS], ['/opt/homebrew/bin', '/usr/local/bin'])
  assert.equal(PROBE_MS, 5_000)
})

test('looks in PATH without /usr/bin, then the known folders, then /usr/bin', async () => {
  assert.deepEqual(await tools('python', ['/y/python3', '/opt/homebrew/bin/python3', '/usr/bin/python3'], { probes: CLT }), ['/y/python3'])
  assert.deepEqual(await tools('python', ['/opt/homebrew/bin/python3', '/usr/bin/python3'], { probes: CLT }), ['/opt/homebrew/bin/python3'])
  assert.deepEqual(await tools('python', ['/usr/local/bin/python3', '/usr/bin/python3'], { probes: CLT }), ['/usr/local/bin/python3'])
  assert.deepEqual(await tools('python', ['/usr/bin/python3', '/usr/bin/xcode-select'], { probes: CLT }), ['/usr/bin/python3'])
  assert.deepEqual(await tools('javascript', ['/x/node', '/y/node']), ['/x/node'])
})

test('relative PATH entries are skipped', async () => {
  assert.equal(await tools('javascript', ['rel/node'], { path: 'rel:' }), null)
  assert.deepEqual(await tools('javascript', ['/opt/homebrew/bin/node'], { path: 'rel:' }), ['/opt/homebrew/bin/node'])
})

test('the highest numbered g++ is taken, and never /usr/bin/g++', async () => {
  assert.deepEqual(await tools('cpp', ['/opt/homebrew/bin/g++-13', '/opt/homebrew/bin/g++-16', '/opt/homebrew/bin/g++-9']), ['/opt/homebrew/bin/g++-16'])
  assert.deepEqual(await tools('cpp', ['/x/g++-12', '/opt/homebrew/bin/g++-16']), ['/x/g++-12'])
  assert.deepEqual(await tools('c', ['/opt/homebrew/bin/gcc-14', '/opt/homebrew/bin/gcc']), ['/opt/homebrew/bin/gcc-14'])
  const gnu = { '/usr/bin/g++ --version': { code: 0, stdout: 'g++ (GCC) 16.1.0\nCopyright (C) 2026 Free Software Foundation, Inc.' } }
  assert.equal(await tools('cpp', ['/usr/bin/g++', '/usr/bin/xcode-select'], { probes: { ...CLT, ...gnu } }), null)
})

test('a plain g++ counts only when it is GCC', async () => {
  const said = (stdout: string) => ({ probes: { '/y/g++ --version': { code: 0, stdout } } })
  assert.deepEqual(await tools('cpp', ['/y/g++'], said('g++ (Homebrew GCC 16.1.0) 16.1.0\nCopyright (C) 2026 Free Software Foundation, Inc.')), ['/y/g++'])
  assert.equal(await tools('cpp', ['/y/g++'], said('Apple clang version 21.0.0 (clang-2100.0.123.102)')), null)
})

test('a /usr/bin stand-in is used only when xcode-select says the tools are there', async () => {
  const { e, probed } = env(['/usr/bin/python3', '/usr/bin/gcc', '/usr/bin/xcode-select'], { probes: { '/usr/bin/xcode-select -p': { code: 1, stdout: '' } } })
  assert.equal((await findTools('python', e)).ok, false)
  assert.equal((await findTools('c', e)).ok, false)
  assert.deepEqual(probed.filter((p) => !p.startsWith('/usr/bin/xcode-select')), [])
  assert.deepEqual(await tools('c', ['/usr/bin/gcc', '/usr/bin/xcode-select'], { probes: CLT }), ['/usr/bin/gcc'])
})

test('java comes from java_home first, and needs javac beside it', async () => {
  const home = { '/usr/libexec/java_home': { code: 0, stdout: '/J\n' } }
  assert.deepEqual(await tools('java', ['/usr/libexec/java_home', '/J/bin/javac', '/J/bin/java', '/x/javac', '/x/java'], { probes: home }), ['/J/bin/javac', '/J/bin/java'])
  assert.deepEqual(await tools('java', ['/usr/libexec/java_home', '/x/javac', '/x/java']), ['/x/javac', '/x/java'])
  assert.equal(await tools('java', ['/x/javac']), null)
  assert.equal(await tools('java', ['/usr/bin/javac', '/usr/bin/java', '/usr/bin/xcode-select'], { probes: CLT }), null)
})

test('a probe that does not answer counts as not found', async () => {
  const silent = { code: null, stdout: '' }
  assert.equal(await tools('python', ['/usr/bin/python3', '/usr/bin/xcode-select'], { probes: { '/usr/bin/xcode-select -p': silent } }), null)
  assert.equal(await tools('cpp', ['/y/g++'], { probes: { '/y/g++ --version': silent } }), null)
  assert.equal(await tools('java', ['/usr/libexec/java_home', '/J/bin/javac', '/J/bin/java'], { probes: { '/usr/libexec/java_home': silent } }), null)
})

test('off macOS, /usr/bin is an ordinary folder', async () => {
  assert.deepEqual(await tools('python', ['/usr/bin/python3'], { platform: 'linux', path: '/usr/bin' }), ['/usr/bin/python3'])
  assert.deepEqual(await tools('java', ['/usr/bin/javac', '/usr/bin/java'], { platform: 'linux', path: '/usr/bin' }), ['/usr/bin/javac', '/usr/bin/java'])
  const gnu = { '/usr/bin/g++ --version': { code: 0, stdout: 'Copyright (C) 2024 Free Software Foundation, Inc.' } }
  assert.deepEqual(await tools('cpp', ['/usr/bin/g++'], { platform: 'linux', path: '/usr/bin', probes: gnu }), ['/usr/bin/g++'])
})

test('says where it looked and how to install', async () => {
  const message = async (l: LanguageId) => {
    const found = await findTools(l, env([]).e)
    assert.equal(found.ok, false)
    return found.ok ? '' : found.message
  }
  const cpp = await message('cpp')
  for (const part of ['g++', 'PATH, /opt/homebrew/bin, /usr/local/bin', 'brew install gcc']) assert.ok(cpp.includes(part), cpp)
  assert.ok((await message('c')).includes('xcode-select --install'))
  assert.ok((await message('python')).includes('brew install python'))
  assert.ok((await message('java')).includes('JDK 11 이상을 설치하세요'))
  assert.ok((await message('javascript')).includes('brew install node'))
})

test('what was found is kept while it is there', async () => {
  let asked = 0
  const there = new Set(['/n'])
  const get = cachedTools(async (): Promise<Found> => { asked += 1; return { ok: true, tools: ['/n'] } }, (p) => there.has(p))
  assert.deepEqual([await get('javascript'), await get('javascript')], [{ ok: true, tools: ['/n'] }, { ok: true, tools: ['/n'] }])
  assert.equal(asked, 1)
})

test('a tool that is gone is looked for again', async () => {
  let asked = 0
  const there = new Set(['/g++-16'])
  const get = cachedTools(async (): Promise<Found> => { asked += 1; return { ok: true, tools: asked === 1 ? ['/g++-16'] : ['/g++-17'] } }, (p) => there.has(p))
  await get('cpp')
  there.delete('/g++-16')
  there.add('/g++-17')
  assert.deepEqual(await get('cpp'), { ok: true, tools: ['/g++-17'] })
  assert.equal(asked, 2)
})

test('what was not found is looked for again next time', async () => {
  let asked = 0
  const get = cachedTools(async (): Promise<Found> => { asked += 1; return asked === 1 ? { ok: false, message: 'm' } : { ok: true, tools: ['/p'] } }, () => true)
  assert.equal((await get('python')).ok, false)
  assert.deepEqual(await get('python'), { ok: true, tools: ['/p'] })
  assert.equal(asked, 2)
})

test('git is found like the other tools', async () => {
  assert.equal(await findGit(env(['/x/git', '/usr/bin/git', '/usr/bin/xcode-select'], { probes: CLT }).e), '/x/git')
  const off = env(['/usr/bin/git', '/usr/bin/xcode-select'], { probes: { '/usr/bin/xcode-select -p': { code: 1, stdout: '' } } })
  assert.equal(await findGit(off.e), null)
  assert.deepEqual(off.probed.filter((p) => p.startsWith('/usr/bin/git')), [])
  assert.equal(await findGit(env(['/usr/bin/git', '/usr/bin/xcode-select'], { probes: CLT }).e), '/usr/bin/git')
  assert.equal(await findGit(env(['/opt/homebrew/bin/git']).e), '/opt/homebrew/bin/git')
})

// --- deferred minors
test('a stand-in that is kept is checked again each time', async () => {
  let asked = 0
  const get = cachedTools(async (): Promise<Found> => { asked += 1; return { ok: true, tools: ['/usr/bin/python3'] } }, () => true)
  await get('python')
  await get('python')
  assert.equal(asked, 2)
})

test('other spellings of /usr/bin, and links into it, are stand-ins', async () => {
  assert.equal(await tools('python', ['/usr/bin/python3', '/usr/bin/xcode-select'], { path: '/usr//bin:/usr/bin/', probes: { '/usr/bin/xcode-select -p': { code: 1, stdout: '' } } }), null)
  const linked = { links: { '/x/gcc': '/usr/bin/gcc' }, path: '/x' }
  assert.equal(await tools('c', ['/x/gcc', '/usr/bin/gcc', '/usr/bin/xcode-select'], { ...linked, probes: { '/usr/bin/xcode-select -p': { code: 1, stdout: '' } } }), null)
  assert.deepEqual(await tools('c', ['/x/gcc', '/usr/bin/gcc', '/usr/bin/xcode-select'], { ...linked, probes: CLT }), ['/x/gcc'])
})

test('javac and java come from one folder when one has both', async () => {
  assert.deepEqual(await tools('java', ['/x/java', '/y/javac', '/y/java'], { path: '/x:/y' }), ['/y/javac', '/y/java'])
  assert.deepEqual(await tools('java', ['/x/javac', '/y/java'], { path: '/x:/y' }), ['/x/javac', '/y/java'])
})

test('the C and Python messages name /usr/bin too', async () => {
  for (const l of ['c', 'python'] as const) {
    const found = await findTools(l, env([]).e)
    assert.ok(!found.ok && found.message.includes('/usr/bin'), l)
  }
})

test('the probe of nodeToolEnv has the limit and tells a timeout', async () => {
  const seen: number[] = []
  const spawn: Spawn = async (_f, _a, o) => { seen.push(o.timeoutMs); return { code: null, signal: 'SIGKILL', timedOut: true, outputLimit: false, aborted: false, stdout: 'x', stderr: '' } }
  const r = await nodeToolEnv(spawn).probe('/bin/x', ['--version'])
  assert.deepEqual([seen, r.code], [[PROBE_MS], null])
})

test('a link into /usr/bin is not kept', async () => {
  let asked = 0
  const get = cachedTools(async (): Promise<Found> => { asked += 1; return { ok: true, tools: ['/x/python3'] } }, () => true, (p) => (p === '/x/python3' ? '/usr/bin/python3' : p))
  await get('python')
  await get('python')
  assert.equal(asked, 2)
})

test('a numbered compiler that leads into /usr/bin is not taken', async () => {
  assert.equal(await tools('cpp', ['/x/g++-14', '/usr/bin/xcode-select'], { path: '/x', links: { '/x/g++-14': '/usr/bin/g++' }, probes: CLT }), null)
  assert.equal(await tools('c', ['/x/gcc-14', '/usr/bin/xcode-select'], { path: '/x', links: { '/x/gcc-14': '/usr/bin/gcc' }, probes: { '/usr/bin/xcode-select -p': { code: 1, stdout: '' } } }), null)
})

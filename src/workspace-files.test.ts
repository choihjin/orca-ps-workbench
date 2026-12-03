import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { type Layout, SAMPLES_IGNORE_TEXT } from './layout'
import { createWorkspaceFiles, PathRejected } from './workspace-files'

const HUB: Layout = { kind: 'hub', base: '', auto: true }
const SIMPLE: Layout = { kind: 'simple', base: 'boj', auto: false }

const files = createWorkspaceFiles()
const rejected = (e: unknown): boolean => e instanceof PathRejected

async function inRoot(run: (root: string, outside: string) => Promise<void>): Promise<void> {
  const base = await mkdtemp(join(tmpdir(), 'ps-files-'))
  try {
    const root = join(base, 'ws')
    const outside = join(base, 'outside')
    await mkdir(join(root, '백준'), { recursive: true })
    await mkdir(outside)
    await run(root, outside)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
}

test('createExclusive writes once and keeps existing content', () => inRoot(async (root) => {
  assert.equal(await files.createExclusive(root, HUB, '복습/1.cpp', 'first'), 'created')
  assert.equal(await files.createExclusive(root, HUB, '복습/1.cpp', 'second'), 'exists')
  assert.equal(await readFile(join(root, '복습/1.cpp'), 'utf8'), 'first')
}))

test('two concurrent createExclusive calls make one file', () => inRoot(async (root) => {
  const rel = '백준/Gold/1. A/A.cc'
  const results = await Promise.all([files.createExclusive(root, HUB, rel, 'one'), files.createExclusive(root, HUB, rel, 'two')])
  assert.deepEqual([...results].sort(), ['created', 'exists'])
  assert.equal(await readFile(join(root, rel), 'utf8'), results[0] === 'created' ? 'one' : 'two')
}))

test('rejects paths outside the allowed folders', () => inRoot(async (root, outside) => {
  for (const rel of ['../outside/x.cpp', '백준/../x.cpp', '백준/../../outside/x.cpp', '밖/x.cpp', '커리큘럼.md', '복습', '', '/etc/x.cpp', '복습//x.cpp', '복습/a\\b.cpp', '복습/a\u0000.cpp']) {
    await assert.rejects(files.createExclusive(root, HUB, rel, 'x'), rejected)
  }
  assert.deepEqual(await readdir(outside), [])
  assert.deepEqual(await readdir(root), ['백준'])
}))

test('rejects a symlinked folder', () => inRoot(async (root, outside) => {
  await symlink(outside, join(root, '복습'))
  await writeFile(join(outside, 'a.cpp'), 'x')
  await assert.rejects(files.createExclusive(root, HUB, '복습/1.cpp', 'x'), rejected)
  await assert.rejects(files.resolveSource(root, HUB, '복습/a.cpp'), rejected)
  await assert.rejects(files.saveSamples(root, HUB, '1', [{ name: '1.in', content: 'x' }]), rejected)
  assert.deepEqual(await readdir(outside), ['a.cpp'])
}))

test('rejects a symlinked file', () => inRoot(async (root, outside) => {
  await mkdir(join(root, '복습'))
  await writeFile(join(outside, 'secret.cpp'), 'secret')
  await symlink(join(outside, 'secret.cpp'), join(root, '복습/1.cpp'))
  await assert.rejects(files.resolveSource(root, HUB, '복습/1.cpp'), rejected)
  await assert.rejects(files.createExclusive(root, HUB, '복습/1.cpp', 'x'), rejected)
  assert.equal(await readFile(join(outside, 'secret.cpp'), 'utf8'), 'secret')
}))

test('a workspace without the problem folder is told', () => inRoot(async (root, outside) => {
  assert.equal(await files.isHubDir(root, ''), true)
  assert.equal(await files.isHubDir(outside, ''), false)
}))

test('scanProblem finds folders and code files for the exact number', () => inRoot(async (root) => {
  await mkdir(join(root, '백준/Gold/1000. A'), { recursive: true })
  await mkdir(join(root, '백준/Gold/10000. B'), { recursive: true })
  await mkdir(join(root, '백준/Silver/2000. C'), { recursive: true })
  for (const f of ['Gold/1000. A/A.cc', 'Gold/1000. A/README.md', 'Gold/10000. B/B.cc', 'Silver/2000. C/README.md']) await writeFile(join(root, '백준', f), 'x')
  assert.deepEqual(await files.scanProblem(root, HUB, '1000'), { folders: ['백준/Gold/1000. A'], codeFiles: ['백준/Gold/1000. A/A.cc'], reviewFiles: [] })
  assert.deepEqual(await files.scanProblem(root, HUB, '2000'), { folders: ['백준/Silver/2000. C'], codeFiles: [], reviewFiles: [] })
  assert.deepEqual(await files.scanProblem(root, HUB, '3'), { folders: [], codeFiles: [], reviewFiles: [] })
  await files.createExclusive(root, HUB, '복습/3.cpp', 'x')
  assert.deepEqual((await files.scanProblem(root, HUB, '3')).reviewFiles, ['복습/3.cpp'])
}))

test('savedAt is null for a missing file', () => inRoot(async (root) => {
  assert.equal(await files.savedAt(root, HUB, '복습/1.cpp'), null)
  await files.createExclusive(root, HUB, '복습/1.cpp', 'x')
  const at = await files.savedAt(root, HUB, '복습/1.cpp')
  assert.ok(at !== null && Math.abs(Date.now() - at) < 60_000)
}))

test('samples round trip and refuse overwrite', () => inRoot(async (root) => {
  assert.deepEqual([...(await files.listSamples(root, HUB, '1'))], [])
  await files.saveSamples(root, HUB, '1', [{ name: '1.in', content: 'a\n' }, { name: '1.out', content: 'b' }])
  assert.deepEqual([...(await files.listSamples(root, HUB, '1'))].sort(), [['1.in', 'a\n'], ['1.out', 'b']])
  await assert.rejects(files.saveSamples(root, HUB, '1', [{ name: '2.in', content: 'n' }, { name: '1.in', content: 'other' }]))
  assert.deepEqual([...(await files.listSamples(root, HUB, '1'))].sort(), [['1.in', 'a\n'], ['1.out', 'b']])
}))

test('sample names are fixed', () => inRoot(async (root) => {
  for (const name of ['x.in', '1.txt', '../1.in', 'u.in', '1.in/x']) await assert.rejects(files.saveSamples(root, HUB, '1', [{ name, content: 'x' }]), rejected)
  await assert.rejects(files.saveSamples(root, HUB, '../1', [{ name: '1.in', content: 'x' }]), rejected)
}))

test('any code file can be run, other files cannot', () => inRoot(async (root) => {
  await mkdir(join(root, '복습'))
  for (const f of ['1.cpp', '1.py', '1.java', '1.js', '1.sh', '1.md', '1.PY']) await writeFile(join(root, '복습', f), 'x')
  for (const f of ['1.cpp', '1.py', '1.java', '1.js']) assert.ok((await files.resolveSource(root, HUB, `복습/${f}`)).endsWith(`/ws/복습/${f}`), f)
  for (const rel of ['복습/1.sh', '복습/1.md', '복습/1.PY', '복습/2.cpp']) await assert.rejects(files.resolveSource(root, HUB, rel), rejected)
  await assert.rejects(files.resolveSource(root, HUB, '복습/1.md'), (e: unknown) => rejected(e) && (e as Error).message === '실행할 수 없는 파일입니다: 복습/1.md')
}))

test('review files of every language are found', () => inRoot(async (root) => {
  for (const f of ['7.cc', '7.py', '7.java', '70.cpp']) await files.createExclusive(root, HUB, `복습/${f}`, 'x')
  await mkdir(join(root, '복습/7.js'))
  assert.deepEqual((await files.scanProblem(root, HUB, '7')).reviewFiles, ['복습/7.cc', '복습/7.py', '복습/7.java'])
}))

test('code files of every language are found in a problem folder', () => inRoot(async (root) => {
  await mkdir(join(root, '백준/Gold/5. E'), { recursive: true })
  for (const f of ['E.java', 'E.js', 'E.c', 'README.md', 'E.txt']) await writeFile(join(root, '백준/Gold/5. E', f), 'x')
  assert.deepEqual((await files.scanProblem(root, HUB, '5')).codeFiles.sort(), ['백준/Gold/5. E/E.c', '백준/Gold/5. E/E.java', '백준/Gold/5. E/E.js'])
}))


test('isHubDir is a real folder only', () => inRoot(async (root, outside) => {
  assert.equal(await files.isHubDir(root, ''), true)
  await mkdir(join(root, 'algo/백준'), { recursive: true })
  assert.equal(await files.isHubDir(root, 'algo'), true)
  await mkdir(join(root, 'f'))
  await writeFile(join(root, 'f/백준'), 'x')
  assert.equal(await files.isHubDir(root, 'f'), false)
  await mkdir(join(root, 'l'))
  await symlink(outside, join(root, 'l/백준'))
  assert.equal(await files.isHubDir(root, 'l'), false)
  assert.equal(await files.isHubDir(root, 'none'), false)
}))

test('the simple layout keeps files in its folder', () => inRoot(async (root) => {
  assert.equal(await files.createExclusive(root, SIMPLE, 'boj/1000.cpp', 'x'), 'created')
  assert.deepEqual(await files.scanProblem(root, SIMPLE, '1000'), { folders: [], codeFiles: [], reviewFiles: ['boj/1000.cpp'] })
  await files.saveSamples(root, SIMPLE, '1000', [{ name: '1.in', content: 'a' }, { name: '1.out', content: 'b' }])
  assert.equal(await readFile(join(root, 'boj/samples/1000/1.in'), 'utf8'), 'a')
  assert.deepEqual([...(await files.listSamples(root, SIMPLE, '1000'))].sort(), [['1.in', 'a'], ['1.out', 'b']])
  assert.ok((await files.resolveSource(root, SIMPLE, 'boj/1000.cpp')).endsWith('/ws/boj/1000.cpp'))
}))

test('writes outside the layout are refused', () => inRoot(async (root) => {
  for (const rel of ['boj/x/1000.cpp', 'boj/1000.sh', '백준/Gold/1. A/A.cc', '1000.cpp']) await assert.rejects(files.createExclusive(root, SIMPLE, rel, 'x'), rejected)
  await assert.rejects(files.createExclusive(root, HUB, 'boj/1000.cpp', 'x'), rejected)
  assert.deepEqual(await readdir(root), ['백준'])
}))

test('a folder that is a file is refused', () => inRoot(async (root) => {
  await writeFile(join(root, 'README.md'), 'keep')
  const asFolder: Layout = { kind: 'simple', base: 'README.md', auto: false }
  await assert.rejects(files.createExclusive(root, asFolder, 'README.md/1000.cpp', 'x'), (e: unknown) => rejected(e) && (e as Error).message.includes('폴더가 아닙니다'))
  assert.equal(await readFile(join(root, 'README.md'), 'utf8'), 'keep')
}))

test('a link in the folder is refused', () => inRoot(async (root, outside) => {
  await symlink(outside, join(root, 'boj'))
  await assert.rejects(files.createExclusive(root, SIMPLE, 'boj/1000.cpp', 'x'), rejected)
  await assert.rejects(files.saveSamples(root, SIMPLE, '1000', [{ name: '1.in', content: 'x' }]), rejected)
  await assert.rejects(files.listSamples(root, SIMPLE, '1000'), rejected)
  assert.deepEqual(await readdir(outside), [])
}))

test('isHubDir answers false under a file', () => inRoot(async (root) => {
  await writeFile(join(root, 'README.md'), 'x')
  assert.equal(await files.isHubDir(root, 'README.md'), false)
}))

test('checkBase tells a file or a link on the way', () => inRoot(async (root, outside) => {
  await writeFile(join(root, 'README.md'), 'x')
  await symlink(outside, join(root, 'l'))
  await mkdir(join(root, 'a'))
  assert.deepEqual(await Promise.all(['', 'a', 'a/b', 'none/x', 'README.md', 'README.md/x', 'l', 'l/x'].map((b) => files.checkBase(root, b))), [null, null, null, null, 'not-folder', 'not-folder', 'link', 'link'])
}))

test('Programmers files: its problem folder, its review folder and seven-digit samples', () => inRoot(async (root) => {
  const PG: Layout = { site: 'programmers', kind: 'hub', base: '', auto: true }
  await mkdir(join(root, '프로그래머스/lv1/42748. K번째수'), { recursive: true })
  await writeFile(join(root, '프로그래머스/lv1/42748. K번째수/K번째수.cpp'), 'x')
  await mkdir(join(root, '복습/프로그래머스'), { recursive: true })
  await writeFile(join(root, '복습/프로그래머스/42748.py'), 'x')
  await mkdir(join(root, '백준/Gold/42748. B'), { recursive: true })
  await writeFile(join(root, '백준/Gold/42748. B/B.cc'), 'x') // a BOJ file is not Programmers'
  assert.deepEqual(await files.scanProblem(root, PG, '42748'), {
    folders: ['프로그래머스/lv1/42748. K번째수'], codeFiles: ['프로그래머스/lv1/42748. K번째수/K번째수.cpp'], reviewFiles: ['복습/프로그래머스/42748.py'],
  })
  await files.saveSamples(root, PG, '1234567', [{ name: 'u1.in', content: '[1]' }, { name: 'u1.out', content: '1' }])
  assert.deepEqual([...(await files.listSamples(root, PG, '1234567'))], [['u1.in', '[1]'], ['u1.out', '1']])
  assert.ok(await readFile(join(root, '복습/예제/프로그래머스/1234567/u1.in'), 'utf8'))
  await assert.rejects(files.listSamples(root, PG, '12345678'), rejected)
  await assert.rejects(files.listSamples(root, HUB, '1234567'), rejected) // seven digits are not a BOJ number
}))

test('saving samples also keeps them out of git, without touching a .gitignore that is there', () => inRoot(async (root) => {
  await files.saveSamples(root, HUB, '1', [{ name: '1.in', content: 'a' }])
  assert.equal(await readFile(join(root, '복습/예제/1/.gitignore'), 'utf8'), SAMPLES_IGNORE_TEXT)
  assert.deepEqual([...(await files.listSamples(root, HUB, '1'))], [['1.in', 'a']])
  const mine = '# mine\n'
  await mkdir(join(root, 'boj/samples/1'), { recursive: true })
  await writeFile(join(root, 'boj/samples/1/.gitignore'), mine)
  await files.saveSamples(root, SIMPLE, '1', [{ name: '1.in', content: 'c' }])
  assert.equal(await readFile(join(root, 'boj/samples/1/.gitignore'), 'utf8'), mine)
}))

test('samples saved before get their .gitignore on demand, and no folder is made for none', () => inRoot(async (root) => {
  await mkdir(join(root, '복습/예제/7'), { recursive: true })
  await writeFile(join(root, '복습/예제/7/1.in'), 'x')
  await files.keepSamplesOutOfGit(root, HUB, '7')
  assert.equal(await readFile(join(root, '복습/예제/7/.gitignore'), 'utf8'), SAMPLES_IGNORE_TEXT)
  await files.keepSamplesOutOfGit(root, HUB, '8')
  assert.equal((await readdir(join(root, '복습/예제'))).includes('8'), false)
}))

test('git sees neither the samples nor the .gitignore', () => inRoot(async (root) => {
  const git = (...args: string[]) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  if (git('--version').status !== 0) return // no git on this machine
  assert.equal(git('init', '-q').status, 0)
  await files.saveSamples(root, HUB, '1000', [{ name: '1.in', content: 'a' }, { name: '1.out', content: 'b' }])
  await files.saveSamples(root, { site: 'programmers', kind: 'hub', base: '', auto: true }, '42748', [{ name: '1.in', content: '[1]' }])
  await files.createExclusive(root, HUB, '복습/1000.cpp', 'code')
  // A .gitignore of the person's above the samples, that ignores nothing, lets nothing in.
  await writeFile(join(root, '복습/예제/.gitignore'), '# mine\n')
  await files.saveSamples(root, HUB, '1001', [{ name: '1.in', content: 'c' }])
  const seen = git('-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all').stdout.split('\n').filter(Boolean)
  assert.deepEqual(seen, ['?? 복습/1000.cpp', '?? 복습/예제/.gitignore'], seen.join('\n'))
}))

import { assert, test } from 'orca/testing'
import { languageById } from './languages'
import { isWritable, type Layout, LAYOUT_SETTINGS, newFilePath, normalizeBase, needsTitle, resolveLayout, reviewCandidates, reviewPath, samplesDir, SAMPLES_IGNORE_TEXT, samplesIgnoreFor, SIMPLE_BASE, SIMPLE_SAMPLES } from './layout'

const cpp = languageById('cpp')
const python = languageById('python')
const HUB: Layout = { kind: 'hub', base: '', auto: true }
const HUB_ALGO: Layout = { kind: 'hub', base: 'algo', auto: false }
const SIMPLE: Layout = { kind: 'simple', base: 'boj', auto: false }
const SIMPLE_TOP: Layout = { kind: 'simple', base: '', auto: false }

test('the settings and names of the design', () => {
  assert.deepEqual([...LAYOUT_SETTINGS], ['auto', 'hub', 'simple'])
  assert.deepEqual([SIMPLE_BASE, SIMPLE_SAMPLES], ['boj', 'samples'])
})

test('normalizeBase keeps folders inside the workspace', () => {
  const base = (raw: string) => { const r = normalizeBase(raw); return r.ok ? r.base : null }
  assert.deepEqual(['', 'boj', 'algo/boj', ' boj/ ', 'a/b/c/d'].map(base), ['', 'boj', 'algo/boj', 'boj', 'a/b/c/d'])
  for (const bad of ['/', '/x', '..', 'a/../b', 'a//b', '.', '.git', 'x/.GIT', 'a/b/c/d/e', 'a\u0007', 'x'.repeat(256), 'a\\b']) assert.equal(base(bad), null, JSON.stringify(bad))
})

test('the setting picks the layout, and auto looks for 백준', async () => {
  const asked: string[] = []
  const hubIn = (...there: string[]) => async (b: string) => { asked.push(b); return there.includes(b) }
  const layout = async (setting: unknown, folder: unknown, isHubDir = hubIn()) => {
    const r = await resolveLayout(setting, folder, isHubDir)
    return r.ok ? r.layout : r.issue
  }
  assert.deepEqual(await layout('hub', ''), { kind: 'hub', base: '', auto: false })
  assert.deepEqual(await layout('simple', ''), { kind: 'simple', base: 'boj', auto: false })
  assert.deepEqual(await layout('simple', 'ps'), { kind: 'simple', base: 'ps', auto: false })
  assert.deepEqual(await layout('auto', '', hubIn('')), { kind: 'hub', base: '', auto: true })
  assert.deepEqual(await layout('auto', ''), { kind: 'simple', base: 'boj', auto: true })
  assert.deepEqual(await layout('auto', 'algo', hubIn('algo')), { kind: 'hub', base: 'algo', auto: true })
  assert.deepEqual(await layout(undefined, undefined, hubIn('')), { kind: 'hub', base: '', auto: true }) // unset reads as the defaults
  assert.deepEqual(asked, ['', '', 'algo', ''])
})

test('a setting that cannot be used is an issue', async () => {
  const issue = async (setting: unknown, folder: unknown) => {
    const r = await resolveLayout(setting, folder, async () => true)
    return r.ok ? null : r.issue
  }
  assert.equal(await issue('simple', '../x'), '설정의 폴더 값을 쓸 수 없습니다: ../x. Orca 설정 > PS Workbench에서 고치세요.')
  assert.equal(await issue('kotlin', ''), '설정의 저장 방식 값을 쓸 수 없습니다: kotlin. Orca 설정 > PS Workbench에서 고치세요.')
  assert.ok((await issue(42, '')) !== null)
  assert.ok((await issue('hub', 7)) !== null)
})

test('auto takes a real 백준 folder only', async () => {
  // What counts as a real folder is the files module's to say (no file, no link); a no is the simple layout.
  const r = await resolveLayout('auto', '', async () => false)
  assert.ok(r.ok && r.layout.kind === 'simple')
})

test('paths of each layout', () => {
  assert.equal(newFilePath(HUB, '1000', 'A+B', 'Gold', cpp), '백준/Gold/1000. A＋B/A＋B.cc')
  assert.equal(reviewPath(HUB, '1000', cpp), '복습/1000.cpp')
  assert.equal(samplesDir(HUB, '1000'), '복습/예제/1000')
  assert.equal(newFilePath(HUB_ALGO, '1000', 'A+B', 'Gold', cpp), 'algo/백준/Gold/1000. A＋B/A＋B.cc')
  assert.equal(reviewPath(HUB_ALGO, '1000', cpp), 'algo/복습/1000.cpp')
  assert.equal(samplesDir(HUB_ALGO, '1000'), 'algo/복습/예제/1000')
  assert.deepEqual(reviewCandidates(HUB_ALGO, '7'), ['algo/복습/7.cc', 'algo/복습/7.cpp', 'algo/복습/7.c', 'algo/복습/7.py', 'algo/복습/7.java', 'algo/복습/7.js'])
  assert.equal(newFilePath(SIMPLE, '1000', '', null, cpp), 'boj/1000.cpp')
  assert.equal(newFilePath(SIMPLE, '1000', '', null, python), 'boj/1000.py')
  assert.equal(samplesDir(SIMPLE, '1000'), 'boj/samples/1000')
  assert.deepEqual(reviewCandidates(SIMPLE, '7'), ['boj/7.cc', 'boj/7.cpp', 'boj/7.c', 'boj/7.py', 'boj/7.java', 'boj/7.js'])
  assert.equal(newFilePath(SIMPLE_TOP, '1000', '', null, cpp), '1000.cpp')
  assert.equal(samplesDir(SIMPLE_TOP, '1000'), 'samples/1000')
  assert.throws(() => newFilePath(HUB, '1000', 'A+B', null, cpp))
})

test('only hub paths outside the review folder need the title', () => {
  assert.deepEqual([needsTitle(HUB, '백준/Gold/1. A/A.cc'), needsTitle(HUB, '복습/1.cpp'), needsTitle(HUB_ALGO, 'algo/복습/1.cpp'), needsTitle(SIMPLE, 'boj/1.cpp')], [true, false, false, false])
})

test('only the shapes of the layout can be written', () => {
  for (const ok of ['백준/Gold/1. A/A.cc', '복습/1.cpp', '복습/예제/1/1.in']) assert.equal(isWritable(HUB, ok), true, ok)
  for (const no of ['x/1.cpp', '백준', 'boj/1000.cpp']) assert.equal(isWritable(HUB, no), false, no)
  assert.deepEqual([isWritable(HUB_ALGO, 'algo/백준/Gold/1. A/A.cc'), isWritable(HUB_ALGO, 'algo/x'), isWritable(HUB_ALGO, '백준/Gold/1. A/A.cc')], [true, false, false])
  for (const ok of ['boj/1000.cpp', 'boj/7.py', 'boj/samples/1000/1.in', 'boj/samples/1000/u2.out']) assert.equal(isWritable(SIMPLE, ok), true, ok)
  for (const no of ['boj/x/1000.cpp', 'boj/1000.sh', 'boj/abc.cpp', '백준/Gold/x', 'boj/samples/x/1.in', 'boj/samples/1000/x.txt', '1000.cpp', 'boj/1000.CPP', 'boj/1234567.cpp']) assert.equal(isWritable(SIMPLE, no), false, no)
  assert.deepEqual([isWritable(SIMPLE_TOP, '1000.cpp'), isWritable(SIMPLE_TOP, 'samples/1000/1.in'), isWritable(SIMPLE_TOP, 'README.md')], [true, true, false])
})

test('a value shown in an issue cannot scramble the line', async () => {
  const r = await resolveLayout('simple', 'a\u202eb\u0007', async () => true)
  assert.ok(!r.ok && r.issue.startsWith('설정의 폴더 값을 쓸 수 없습니다: a?b?.'), r.ok ? '' : r.issue)
})

// --- Programmers
const PG_HUB: Layout = { site: 'programmers', kind: 'hub', base: '', auto: true }
const PG_SIMPLE: Layout = { site: 'programmers', kind: 'simple', base: 'programmers', auto: true }

test('auto looks at the marker folder of each site', async () => {
  const combos: [boolean, boolean][] = [[false, false], [true, false], [false, true], [true, true]]
  for (const [boj, pg] of combos) {
    const marker = async (_base: string, m: string) => (m === '백준' ? boj : pg)
    const kinds = await Promise.all((['boj', 'programmers'] as const).map(async (site) => {
      const r = await resolveLayout('auto', '', marker, site)
      return r.ok ? r.layout.kind : 'issue'
    }))
    assert.deepEqual(kinds, [boj ? 'hub' : 'simple', pg ? 'hub' : 'simple'], `${boj} ${pg}`)
  }
})

test('the simple Programmers folder sits beside BOJ\'s', async () => {
  const at = async (folder: string) => { const r = await resolveLayout('simple', folder, async () => false, 'programmers'); return r.ok ? r.layout.base : null }
  assert.deepEqual([await at(''), await at('ps')], ['programmers', 'ps/programmers'])
})

test('Programmers paths', () => {
  assert.equal(newFilePath(PG_HUB, '42748', 'K번째수', 'lv1', cpp), '프로그래머스/lv1/42748. K번째수/K번째수.cpp')
  assert.equal(newFilePath(PG_HUB, '42748', 'K번째수', 'lv0', python), '프로그래머스/lv0/42748. K번째수/K번째수.py')
  assert.equal(reviewPath(PG_HUB, '42748', cpp), '복습/프로그래머스/42748.cpp')
  assert.equal(samplesDir(PG_HUB, '42748'), '복습/예제/프로그래머스/42748')
  assert.equal(newFilePath(PG_SIMPLE, '42748', '', null, cpp), 'programmers/42748.cpp')
  assert.equal(samplesDir(PG_SIMPLE, '42748'), 'programmers/samples/42748')
  assert.deepEqual(reviewCandidates(PG_HUB, '7').slice(0, 2), ['복습/프로그래머스/7.cc', '복습/프로그래머스/7.cpp'])
  assert.deepEqual([needsTitle(PG_HUB, '프로그래머스/lv1/1. A/A.cpp'), needsTitle(PG_HUB, '복습/프로그래머스/1.cpp')], [true, false])
})

test('each site writes only its own shapes', () => {
  for (const ok of ['백준/Gold/1000. A/A.cc', '복습/1000.cpp', '복습/예제/1000/1.in']) assert.equal(isWritable(HUB, ok), true, ok)
  for (const no of ['복습/프로그래머스/1.cpp', '복습/x.txt', '복습/예제/프로그래머스/1/1.in', '백준/x', '백준/Gold/1. A', '프로그래머스/lv1/1. A/A.cpp', '복습/1234567.cpp']) assert.equal(isWritable(HUB, no), false, no)
  for (const ok of ['프로그래머스/lv1/42748. K/K.cpp', '복습/프로그래머스/1234567.cpp', '복습/예제/프로그래머스/42748/u1.in']) assert.equal(isWritable(PG_HUB, ok), true, ok)
  for (const no of ['백준/Gold/1. A/A.cc', '복습/1.cpp', '복습/예제/1/1.in', '복습/프로그래머스/12345678.cpp', '프로그래머스/lv1/x']) assert.equal(isWritable(PG_HUB, no), false, no)
  assert.deepEqual([isWritable(PG_SIMPLE, 'programmers/1234567.cpp'), isWritable(PG_SIMPLE, 'programmers/samples/1/1.in'), isWritable(SIMPLE, 'boj/1234567.cpp')], [true, true, false])
})

test('a hub problem folder is <group>/<id>. <title>/<code file>', () => {
  for (const ok of ['백준/Gold/1000. A/A.cc', '백준/Unrated/7. B/B.py']) assert.equal(isWritable(HUB, ok), true, ok)
  for (const no of ['백준/foo/bar/baz', '백준/Gold/1000. A/README.md', '백준/Gold/x. A/A.cc', '백준/Gold/1234567. A/A.cc']) assert.equal(isWritable(HUB, no), false, no)
  assert.equal(isWritable(PG_HUB, '프로그래머스/lv1/1234567. K/K.cpp'), true)
  for (const no of ['프로그래머스/notes/archive/README.md', '프로그래머스/lv1/12345678. K/K.cpp']) assert.equal(isWritable(PG_HUB, no), false, no)
})

test('a .gitignore goes in each problem\'s samples folder, and nowhere else', () => {
  assert.deepEqual([samplesIgnoreFor(HUB, '1000'), samplesIgnoreFor(PG_HUB, '42748'), samplesIgnoreFor(SIMPLE, '1000'), samplesIgnoreFor(PG_SIMPLE, '42748'), samplesIgnoreFor(HUB_ALGO, '1')],
    ['복습/예제/1000/.gitignore', '복습/예제/프로그래머스/42748/.gitignore', 'boj/samples/1000/.gitignore', 'programmers/samples/42748/.gitignore', 'algo/복습/예제/1/.gitignore'])
  for (const [layout, path] of [[HUB, '복습/예제/1000/.gitignore'], [PG_HUB, '복습/예제/프로그래머스/42748/.gitignore'], [SIMPLE, 'boj/samples/1000/.gitignore'], [PG_SIMPLE, 'programmers/samples/42748/.gitignore']] as const) {
    assert.equal(isWritable(layout, path), true, path)
  }
  for (const no of ['복습/예제/.gitignore', '복습/.gitignore', '복습/예제/x/.gitignore', '복습/예제/프로그래머스/1/.gitignore', '.gitignore', '백준/.gitignore']) assert.equal(isWritable(HUB, no), false, no)
  assert.equal(isWritable(SIMPLE, 'boj/samples/.gitignore'), false)
  assert.ok(SAMPLES_IGNORE_TEXT.split('\n').includes('*'))
})

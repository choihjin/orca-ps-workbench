import { assert, test } from 'orca/testing'
import { languageById } from './languages'
import { type Layout, newFilePath } from './layout'
import { decideSolve, type SolveInput } from './solve'

const cpp = languageById('cpp')
const HUB: Layout = { kind: 'hub', base: '', auto: true }
const SIMPLE: Layout = { kind: 'simple', base: 'boj', auto: false }
const base: SolveInput = { id: '1000', title: 'A+B', committed: false, reviewFiles: [], folders: [], codeFiles: [], tier: null, file: null, language: cpp, layout: HUB }
const FOLDER = '백준/Gold/1000. A＋B'

test('a committed problem is solved again in the review folder', () => {
  assert.deepEqual(decideSolve({ ...base, committed: true }), { kind: 'create', path: '복습/1000.cpp' })
  assert.deepEqual(decideSolve({ ...base, committed: true, reviewFiles: ['복습/1000.cpp'] }), { kind: 'open', path: '복습/1000.cpp' })
})

test('a committed problem never opens its old solution', () => {
  const plan = decideSolve({ ...base, committed: true, folders: [FOLDER], codeFiles: [`${FOLDER}/A＋B.cc`] })
  assert.deepEqual(plan, { kind: 'create', path: '복습/1000.cpp' })
})

test('an existing review file wins over a new folder', () => {
  assert.deepEqual(decideSolve({ ...base, reviewFiles: ['복습/1000.cpp'], folders: [FOLDER], codeFiles: [`${FOLDER}/A＋B.cc`] }), { kind: 'open', path: '복습/1000.cpp' })
})

test('an unfinished new problem is opened again', () => {
  assert.deepEqual(decideSolve({ ...base, folders: [FOLDER], codeFiles: [`${FOLDER}/A＋B.cc`] }), { kind: 'open', path: `${FOLDER}/A＋B.cc` })
})

test('a folder without code gets its file', () => {
  assert.deepEqual(decideSolve({ ...base, folders: [FOLDER] }), { kind: 'create', path: `${FOLDER}/A＋B.cc` })
})

test('several files or folders are offered, and a choice is used', () => {
  const several = { ...base, folders: [FOLDER], codeFiles: ['x/a.cc', 'x/b.py'] }
  assert.deepEqual(decideSolve(several), { kind: 'choose', choices: ['x/a.cc', 'x/b.py'], makes: false })
  assert.deepEqual(decideSolve({ ...several, file: 'x/b.py' }), { kind: 'open', path: 'x/b.py', choices: ['x/a.cc', 'x/b.py'] })
  assert.equal(decideSolve({ ...several, file: 'y/c.cc' }).kind, 'choose')
  assert.deepEqual(decideSolve({ ...base, folders: ['p', 'q'] }), { kind: 'choose', choices: ['p/A＋B.cc', 'q/A＋B.cc'], makes: true })
  assert.deepEqual(decideSolve({ ...base, folders: ['p', 'q'], file: 'q/A＋B.cc' }), { kind: 'create', path: 'q/A＋B.cc', choices: ['p/A＋B.cc', 'q/A＋B.cc'] })
})

test('a new problem needs a tier', () => {
  assert.deepEqual(decideSolve(base), { kind: 'needs-tier' })
  assert.deepEqual(decideSolve({ ...base, tier: 'Gold' }), { kind: 'create', path: newFilePath(HUB, '1000', 'A+B', 'Gold', cpp) })
})

test('an unknown tier makes a review file', () => {
  assert.deepEqual(decideSolve({ ...base, tier: 'unknown' }), { kind: 'create', path: '복습/1000.cpp' })
})

test('a new file is in the language picked', () => {
  assert.deepEqual(decideSolve({ ...base, tier: 'Gold', language: languageById('python') }), { kind: 'create', path: '백준/Gold/1000.\u2005A＋B/A＋B.py' })
  assert.deepEqual(decideSolve({ ...base, committed: true, language: languageById('java') }), { kind: 'create', path: '복습/1000.java' })
  assert.deepEqual(decideSolve({ ...base, folders: [FOLDER], language: languageById('c') }), { kind: 'create', path: `${FOLDER}/A＋B.c` })
  assert.deepEqual(decideSolve({ ...base, tier: 'unknown', language: languageById('javascript') }), { kind: 'create', path: '복습/1000.js' })
})

test('C++ review files keep .cpp', () => {
  assert.deepEqual(decideSolve({ ...base, committed: true }), { kind: 'create', path: '복습/1000.cpp' })
})

test('a file that is there is opened whatever the language', () => {
  const python = languageById('python')
  assert.deepEqual(decideSolve({ ...base, folders: [FOLDER], codeFiles: [`${FOLDER}/A＋B.cc`], language: python }), { kind: 'open', path: `${FOLDER}/A＋B.cc` })
  assert.deepEqual(decideSolve({ ...base, committed: true, reviewFiles: ['복습/1000.py'] }), { kind: 'open', path: '복습/1000.py' })
})

test('several review files are picked from', () => {
  const two = { ...base, committed: true, reviewFiles: ['복습/1000.cpp', '복습/1000.py'] }
  assert.deepEqual(decideSolve(two), { kind: 'choose', choices: ['복습/1000.cpp', '복습/1000.py'], makes: false })
  assert.deepEqual(decideSolve({ ...two, file: '복습/1000.py' }), { kind: 'open', path: '복습/1000.py', choices: ['복습/1000.cpp', '복습/1000.py'] })
})

test('the simple layout opens what is there, or makes <folder>/<id>.<ext>', () => {
  const simple = { ...base, layout: SIMPLE }
  assert.deepEqual(decideSolve({ ...simple, language: languageById('python') }), { kind: 'create', path: 'boj/1000.py' })
  assert.deepEqual(decideSolve({ ...simple, reviewFiles: ['boj/1000.cpp'] }), { kind: 'open', path: 'boj/1000.cpp' })
  assert.deepEqual(decideSolve({ ...simple, reviewFiles: ['boj/1000.cpp', 'boj/1000.py'] }), { kind: 'choose', choices: ['boj/1000.cpp', 'boj/1000.py'], makes: false })
  assert.deepEqual(decideSolve({ ...simple, committed: true }), { kind: 'create', path: 'boj/1000.cpp' })
})

test('the simple layout never asks for a tier', () => {
  assert.deepEqual(decideSolve({ ...base, layout: SIMPLE, tier: null, title: '' }), { kind: 'create', path: 'boj/1000.cpp' })
})

test('hub paths take the folder', () => {
  const algo: Layout = { kind: 'hub', base: 'algo', auto: false }
  assert.deepEqual(decideSolve({ ...base, layout: algo, committed: true }), { kind: 'create', path: 'algo/복습/1000.cpp' })
  assert.deepEqual(decideSolve({ ...base, layout: algo, tier: 'Gold' }), { kind: 'create', path: 'algo/백준/Gold/1000.\u2005A＋B/A＋B.cc' })
})

test('Programmers: the level folder, its extension, and a folder without code', () => {
  const PG: Layout = { site: 'programmers', kind: 'hub', base: '', auto: true }
  const pg: SolveInput = { ...base, id: '42748', title: 'K번째수', layout: PG }
  assert.deepEqual(decideSolve({ ...pg, tier: 'lv1' }), { kind: 'create', path: '프로그래머스/lv1/42748.\u2005K번째수/K번째수.cpp' })
  assert.deepEqual(decideSolve(pg), { kind: 'needs-tier' })
  assert.deepEqual(decideSolve({ ...pg, tier: 'unknown' }), { kind: 'create', path: '복습/프로그래머스/42748.cpp' })
  assert.deepEqual(decideSolve({ ...pg, committed: true }), { kind: 'create', path: '복습/프로그래머스/42748.cpp' })
  const folder = '프로그래머스/lv1/42748. K번째수'
  assert.deepEqual(decideSolve({ ...pg, folders: [folder] }), { kind: 'create', path: `${folder}/K번째수.cpp` })
  assert.deepEqual(decideSolve({ ...base, folders: [FOLDER] }), { kind: 'create', path: `${FOLDER}/A＋B.cc` }) // BOJ keeps .cc
})

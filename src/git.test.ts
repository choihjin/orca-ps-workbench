import { assert, test } from 'orca/testing'
import type { ExecFile } from './exec'
import { committedCodeExists } from './git'

const LISTING = '백준/Gold/1000. A/A.cc\0백준/Gold/10000. B/B.py\0백준/Silver/2000. C/README.md\0백준/Silver/3000. D/sub/D.cc\0'
const GIT = '/opt/homebrew/bin/git'
type Call = { file: string; args: readonly string[]; timeoutMs: number }
/** Answers each step in turn: [code, stdout]; the last answer repeats. */
function fake(...answers: [number, string][]) {
  const calls: Call[] = []
  const exec: ExecFile = async (file, args, o) => {
    calls.push({ file, args, timeoutMs: o.timeoutMs })
    const [code, stdout] = answers[Math.min(calls.length - 1, answers.length - 1)]!
    return { code, stdout, stderr: '' }
  }
  return { exec, calls }
}
const listing = (stdout: string) => fake([0, 'true\n'], [0, 'abc\n'], [0, stdout])

test('matches the exact number and only code files', async () => {
  const ask = (id: string) => committedCodeExists(listing(LISTING).exec, GIT, '/root', id)
  assert.equal(await ask('1000'), true)
  assert.equal(await ask('10000'), true)
  for (const id of ['100', '20000', '2000', '3000', '0']) assert.equal(await ask(id), false, id)
})

test('a solution in any language counts, other files do not', async () => {
  const names = ['4000. J/J.java', '5000. S/S.js', '6000. C/C.c', '7000. P/P.cpp', '8000. T/T.txt', '9000. K/K.kt', '9100. U/U.PY'].map((p) => `백준/Gold/${p}`).join('\0')
  const ask = (id: string) => committedCodeExists(listing(names).exec, GIT, '/root', id)
  for (const id of ['4000', '5000', '6000', '7000']) assert.equal(await ask(id), true, id)
  for (const id of ['8000', '9000', '9100']) assert.equal(await ask(id), false, id)
})

test('asks inside the folder, in three steps', async () => {
  const { exec, calls } = listing('')
  await committedCodeExists(exec, GIT, '/root/algo', '1')
  assert.deepEqual(calls.map((c) => [c.file, [...c.args], c.timeoutMs]), [
    [GIT, ['-C', '/root/algo', 'rev-parse', '--is-inside-work-tree'], 5000],
    [GIT, ['-C', '/root/algo', 'rev-parse', '--verify', '-q', 'HEAD'], 5000],
    [GIT, ['-C', '/root/algo', 'ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', '백준'], 5000],
  ])
})

test('no git, no repository or no commit is no history', async () => {
  const none = fake([0, ''])
  assert.equal(await committedCodeExists(none.exec, null, '/root', '1'), false)
  assert.equal(none.calls.length, 0)
  assert.equal(await committedCodeExists(fake([128, '']).exec, GIT, '/root', '1'), false)
  assert.equal(await committedCodeExists(fake([0, 'true\n'], [1, '']).exec, GIT, '/root', '1'), false)
})

test('a git that cannot start is no history', async () => {
  const failed = (code: string) => async () => { throw Object.assign(new Error(`git ${code}`), { code }) }
  assert.equal(await committedCodeExists(failed('ENOENT'), GIT, '/root', '1'), false)
  assert.equal(await committedCodeExists(failed('EACCES'), GIT, '/root', '1'), false)
})

test('a git that hangs is refused, not waited for', async () => {
  assert.equal(await committedCodeExists(fake([124, '']).exec, GIT, '/root', '1'), null)
  assert.equal(await committedCodeExists(fake([0, 'true\n'], [124, '']).exec, GIT, '/root', '1'), null)
  assert.equal(await committedCodeExists(fake([0, 'true\n'], [0, 'abc\n'], [124, '']).exec, GIT, '/root', '1'), null)
})

test('ls-tree that fails is refused', async () => {
  assert.equal(await committedCodeExists(fake([0, 'true\n'], [0, 'abc\n'], [128, '']).exec, GIT, '/root', '1'), null)
})

test('a git that fails some other way is refused', async () => {
  const failed = (error: Error) => async () => { throw error }
  assert.equal(await committedCodeExists(failed(Object.assign(new Error('maxBuffer'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' })), GIT, '/root', '1'), null)
  assert.equal(await committedCodeExists(failed(Object.assign(new Error('killed'), { code: null, signal: 'SIGTERM' })), GIT, '/root', '1'), null)
})

test('Programmers solutions are looked for under 프로그래머스, in any level folder', async () => {
  const names = ['프로그래머스/lv1/42748. K번째수/K번째수.cpp', '프로그래머스/0/1234567. A/A.c', '프로그래머스/lv2/500. R/README.md', '백준/Gold/777. B/B.cc'].join('\0')
  const ask = (id: string) => committedCodeExists(listing(names).exec, GIT, '/root', id, 'programmers')
  for (const id of ['42748', '1234567']) assert.equal(await ask(id), true, id)
  for (const id of ['500', '777', '4274']) assert.equal(await ask(id), false, id)
  assert.equal(await committedCodeExists(listing(names).exec, GIT, '/root', '42748'), false) // BOJ looks under 백준 only
  const { exec, calls } = listing('')
  await committedCodeExists(exec, GIT, '/root', '1', 'programmers')
  assert.deepEqual(calls[2]!.args.slice(-2), ['--', '프로그래머스'])
})

test('git is told not to fetch what a partial clone lacks', async () => {
  const seen: unknown[] = []
  const exec: ExecFile = async (_file, _args, o) => { seen.push(o.env); return { code: 0, stdout: 'true\n', stderr: '' } }
  await committedCodeExists(exec, GIT, '/root', '1')
  assert.ok(seen.length === 3 && seen.every((e) => (e as Record<string, string> | undefined)?.GIT_NO_LAZY_FETCH === '1'), JSON.stringify(seen))
})

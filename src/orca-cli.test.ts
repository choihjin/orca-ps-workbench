import { assert, test } from 'orca/testing'
import { CliError, createOrcaCli, resolveOrcaCliPath } from './orca-cli'

function cliFor(stdout: string, code = 0) {
  const calls: (readonly string[])[] = []
  const cli = createOrcaCli('/bin/orca', async (file, args) => {
    assert.equal(file, '/bin/orca')
    calls.push(args)
    return { code, stdout, stderr: '' }
  })
  return { cli, calls }
}
const isCode = (code: string) => (e: unknown): boolean => e instanceof CliError && e.code === code

test('listTabs maps fields and drops rows it cannot read', async () => {
  const { cli, calls } = cliFor(JSON.stringify({ ok: true, result: { tabs: [{ browserPageId: 'p', url: 'u', loaded: true, active: false, title: 'x' }, { url: 'x' }, null] } }))
  assert.deepEqual(await cli.listTabs('/root'), [{ pageId: 'p', url: 'u', title: 'x', loaded: true, active: false }])
  assert.deepEqual(calls, [['tab', 'list', '--worktree', 'path:/root', '--json']])
})

test('evaluate returns the string and pins the page and address', async () => {
  const { cli, calls } = cliFor(JSON.stringify({ ok: true, result: { result: '[]', checkedUrl: 'u' } }))
  assert.equal(await cli.evaluate('p', 'https://acmicpc.net/problem/1', 'EXPR'), '[]')
  assert.deepEqual(calls, [['eval', '--page', 'p', '--expect-url', 'https://acmicpc.net/problem/1', '--expression', 'EXPR', '--json']])
})

test('a refusal keeps its code, though the command exits 1', async () => {
  const { cli } = cliFor(JSON.stringify({ ok: false, error: { code: 'browser_expected_url_mismatch', message: 'm' } }), 1)
  await assert.rejects(cli.evaluate('p', 'u', 'e'), isCode('browser_expected_url_mismatch'))
})

test('replies it cannot read are cli_bad_reply', async () => {
  for (const reply of ['', 'not json', '[]', JSON.stringify({ ok: true, result: {} })]) {
    await assert.rejects(cliFor(reply).cli.listTabs('/r'), isCode('cli_bad_reply'))
  }
  await assert.rejects(cliFor(JSON.stringify({ ok: true, result: { result: 3 } })).cli.evaluate('p', 'u', 'e'), isCode('cli_bad_reply'))
})

test('a command that cannot start is cli_exec_failed', async () => {
  const cli = createOrcaCli('/bin/orca', async () => { throw new Error('spawn ENOENT') })
  await assert.rejects(cli.listTabs('/r'), isCode('cli_exec_failed'))
})

test('a command that runs too long is cli_timeout', async () => {
  const cli = createOrcaCli('/bin/orca', async () => ({ code: 124, stdout: '', stderr: '' }))
  await assert.rejects(cli.listTabs('/r'), isCode('cli_timeout'))
})

test('finds the CLI', () => {
  const bundled = '/Applications/Orca.app/Contents/Resources/bin/orca'
  assert.equal(resolveOrcaCliPath({ ORCA_CLI_COMMAND: '/x/orca' }, (p) => p === '/x/orca'), '/x/orca')
  assert.equal(resolveOrcaCliPath({ ORCA_CLI_COMMAND: '/gone' }, (p) => p === bundled), bundled)
  assert.equal(resolveOrcaCliPath({}, () => false), 'orca')
})

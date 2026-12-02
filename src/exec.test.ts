import { assert, test } from 'orca/testing'
import { nodeExecFile } from './exec'

const exec = nodeExecFile()

test('runs a file without a shell', async () => {
  const r = await exec(process.execPath, ['-e', 'console.log(process.argv[1])', '$HOME; echo x'], { timeoutMs: 5000 })
  assert.deepEqual([r.code, r.stdout], [0, '$HOME; echo x\n'])
})

test('keeps the exit code and output of a failure', async () => {
  const r = await exec(process.execPath, ['-e', 'console.log("out"); console.error("err"); process.exit(3)'], { timeoutMs: 5000 })
  assert.deepEqual([r.code, r.stdout, r.stderr], [3, 'out\n', 'err\n'])
})

test('a timeout is 124', async () => {
  assert.equal((await exec(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeoutMs: 300 })).code, 124)
})

test('a file that is not there rejects', async () => {
  await assert.rejects(exec('/no/such/file', [], { timeoutMs: 1000 }))
})

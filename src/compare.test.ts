import { assert, test } from 'orca/testing'
import { compareOutput } from './compare'

test('ignores trailing spaces, final newlines and CRLF', () => {
  assert.deepEqual(compareOutput('1 2 \n3\n', '1 2\n3'), { equal: true })
  assert.deepEqual(compareOutput('a\r\nb\r\n', 'a\nb\n\n'), { equal: true })
  assert.deepEqual(compareOutput('', ''), { equal: true })
  assert.deepEqual(compareOutput('\n', ''), { equal: true })
})

test('reports the first different line', () => {
  assert.deepEqual(compareOutput('1\n2\n', '1\n3\n'), { equal: false, line: 2, expected: '2', actual: '3' })
  assert.deepEqual(compareOutput('1\n2\n', '1\n'), { equal: false, line: 2, expected: '2', actual: '' })
  assert.deepEqual(compareOutput('1\n', '1\n2\n'), { equal: false, line: 2, expected: '', actual: '2' })
})

test('keeps blank lines in the middle and leading spaces', () => {
  assert.equal(compareOutput('a\n\nb', 'a\nb').equal, false)
  assert.equal(compareOutput(' a', 'a').equal, false)
})

test('cuts long lines', () => {
  const r = compareOutput('x'.repeat(300), 'y')
  assert.ok(!r.equal && r.expected.length === 201 && r.expected.endsWith('…'))
})

test('a long run of spaces does not stall the worker', () => {
  const started = performance.now()
  assert.equal(compareOutput('1', `${' '.repeat(300_000)}x`).equal, false)
  assert.equal(compareOutput('1', `1${' '.repeat(300_000)}`).equal, true)
  assert.ok(performance.now() - started < 300, `${performance.now() - started} ms`)
})

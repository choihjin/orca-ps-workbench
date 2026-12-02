import { assert, test } from 'orca/testing'
import { ENABLED_SITES } from './release'

test('the public build follows BOJ and Programmers', () => {
  assert.deepEqual([...ENABLED_SITES], ['boj', 'programmers'])
})

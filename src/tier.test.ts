import { assert, test } from 'orca/testing'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { levelName, markOf, TIER_MARKS, tierOf } from './tier'

test('a level is in its tier', () => {
  const at = (...levels: number[]) => [...new Set(levels.map(tierOf))]
  assert.deepEqual(at(1, 5), ['Bronze'])
  assert.deepEqual(at(6, 10), ['Silver'])
  assert.deepEqual(at(11, 15), ['Gold'])
  assert.deepEqual(at(16, 20), ['Platinum'])
  assert.deepEqual(at(21, 25), ['Diamond'])
  assert.deepEqual(at(26, 30), ['Ruby'])
})

test('anything else has no tier', () => {
  for (const level of [0, 31, -1, 1.5, NaN, null]) assert.deepEqual([tierOf(level), levelName(level)], [null, null], String(level))
})

test('a level has a name', () => {
  assert.deepEqual([1, 5, 8, 10, 11, 30].map(levelName), ['Bronze V', 'Bronze I', 'Silver III', 'Silver I', 'Gold V', 'Ruby I'])
})

test('a level has a mark of its tier and step', () => {
  assert.deepEqual([1, 5, 8, 11, 30].map(markOf), ['assets/tier/bronze-5.png', 'assets/tier/bronze-1.png', 'assets/tier/silver-3.png', 'assets/tier/gold-5.png', 'assets/tier/ruby-1.png'])
  for (const level of [0, 31, null]) assert.equal(markOf(level), null)
})

test('every mark is in the plugin', () => {
  assert.equal(TIER_MARKS.length, 30)
  for (const mark of TIER_MARKS) assert.ok(existsSync(join(process.cwd(), mark)), mark)
})

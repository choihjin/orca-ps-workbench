import { assert, test } from 'orca/testing'
import { FETCH_EXPRESSION, parseFetched, parseLevel, planFetched, planPasted, sampleOrder, TIER_EXPRESSION } from './samples'

const parseSamples = (raw: string) => parseFetched(`{"samples":${raw},"tier":null}`)

const pair = (n: number, input = 'a', output: string | null = 'b') => ({ n, input, output })
const P = (n: number, input: string, output: string) => ({ n, input, output })

test('reads pairs', () => {
  assert.deepEqual(parseSamples(JSON.stringify([pair(1, '1\n', '2\n'), pair(2)])), { ok: true, pairs: [P(1, '1\n', '2\n'), P(2, 'a', 'b')], level: null })
})

test('refuses anything that is not a short list of pairs', () => {
  const bad: unknown[] = [
    [], {}, null, 'x', [null], [pair(1, 'a', null)], [{ n: 'x', input: 'a', output: 'b' }], [{ n: 1, input: 1, output: 'b' }],
    [pair(1, 'x'.repeat(65_537))], [pair(1), pair(1)], [pair(0)], [pair(-1)], [pair(1.5)], [pair(10_000)], [pair(1, 'a', '가'.repeat(21_846))], Array.from({ length: 21 }, (_, i) => pair(i + 1)),
  ]
  for (const value of bad) assert.equal(parseSamples(JSON.stringify(value)).ok, false, JSON.stringify(value)?.slice(0, 60))
  assert.equal(parseSamples('not json').ok, false)
})

test('accepts the largest allowed sample', () => {
  assert.equal(parseSamples(JSON.stringify([pair(1, 'x'.repeat(65_536))])).ok, true)
  assert.equal(parseSamples(JSON.stringify(Array.from({ length: 20 }, (_, i) => pair(i + 1)))).ok, true)
})

test('plans new files and keeps equal ones', () => {
  const pairs = [P(1, 'a', 'b'), P(2, 'c', 'd')]
  assert.deepEqual(planFetched(new Map(), pairs.slice(0, 1)), { ok: true, writes: [{ name: '1.in', content: 'a' }, { name: '1.out', content: 'b' }], same: [] })
  assert.deepEqual(planFetched(new Map([['1.in', 'a'], ['1.out', 'b']]), pairs), { ok: true, writes: [{ name: '2.in', content: 'c' }, { name: '2.out', content: 'd' }], same: ['1.in', '1.out'] })
})

test('one different file stops the whole fetch', () => {
  assert.deepEqual(planFetched(new Map([['2.out', 'x']]), [P(1, 'a', 'b'), P(2, 'c', 'd')]), { ok: false, reason: 'conflict' })
})

test('pasted samples take the next own number', () => {
  assert.deepEqual(planPasted(new Map([['u1.in', ''], ['1.in', '']]), { input: 'a', output: 'b' }).writes, [{ name: 'u2.in', content: 'a' }, { name: 'u2.out', content: 'b' }])
  assert.deepEqual(planPasted(new Map([['u3.out', '']]), { input: 'a', output: 'b' }).writes.map((w) => w.name), ['u4.in', 'u4.out'])
})

test('runs fetched samples first, in number order', () => {
  assert.deepEqual(sampleOrder(['u1', '2', '10', '1', 'u2']), ['1', '2', '10', 'u1', 'u2'])
})

test('samples come in the order of their numbers, with their own output', () => {
  const doc = {
    querySelectorAll: (s: string) => (s === 'pre[id^="sample-input-"]' ? [{ id: 'sample-input-2', textContent: 'x' }, { id: 'sample-input-1', textContent: '1 2\n' }] : []),
    querySelector: (s: string) => (s === 'pre[id="sample-output-1"]' ? { textContent: '3\n' } : null),
  }
  assert.deepEqual(JSON.parse(evaluate(FETCH_EXPRESSION, doc)).samples, [{ n: 1, input: '1 2\n', output: '3\n' }, { n: 2, input: 'x', output: null }])
})

test('files carry the number the page gives', () => {
  const r = planFetched(new Map(), [P(1, 'a', 'b'), P(3, 'c', 'd')])
  assert.deepEqual(r.ok && r.writes.map((w) => w.name), ['1.in', '1.out', '3.in', '3.out'])
})

test('a pasted sample without an output has no expected output', () => {
  assert.deepEqual(planPasted(new Map([['u1.in', '']]), { input: 'a', output: null }).writes, [{ name: 'u2.in', content: 'a' }])
})

// --- the tier
const span = (c: string) => ({ getAttribute: (n: string) => (n === 'class' ? c : null) })
function page(classes: string[], asked: string[] = []) {
  return {
    querySelectorAll: (s: string) => {
      asked.push(s)
      if (s === 'span[class*="solvedac-tier-name-"]') return classes.map(span)
      return s === 'pre[id^="sample-input-"]' ? [{ id: 'sample-input-1', textContent: 'i' }] : []
    },
    querySelector: (s: string) => {
      asked.push(s)
      return s === 'pre[id="sample-output-1"]' ? { textContent: 'o' } : null
    },
  }
}
const evaluate = (expression: string, doc: unknown) => new Function('document', `return ${expression}`)(doc) as string

test('the tier is read only when the page says one', () => {
  const level = (...classes: string[]) => parseLevel(evaluate(TIER_EXPRESSION, page(classes)))
  assert.equal(level('solvedac-tier-name-8'), 8)
  assert.equal(level('x solvedac-tier-name-8 y', 'solvedac-tier-name-8'), 8)
  assert.equal(level('solvedac-tier-name-8', 'solvedac-tier-name-9'), null)
  assert.equal(level(), null)
  assert.equal(level('solvedac-tier-name-80'), null)
  assert.equal(level('solvedac-tier-name-x'), null)
  assert.equal(level('solvedac-tier-name-0'), null)
})

test('a level that is not one is none', () => {
  for (const raw of ['null', '0', '31', '1.5', '"8"', '{}', 'x', '']) assert.equal(parseLevel(raw), null, raw)
  assert.equal(parseLevel('30'), 30)
})

test('a fetch reads the sample boxes and the tier, and nothing else', () => {
  const asked: string[] = []
  const r = parseFetched(evaluate(FETCH_EXPRESSION, page(['solvedac-tier-name-8'], asked)))
  assert.deepEqual(r, { ok: true, pairs: [{ n: 1, input: 'i', output: 'o' }], level: 8 })
  assert.deepEqual([...new Set(asked)].sort(), ['pre[id="sample-output-1"]', 'pre[id^="sample-input-"]', 'span[class*="solvedac-tier-name-"]'])
  for (const e of [FETCH_EXPRESSION, TIER_EXPRESSION]) assert.equal(/innerHTML|outerHTML|body|cookie|fetch/i.test(e), false)
})

test('a fetch without a tier still has its samples', () => {
  const r = parseFetched(evaluate(FETCH_EXPRESSION, page([])))
  assert.ok(r.ok && r.level === null && r.pairs.length === 1)
})

test('a fetch keeps the rules of the samples', () => {
  for (const raw of ['', 'x', '[]', '{}', JSON.stringify({ samples: [], tier: 8 }), JSON.stringify({ samples: [pair(1), pair(1)], tier: 8 }), JSON.stringify({ samples: [pair(1, 'a', null)], tier: 8 })]) {
    assert.equal(parseFetched(raw).ok, false, raw)
  }
})

test('an id of the page never becomes a selector', () => {
  const asked: string[] = []
  const doc = {
    querySelectorAll: (s: string) => {
      asked.push(s)
      return s === 'pre[id^="sample-input-"]' ? ['1"],body,[x="', '', '01', '-1', '1 ', '99999', '2'].map((n) => ({ id: `sample-input-${n}`, textContent: n })) : []
    },
    querySelector: (s: string) => { asked.push(s); return { textContent: 'o' } },
  }
  const r = parseFetched(evaluate(FETCH_EXPRESSION, doc))
  assert.deepEqual(r, { ok: true, pairs: [{ n: 2, input: '2', output: 'o' }], level: null })
  assert.deepEqual(asked.filter((s) => s.includes('output')), ['pre[id="sample-output-2"]'])
})

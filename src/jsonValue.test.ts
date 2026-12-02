import { assert, test } from 'orca/testing'
import { compareJson, type JsonValue, type NumberMode, parseArguments, parseJson, splitTableRow, stringifyJson } from './jsonValue'

const value = (text: string): JsonValue => {
  const r = parseJson(text)
  if (!r.ok) throw new Error(`${text}: ${r.reason} @${r.at}`)
  return r.value
}
const num = (text: string): JsonValue => ({ kind: 'number', text })
const same = (expected: string, actual: string, mode: NumberMode): boolean => compareJson(value(expected), value(actual), mode).equal

test('big integers survive', () => {
  assert.equal(stringifyJson(value('9007199254740993')), '9007199254740993')
  assert.equal(stringifyJson(value('[9007199254740993, -9007199254740992]')), '[9007199254740993, -9007199254740992]')
  assert.equal(same('9007199254740993', '9007199254740992', 'exact'), false)
  assert.equal(same('123456789012345678901234567890', '123456789012345678901234567890', 'by-expected'), true)
})

test('the parts of JSON the problems use, and only those', () => {
  assert.deepEqual(value(' [ true , false , null , "a" , [ ] ] '), {
    kind: 'array', items: [{ kind: 'bool', value: true }, { kind: 'bool', value: false }, { kind: 'null' }, { kind: 'string', value: 'a' }, { kind: 'array', items: [] }],
  })
  assert.equal(stringifyJson(value('[[1,2],[3]]')), '[[1, 2], [3]]')
  assert.deepEqual(value('-1.5e+3'), num('-1.5e+3'))
  for (const bad of ['', '01', '1.', '.5', '+1', '-', '1e', 'NaN', 'Infinity', '[1,]', '[1 2]', '{"a":1}', '"a', "'a'", 'tru', '[1]]', '"\t"', '"\\x"', '"\\u12"']) {
    assert.equal(parseJson(bad).ok, false, JSON.stringify(bad))
  }
})

test('strings round-trip with their escapes', () => {
  const s = value('"\\" \\\\ \\/ \\n \\t \\r \\b \\f \\u0041 \\uac00 한글 \\ud83d\\ude00"')
  assert.deepEqual(s, { kind: 'string', value: '" \\ / \n \t \r \b \f A 가 한글 😀' })
  assert.equal(stringifyJson(s), '"\\" \\\\ / \\n \\t \\r \\b \\f A 가 한글 😀"')
  assert.equal(stringifyJson({ kind: 'string', value: '\u0001\ud800' }), '"\\u0001\\ud800"') // control and lone surrogate stay escaped
  assert.deepEqual(value(stringifyJson({ kind: 'string', value: ' \n ' })), { kind: 'string', value: ' \n ' })
})

test('a value that cannot be read says where and why', () => {
  const r = parseJson('[1, 2, x]')
  assert.ok(!r.ok && r.at === 7 && r.reason.length > 0, JSON.stringify(r))
  const deep = parseJson(`${'['.repeat(200)}${']'.repeat(200)}`)
  assert.ok(!deep.ok, 'too deep')
  const obj = parseJson('{}')
  assert.ok(!obj.ok && obj.reason.includes('객체'), JSON.stringify(obj))
})

test('arguments are split where the top level has commas', () => {
  const r = parseArguments('[1, 5, 2], [[2, 5, 3]]')
  assert.ok(r.ok && r.args.length === 2)
  assert.equal(r.ok && r.args.map(stringifyJson).join(' | '), '[1, 5, 2] | [[2, 5, 3]]')
  const s = parseArguments('"a, b", 3, "[x"')
  assert.ok(s.ok && s.args.length === 3 && s.args[0]?.kind === 'string' && s.args[0].value === 'a, b')
  for (const bad of ['', '   ', '1,', ',1', '1 2', '[1']) assert.equal(parseArguments(bad).ok, false, JSON.stringify(bad))
  const where = parseArguments('1, x')
  assert.ok(!where.ok && where.reason.includes('4'), JSON.stringify(where)) // the 4th character of what was pasted
})

test('a table row splits on tabs: the last cell is the result', () => {
  assert.deepEqual(splitTableRow('[1, 2]\t[[1]]\t[3]'), { args: '[1, 2], [[1]]', result: '[3]' })
  assert.deepEqual(splitTableRow(' "ab"\t2 \n'), { args: '"ab"', result: '2' })
  assert.equal(splitTableRow('[1, 2], [[1]]'), null)
  assert.equal(splitTableRow('[1]\t'), null)
  assert.equal(splitTableRow('\t[1]'), null)
})

test('integers compare exactly, with their text made plain', () => {
  assert.equal(compareJson(num('-0'), num('0'), 'exact').equal, true)
  assert.equal(compareJson(num('007'), num('7'), 'exact').equal, true)
  assert.equal(same('1', '2', 'exact'), false)
  assert.equal(same('1', '1.0', 'exact'), false)
  assert.equal(same('1', '1.0', 'float'), true)
})

test('floats are equal inside max(1e-6, 1e-6 * max(|a|, |b|))', () => {
  assert.equal(same('0.5', '0.5000009', 'float'), true)
  assert.equal(same('0.5', '0.5000011', 'float'), false)
  assert.equal(same('1000000', '1000000.9', 'float'), true)
  assert.equal(same('1000000', '1000001.1', 'float'), false)
  assert.equal(same('-2.5', '-2.5', 'float'), true)
  assert.equal(compareJson(num('1e999'), num('1e999'), 'float').equal, false) // infinity is never equal
  assert.equal(compareJson(num('NaN'), num('NaN'), 'float').equal, false)
})

test('by-expected reads each expected number for its mode', () => {
  assert.equal(same('[1.0, 2]', '[1, 2]', 'by-expected'), true)
  assert.equal(same('[1, 2]', '[1.0, 2]', 'by-expected'), false)
  assert.equal(same('2e0', '2', 'by-expected'), true)
  assert.equal(same('0.1', '0.1000001', 'by-expected'), true)
})

test('arrays, nesting, strings and kinds compare exactly', () => {
  assert.equal(same('[1, 2]', '[2, 1]', 'exact'), false)
  assert.equal(same('[[1], [2, 3]]', '[[1], [2, 3]]', 'exact'), true)
  assert.equal(same('[[1], [2, 3]]', '[[1, 2], [3]]', 'exact'), false)
  assert.equal(same('[1]', '[1, 1]', 'exact'), false)
  assert.equal(same('"a"', '"a "', 'exact'), false)
  assert.equal(same('"1"', '1', 'by-expected'), false)
  assert.equal(same('true', 'true', 'exact'), true)
  assert.equal(same('true', '1', 'exact'), false)
  assert.equal(same('null', 'null', 'exact'), true)
})

test('a tab inside one value is not a table row', () => {
  assert.equal(splitTableRow('[1,\t2]'), null) // a tab is JSON whitespace
  assert.equal(splitTableRow('[1, 2]\tx'), null) // every cell is a JSON value
  assert.deepEqual(splitTableRow('[1, 2]\t[[1]]\t[3]'), { args: '[1, 2], [[1]]', result: '[3]' })
})

// The values of Programmers samples: JSON arrays, strings, numbers, booleans and null. Numbers stay the text they were written
// as from pasting to comparing, so an integer past 2^53 is never rounded on the way (JSON.parse would round it).

export type JsonValue =
  | { kind: 'number'; text: string }
  | { kind: 'string'; value: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'null' }
  | { kind: 'array'; items: JsonValue[] }

/** How numbers compare: exactly as integers, as floats, or each by how the expected one is written. */
export type NumberMode = 'exact' | 'float' | 'by-expected'

export const MAX_DEPTH = 64

type Parsed = { ok: true; value: JsonValue } | { ok: false; at: number; reason: string }

class Stop extends Error {
  readonly at: number
  readonly reason: string
  constructor(at: number, reason: string) {
    super(reason)
    this.at = at
    this.reason = reason
  }
}

const NUMBER = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y
const SPACE = /[ \t\n\r]*/y
const ESCAPES: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }

function reader(text: string) {
  let i = 0
  const skip = (): void => {
    SPACE.lastIndex = i
    SPACE.exec(text)
    i = SPACE.lastIndex
  }
  const word = (w: string, v: JsonValue): JsonValue => {
    if (!text.startsWith(w, i)) throw new Stop(i, '읽을 수 없는 값입니다')
    i += w.length
    return v
  }
  const str = (): JsonValue => {
    const start = i
    i += 1
    let out = ''
    for (;;) {
      if (i >= text.length) throw new Stop(start, '문자열이 닫히지 않았습니다')
      const c = text.charCodeAt(i)
      if (c === 0x22) {
        i += 1
        return { kind: 'string', value: out }
      }
      if (c < 0x20) throw new Stop(i, '문자열 안의 줄바꿈·탭은 \\n·\\t로 써야 합니다')
      if (c !== 0x5c) {
        out += text[i]
        i += 1
        continue
      }
      const e = text[i + 1] ?? ''
      if (e === 'u') {
        const hex = text.slice(i + 2, i + 6)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Stop(i, '\\u 뒤에는 16진수 네 자리가 와야 합니다')
        out += String.fromCharCode(parseInt(hex, 16))
        i += 6
      } else if (e in ESCAPES) {
        out += ESCAPES[e]
        i += 2
      } else {
        throw new Stop(i, `쓸 수 없는 이스케이프입니다: \\${e}`)
      }
    }
  }
  const val = (depth: number): JsonValue => {
    skip()
    const c = text[i]
    if (c === undefined) throw new Stop(i, '값이 없습니다')
    if (c === '[') {
      if (depth >= MAX_DEPTH) throw new Stop(i, `배열이 ${MAX_DEPTH}겹보다 깊습니다`)
      i += 1
      const items: JsonValue[] = []
      skip()
      if (text[i] === ']') {
        i += 1
        return { kind: 'array', items }
      }
      for (;;) {
        items.push(val(depth + 1))
        skip()
        if (text[i] === ',') {
          i += 1
          continue
        }
        if (text[i] === ']') {
          i += 1
          return { kind: 'array', items }
        }
        throw new Stop(i, text[i] === undefined ? '배열이 닫히지 않았습니다' : '배열의 값 사이에는 쉼표가 와야 합니다')
      }
    }
    if (c === '"') return str()
    if (c === '{') throw new Stop(i, '객체({ })는 받지 않습니다')
    if (c === 't') return word('true', { kind: 'bool', value: true })
    if (c === 'f') return word('false', { kind: 'bool', value: false })
    if (c === 'n') return word('null', { kind: 'null' })
    NUMBER.lastIndex = i
    const m = NUMBER.exec(text)
    // A number runs into nothing that could continue it: `01`, `1.`, `1e` are not numbers.
    if (m === null || /[0-9.eE+-]/.test(text[NUMBER.lastIndex] ?? '')) throw new Stop(i, '읽을 수 없는 값입니다')
    i = NUMBER.lastIndex
    return { kind: 'number', text: m[0] }
  }
  return {
    whole(): JsonValue {
      const v = val(0)
      skip()
      if (i < text.length) throw new Stop(i, '값 뒤에 남는 글자가 있습니다')
      return v
    },
  }
}

export function parseJson(text: string): Parsed {
  try {
    return { ok: true, value: reader(text).whole() }
  } catch (error) {
    if (error instanceof Stop) return { ok: false, at: error.at, reason: error.reason }
    throw error
  }
}

function quote(s: string): string {
  let out = '"'
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i] ?? ''
    const c = ch.charCodeAt(0)
    if (ch === '"') out += '\\"'
    else if (ch === '\\') out += '\\\\'
    else if (ch === '\n') out += '\\n'
    else if (ch === '\t') out += '\\t'
    else if (ch === '\r') out += '\\r'
    else if (ch === '\b') out += '\\b'
    else if (ch === '\f') out += '\\f'
    else if (c < 0x20) out += `\\u${c.toString(16).padStart(4, '0')}`
    else if (c >= 0xd800 && c <= 0xdbff && /[\udc00-\udfff]/.test(s[i + 1] ?? '')) {
      out += ch + (s[i + 1] ?? '')
      i += 1
    } else if (c >= 0xd800 && c <= 0xdfff) out += `\\u${c.toString(16)}` // a lone surrogate cannot be written as UTF-8
    else out += ch
  }
  return `${out}"`
}

/** JSON text with numbers as they were written, and `, ` between array items. */
export function stringifyJson(value: JsonValue): string {
  switch (value.kind) {
    case 'number': return value.text
    case 'string': return quote(value.value)
    case 'bool': return value.value ? 'true' : 'false'
    case 'null': return 'null'
    case 'array': return `[${value.items.map(stringifyJson).join(', ')}]`
  }
}

/** The arguments of a call as pasted: `[1, 5, 2], [[2, 5, 3]]`. Positions in a reason count from 1 in what was pasted. */
export function parseArguments(text: string): { ok: true; args: JsonValue[] } | { ok: false; reason: string } {
  if (text.trim() === '') return { ok: false, reason: '인자가 비어 있습니다' }
  const r = parseJson(`[${text}]`)
  if (!r.ok) {
    const at = Math.min(Math.max(r.at, 1), text.length) // the `[` added in front is not the person's
    return { ok: false, reason: `${at}번째 글자: ${r.reason}` }
  }
  return r.value.kind === 'array' ? { ok: true, args: r.value.items } : { ok: false, reason: '인자를 읽지 못했습니다' }
}

/** A row of the sample table pasted whole: cells come split by tabs, and the last one is the result. */
export function splitTableRow(text: string): { args: string; result: string } | null {
  if (!text.includes('\t')) return null
  const cells = text.trim().split('\t').map((c) => c.trim())
  // A tab is also JSON whitespace: it splits a row only when every cell is a value of its own.
  if (cells.length < 2 || cells.some((c) => !parseJson(c).ok)) return null
  return { args: cells.slice(0, -1).join(', '), result: cells[cells.length - 1] ?? '' }
}

const INTEGER = /^-?[0-9]+$/
const isFloatText = (text: string): boolean => /[.eE]/.test(text)

function numbersEqual(expected: string, actual: string, float: boolean): boolean {
  if (!float) {
    // Integers with their text made plain (`-0`, `007`); anything not an integer is equal only as the same text.
    if (INTEGER.test(expected) && INTEGER.test(actual)) return BigInt(expected) === BigInt(actual)
    return expected === actual
  }
  const a = Number(expected)
  const b = Number(actual)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false
  return Math.abs(a - b) <= Math.max(1e-6, 1e-6 * Math.max(Math.abs(a), Math.abs(b)))
}

function equal(expected: JsonValue, actual: JsonValue, mode: NumberMode): boolean {
  switch (expected.kind) {
    case 'number':
      return actual.kind === 'number'
        && numbersEqual(expected.text, actual.text, mode === 'float' || (mode === 'by-expected' && isFloatText(expected.text)))
    case 'string': return actual.kind === 'string' && actual.value === expected.value
    case 'bool': return actual.kind === 'bool' && actual.value === expected.value
    case 'null': return actual.kind === 'null'
    case 'array':
      return actual.kind === 'array' && actual.items.length === expected.items.length
        && expected.items.every((item, k) => equal(item, actual.items[k] as JsonValue, mode))
  }
}

export function compareJson(expected: JsonValue, actual: JsonValue, mode: NumberMode): { equal: true } | { equal: false } {
  return equal(expected, actual, mode) ? { equal: true } : { equal: false }
}

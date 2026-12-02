// The shape of `solution` in a C++ or Java file: its parameters and what it returns. The source is the person's own file
// (they paste the site's starter code into it); nothing here reads a page. Python and JavaScript are not read: the harness
// calls `solution(*args)`.

export type ValueType =
  | { kind: 'int' | 'long' | 'double' | 'bool' | 'string' | 'char' }
  | { kind: 'array'; of: ValueType }
export type TypedSignature = { params: { name: string; type: ValueType }[]; returns: ValueType }
type Language = 'cpp' | 'java'

/** The source Programmers asks a published solution to name (its answer of 2026-12-02), first in every new file. */
export const SOURCE_TEXT = '출처: 프로그래머스 코딩 테스트 연습, https://school.programmers.co.kr/learn/challenges'
/** What a new Programmers file holds under the source until the starter code is pasted in, after `// ` or `# `. */
export const PLACEHOLDER_TEXT = '프로그래머스 편집기의 초기 코드를 이 줄 아래에 붙여 넣으세요. 풀이를 공개할 때는 위의 출처를 남겨 두세요.'
// The one-line note of files made before the source line.
const OLD_PLACEHOLDER_TEXT = '프로그래머스 편집기의 초기 코드를 여기에 붙여 넣으세요.'
export const NOT_FOUND = 'solution 함수를 찾지 못했습니다(입출력형 문제는 로컬 실행을 지원하지 않습니다)'

/** What a new Programmers file holds: the source and the note, as comments of its language. */
export function placeholderFor(language: string): string {
  const c = language === 'python' ? '#' : '//'
  return `${c} ${SOURCE_TEXT}\n${c} ${PLACEHOLDER_TEXT}\n`
}

const KNOWN_LINES = new Set([SOURCE_TEXT, PLACEHOLDER_TEXT, OLD_PLACEHOLDER_TEXT].flatMap((t) => [`// ${t}`, `# ${t}`]))

/** The file still holds nothing but what a new file starts with (or a part of it): no code to run yet. */
export function isPlaceholderOnly(source: string): boolean {
  const lines = source.replace(/^\uFEFF/, '').split('\n').map((l) => l.trim()).filter((l) => l !== '')
  return lines.length > 0 && lines.every((l) => KNOWN_LINES.has(l))
}

// Comments and the inside of string and character literals become spaces (lines stay where they were), and so do C++
// preprocessor lines: a `solution` in any of them is not the function.
function blank(language: Language, source: string): string {
  const out = source.split('')
  const wipe = (from: number, to: number): void => {
    for (let k = from; k < to && k < out.length; k += 1) if (out[k] !== '\n') out[k] = ' '
  }
  const s = source
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (c === '/' && s[i + 1] === '/') {
      const end = s.indexOf('\n', i)
      const to = end === -1 ? s.length : end
      wipe(i, to)
      i = to
    } else if (c === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2)
      const to = end === -1 ? s.length : end + 2
      wipe(i, to)
      i = to
    } else if (language === 'java' && s.startsWith('"""', i)) {
      const end = s.indexOf('"""', i + 3)
      const to = end === -1 ? s.length : end + 3
      wipe(i, to)
      i = to
    } else if (language === 'cpp' && c === '"' && s[i - 1] === 'R' && !/[A-Za-z0-9_]/.test(s[i - 2] ?? '')) {
      // R"delim( ... )delim"
      const open = s.indexOf('(', i)
      const delim = open === -1 ? '' : s.slice(i + 1, open)
      const end = open === -1 ? -1 : s.indexOf(`)${delim}"`, open)
      const to = end === -1 ? s.length : end + delim.length + 2
      wipe(i - 1, to)
      i = to
    } else if (c === '"' || (c === "'" && !(language === 'cpp' && /[0-9A-Fa-f]/.test(s[i - 1] ?? '') && /[0-9A-Fa-f]/.test(s[i + 1] ?? '')))) {
      // A quote ends at the same quote not escaped, or at the line's end (an unclosed literal does not eat the file).
      let k = i + 1
      while (k < s.length && s[k] !== c && s[k] !== '\n') k += s[k] === '\\' ? 2 : 1
      const to = Math.min(k + 1, s.length)
      wipe(i, to)
      i = to
    } else {
      i += 1
    }
  }
  let text = out.join('')
  if (language === 'cpp') text = text.replace(/^[ \t]*#(?:[^\n]*\\\n)*[^\n]*/gm, (line) => line.replace(/[^\n]/g, ' '))
  return text
}

const lineAt = (text: string, index: number): number => text.slice(0, index).split('\n').length

// What closes the bracket at `open` (`(` or `{`), or -1.
function closing(text: string, open: number): number {
  const [o, c] = text[open] === '{' ? ['{', '}'] : ['(', ')']
  let depth = 0
  for (let k = open; k < text.length; k += 1) {
    if (text[k] === o) depth += 1
    else if (text[k] === c) {
      depth -= 1
      if (depth === 0) return k
    }
  }
  return -1
}

// Java: the body of `class Solution`, the class the harness makes; a `solution` of another class is not the one.
function solutionClass(text: string): { from: number; to: number } | null {
  const m = /\bclass\s+Solution\b[^{;]*\{/.exec(text)
  if (m === null) return null
  const open = m.index + m[0].length - 1
  const close = closing(text, open)
  return { from: open, to: close === -1 ? text.length : close }
}

type Found = { at: number; open: number; close: number }

// Definitions only: `solution(...)` followed by its body. A call or a declaration without a body is not one.
function definitions(language: Language, text: string): Found[] {
  const found: Found[] = []
  const name = /\bsolution\s*\(/g
  for (let m = name.exec(text); m !== null; m = name.exec(text)) {
    const open = m.index + m[0].length - 1
    const close = closing(text, open)
    if (close === -1) continue
    const next = text.slice(close + 1).search(/[{;]/)
    if (next === -1 || text[close + 1 + next] !== '{') continue
    const between = text.slice(close + 1, close + 1 + next)
    const tail = language === 'java' ? /^\s*(?:throws\s+[\w$.]+(?:\s*,\s*[\w$.]+)*)?\s*$/ : /^\s*(?:noexcept(?:\s*\([^)]*\))?)?\s*$/
    if (tail.test(between)) found.push({ at: m.index, open, close })
  }
  return found
}

const MODIFIERS: Record<Language, RegExp> = {
  cpp: /^(?:static|inline|constexpr|extern)\s+/,
  java: /^(?:public|private|protected|static|final|synchronized|abstract|strictfp|@[\w$.]+)\s+/,
}

function plainCpp(text: string): string {
  return text.replace(/\bstd\s*::\s*/g, '').replace(/\b(?:const|volatile)\b/g, ' ').replace(/&/g, ' ')
    .replace(/\s+/g, ' ').replace(/\s*([<>,])\s*/g, '$1').trim()
}

function cppType(text: string): ValueType | null {
  const inner = /^vector<(.+)>$/.exec(text)
  if (inner !== null) {
    const of = cppType(inner[1] ?? '')
    return of === null ? null : { kind: 'array', of }
  }
  switch (text) {
    case 'int': return { kind: 'int' }
    case 'long': case 'long int': case 'long long': case 'long long int': return { kind: 'long' }
    case 'double': return { kind: 'double' }
    case 'bool': return { kind: 'bool' }
    case 'char': return { kind: 'char' }
    case 'string': return { kind: 'string' }
    default: return null
  }
}

const plainJava = (text: string): string => text.replace(/\s+/g, ' ').replace(/\s*([<>,[\]])\s*/g, '$1').trim()

function javaType(text: string): ValueType | null {
  if (text.endsWith('[]')) {
    const of = javaType(text.slice(0, -2))
    return of === null ? null : { kind: 'array', of }
  }
  switch (text) {
    case 'int': return { kind: 'int' }
    case 'long': return { kind: 'long' }
    case 'double': return { kind: 'double' }
    case 'boolean': return { kind: 'bool' }
    case 'char': return { kind: 'char' }
    case 'String': return { kind: 'string' }
    default: return null
  }
}

type Typed = { type: ValueType } | { error: string; line: number }

function typeOf(language: Language, text: string, at: number, source: string): Typed {
  const shown = language === 'cpp' ? plainCpp(text) : plainJava(text)
  const type = language === 'cpp' ? cppType(shown) : javaType(shown)
  if (type !== null) return { type }
  const line = lineAt(source, at)
  return { error: `${line}번째 줄: 지원하지 않는 타입입니다: ${shown === '' ? '(없음)' : shown}`, line }
}

// Parameters split where the top level has commas, each with where it starts.
function splitParams(text: string, offset: number): { text: string; at: number }[] {
  const parts: { text: string; at: number }[] = []
  let depth = 0
  let start = 0
  for (let k = 0; k <= text.length; k += 1) {
    const c = text[k]
    if (c === '<' || c === '(' || c === '[') depth += 1
    else if (c === '>' || c === ')' || c === ']') depth -= 1
    if (k === text.length || (c === ',' && depth === 0)) {
      const raw = text.slice(start, k)
      const lead = raw.length - raw.trimStart().length
      if (raw.trim() !== '') parts.push({ text: raw.trim(), at: offset + start + lead })
      start = k + 1
    }
  }
  return parts
}

export function readSignature(language: Language, source: string): TypedSignature | { error: string; line?: number } {
  const text = blank(language, source)
  const inClass = language === 'java' ? solutionClass(text) : null
  if (language === 'java' && inClass === null) return { error: NOT_FOUND }
  const found = definitions(language, text).filter((f) => inClass === null || (f.at > inClass.from && f.at < inClass.to))
  const [def, second] = found
  if (def === undefined) return { error: NOT_FOUND }
  if (second !== undefined) {
    const line = lineAt(text, second.at)
    return { error: `solution 함수가 여럿입니다(${found.length}개, 두 번째는 ${line}번째 줄). 하나만 남기세요.`, line }
  }

  // What returns: back from the name to the end of the statement before it.
  const head = text.slice(0, def.at)
  const from = Math.max(head.lastIndexOf(';'), head.lastIndexOf('{'), head.lastIndexOf('}')) + 1
  let returnText = head.slice(from)
  let returnAt = from + (returnText.length - returnText.trimStart().length)
  returnText = returnText.trim()
  for (let m = MODIFIERS[language].exec(returnText); m !== null; m = MODIFIERS[language].exec(returnText)) {
    returnText = returnText.slice(m[0].length).trimStart()
    returnAt += m[0].length
  }
  const returns = typeOf(language, returnText, returnAt, text)
  if ('error' in returns) return returns

  const params: TypedSignature['params'] = []
  const inside = text.slice(def.open + 1, def.close)
  // C++ `solution(void)` takes nothing.
  if (language === 'cpp' && inside.trim() === 'void') return { params, returns: returns.type }
  for (const part of splitParams(inside, def.open + 1)) {
    let typeText: string
    let name: string
    // A C++ parameter may have no name: the whole of it is then a type.
    const unnamed = language === 'cpp' ? typeOf(language, part.text, part.at, text) : null
    if (unnamed !== null && !('error' in unnamed)) {
      params.push({ name: '', type: unnamed.type })
      continue
    }
    if (language === 'java') {
      const m = /^(.*?)\s*\b([A-Za-z_$][\w$]*)\s*((?:\[\s*\])*)$/s.exec(part.text.replace(/^(?:final\s+|@[\w$.]+\s+)+/, ''))
      typeText = m === null ? part.text : `${m[1] ?? ''}${(m[3] ?? '').replace(/\s/g, '')}`
      name = m?.[2] ?? ''
    } else {
      const m = /^(.*?)\s*\b([A-Za-z_]\w*)$/s.exec(part.text)
      typeText = m === null ? part.text : (m[1] ?? '')
      name = m?.[2] ?? ''
    }
    const typed = typeOf(language, typeText, part.at, text)
    if ('error' in typed) return typed
    params.push({ name, type: typed.type })
  }
  return { params, returns: returns.type }
}

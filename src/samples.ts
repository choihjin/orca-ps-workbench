import { isLevel } from './tier'

/** `n` is the number the page gives the sample. */
export type SamplePair = { n: number; input: string; output: string }
/** No output: the sample only has an input, and is not judged. */
export type PastedSample = { input: string; output: string | null }
export type SampleFile = { name: string; content: string }

const MAX_PAIRS = 20
const MAX_NUMBER = 9_999
const MAX_BYTES = 65_536

// These run in the page the person opened, on their press. They are constants: one reads the number of the tier, the other
// that number and the sample boxes. Nothing else of the page is asked for.
const SAMPLES_JS =
  `[...document.querySelectorAll('pre[id^="sample-input-"]')].filter((e) => /^sample-input-[1-9]\\d{0,3}$/.test(e.id)).map((e) => { ` +
  `const n = e.id.slice('sample-input-'.length); ` +
  `const o = document.querySelector('pre[id="sample-output-' + n + '"]'); ` +
  `return { n: Number(n), input: e.textContent, output: o === null ? null : o.textContent } }).sort((a, b) => a.n - b.n)`
const TIER_JS =
  `((levels) => (levels.length === 1 ? levels[0] : null))([...new Set([...document.querySelectorAll('span[class*="solvedac-tier-name-"]')]` +
  `.map((e) => Number((/(?:^|\\s)solvedac-tier-name-(\\d{1,2})(?=\\s|$)/.exec(e.getAttribute('class')) || [])[1])))])`
export const TIER_EXPRESSION = `JSON.stringify(${TIER_JS})`
export const FETCH_EXPRESSION = `JSON.stringify({ samples: ${SAMPLES_JS}, tier: ${TIER_JS} })`

const fits = (value: unknown): value is string => typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= MAX_BYTES

/** Also used on what the person pastes. */
export function isSampleText(value: unknown): value is string {
  return fits(value)
}

function parsed(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

function pairsOf(rows: unknown): { ok: true; pairs: SamplePair[] } | { ok: false; reason: string } {
  if (!Array.isArray(rows)) return { ok: false, reason: '예제를 읽은 결과를 알 수 없습니다.' }
  if (rows.length === 0) return { ok: false, reason: '이 페이지에서 예제를 찾지 못했습니다.' }
  if (rows.length > MAX_PAIRS) return { ok: false, reason: `예제가 ${MAX_PAIRS}개보다 많습니다.` }
  const pairs: SamplePair[] = []
  for (const row of rows as unknown[]) {
    const r = (typeof row === 'object' && row !== null ? row : {}) as Record<string, unknown>
    const n = r.n
    const numbered = typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_NUMBER && pairs.every((p) => p.n !== n)
    if (!numbered || !fits(r.input) || !fits(r.output)) {
      return { ok: false, reason: '예제 입력과 출력의 짝이 맞지 않거나 너무 큽니다.' }
    }
    pairs.push({ n, input: r.input, output: r.output })
  }
  return { ok: true, pairs }
}

const levelOf = (value: unknown): number | null => (isLevel(value) ? value : null)

export function parseLevel(raw: string): number | null {
  return levelOf(parsed(raw))
}

export function parseFetched(raw: string): { ok: true; pairs: SamplePair[]; level: number | null } | { ok: false; reason: string } {
  const page = parsed(raw)
  const { samples, tier } = (typeof page === 'object' && page !== null ? page : {}) as Record<string, unknown>
  const read = pairsOf(samples)
  return read.ok ? { ok: true, pairs: read.pairs, level: levelOf(tier) } : read
}

// All or nothing: a file that differs means the saved samples are not these, so none is written.
export function planFetched(
  existing: ReadonlyMap<string, string>, pairs: readonly SamplePair[],
): { ok: true; writes: SampleFile[]; same: string[] } | { ok: false; reason: 'conflict' } {
  const writes: SampleFile[] = []
  const same: string[] = []
  const files = pairs.flatMap((p) => [{ name: `${p.n}.in`, content: p.input }, { name: `${p.n}.out`, content: p.output }])
  for (const file of files) {
    const saved = existing.get(file.name)
    if (saved === undefined) writes.push(file)
    else if (saved === file.content) same.push(file.name)
    else return { ok: false, reason: 'conflict' }
  }
  return { ok: true, writes, same }
}

export function planPasted(existing: ReadonlyMap<string, string>, pair: PastedSample): { ok: true; writes: SampleFile[] } {
  const used = [...existing.keys()].map((name) => Number(/^u(\d+)\.(?:in|out)$/.exec(name)?.[1] ?? 0))
  const n = Math.max(0, ...used) + 1
  const writes = [{ name: `u${n}.in`, content: pair.input }]
  if (pair.output !== null) writes.push({ name: `u${n}.out`, content: pair.output })
  return { ok: true, writes }
}

/** Names without their extension: what was fetched, then what was pasted, each in number order. */
export function sampleOrder(names: readonly string[]): string[] {
  const own = (name: string): number => (name.startsWith('u') ? 1 : 0)
  const number = (name: string): number => Number(name.replace(/^u/, ''))
  return [...names].sort((a, b) => own(a) - own(b) || number(a) - number(b))
}

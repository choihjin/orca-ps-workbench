// Where solutions are kept. Two fixed layouts: BaekjoonHub's (`hub`, 백준/<tier>/<id>. <title>/…, with 복습/ for problems
// solved before) and a simple one (`simple`, <folder>/<id>.<ext>). Orca's settings choose one, or `auto` looks for a 백준
// folder. Every path here is relative to the workspace.
import { CODE_EXTENSIONS, type Language, languageOfPath } from './languages'
import { isSafeName, SPACE, toHubName } from './naming'
import { isProblemIdOf, type Site } from './sites'

export type LayoutKind = 'hub' | 'simple'
/** `site` absent is BOJ (what the layout had before sites). */
export type Layout = { site?: Site; kind: LayoutKind; base: string; auto: boolean }

export const LAYOUT_SETTINGS = ['auto', 'hub', 'simple'] as const
export const SIMPLE_BASE = 'boj'
export const SIMPLE_SAMPLES = 'samples'
/** A sample's file name: 1.in, 2.out, u1.in (one added by hand). */
export const SAMPLE_NAME = /^u?[1-9][0-9]{0,3}\.(?:in|out)$/

export const HUB_PROBLEMS = '백준'
export const HUB_PROGRAMMERS = '프로그래머스'
export const SIMPLE_PROGRAMMERS = 'programmers'
const HUB_REVIEW = '복습'
const HUB_SAMPLES = '예제'
const MAX_DEPTH = 4
const SHOWN = 60
const FIX = 'Orca 설정 > PS Workbench에서 고치세요.'

// Control and direction characters would scramble the line they are shown in.
const shown = (v: unknown): string => String(v).slice(0, SHOWN).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '?')

export function normalizeBase(raw: string): { ok: true; base: string } | { ok: false } {
  if (raw.trim().startsWith('/')) return { ok: false }
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (trimmed === '') return { ok: true, base: '' }
  const parts = trimmed.split('/')
  const good = parts.length <= MAX_DEPTH && parts.every((p) => isSafeName(p) && p.toLowerCase() !== '.git')
  return good ? { ok: true, base: parts.join('/') } : { ok: false }
}

const siteOf = (layout: Layout): Site => layout.site ?? 'boj'
/** The folder BaekjoonHub keeps a site's problems in. */
export const markerOf = (site: Site): string => (site === 'boj' ? HUB_PROBLEMS : HUB_PROGRAMMERS)

/**
 * `isMarkerDir(base, marker)`: `<root>/<base>/<marker>` is a real folder (not a file, not a link). Each site decides `auto` by its
 * own marker, so a 프로그래머스 folder does not change BOJ. Unset settings read as their defaults.
 */
export async function resolveLayout(
  setting: unknown, folder: unknown, isMarkerDir: (base: string, marker: string) => Promise<boolean>, site: Site = 'boj',
): Promise<{ ok: true; layout: Layout } | { ok: false; issue: string }> {
  const chosen = setting ?? 'auto'
  if (typeof chosen !== 'string' || !(LAYOUT_SETTINGS as readonly string[]).includes(chosen)) {
    return { ok: false, issue: `설정의 저장 방식 값을 쓸 수 없습니다: ${shown(chosen)}. ${FIX}` }
  }
  const raw = folder ?? ''
  const normal = typeof raw === 'string' ? normalizeBase(raw) : { ok: false as const }
  if (!normal.ok) return { ok: false, issue: `설정의 폴더 값을 쓸 수 없습니다: ${shown(raw)}. ${FIX}` }
  const kind: LayoutKind = chosen === 'auto' ? ((await isMarkerDir(normal.base, markerOf(site))) ? 'hub' : 'simple') : (chosen as LayoutKind)
  // The simple Programmers folder sits beside BOJ's: programmers/, or <folder>/programmers/.
  const base = site === 'programmers' && kind === 'simple'
    ? under(normal.base, SIMPLE_PROGRAMMERS)
    : normal.base !== '' ? normal.base : kind === 'simple' ? SIMPLE_BASE : ''
  return { ok: true, layout: { ...(site === 'boj' ? {} : { site }), kind, base, auto: chosen === 'auto' } }
}

export const under = (base: string, rel: string): string => (base === '' ? rel : `${base}/${rel}`)

/** The folder BaekjoonHub keeps the layout's site's problems in, under the layout's folder. */
export const hubProblemsDir = (layout: Layout): string => under(layout.base, markerOf(siteOf(layout)))

/** The extension of a new file in a problem folder: BaekjoonHub's for BOJ (C++ .cc), the Programmers editor's (C++ .cpp). */
export const codeExt = (layout: Layout, language: Language): string => (siteOf(layout) === 'boj' ? language.ext : language.reviewExt)
// The review folder of the layout's site: 복습/ for BOJ, 복습/프로그래머스/ for Programmers.
const reviewDir = (layout: Layout): string => under(layout.base, siteOf(layout) === 'boj' ? HUB_REVIEW : `${HUB_REVIEW}/${HUB_PROGRAMMERS}`)

/**
 * A new problem's file. BaekjoonHub's needs its group: the tier for BOJ, `lv<n>` for Programmers. The simple layout's takes no
 * title and no group.
 */
export function newFilePath(layout: Layout, id: string, title: string, group: string | null, language: Language): string {
  if (layout.kind === 'simple') return under(layout.base, `${id}.${language.reviewExt}`)
  if (group === null) throw new Error('BaekjoonHub의 새 파일에는 등급이나 레벨이 필요합니다.')
  const name = toHubName(title)
  return under(layout.base, `${markerOf(siteOf(layout))}/${group}/${id}.${SPACE}${name}/${name}.${codeExt(layout, language)}`)
}

/** Where a problem solved before is solved again (BaekjoonHub), or the simple layout's own file. */
export function reviewPath(layout: Layout, id: string, language: Language): string {
  return layout.kind === 'hub' ? under(reviewDir(layout), `${id}.${language.reviewExt}`) : newFilePath(layout, id, '', null, language)
}

/** The files a problem may have for being solved again (hub), or for being solved at all (simple). */
export function reviewCandidates(layout: Layout, id: string): string[] {
  const dir = layout.kind === 'hub' ? reviewDir(layout) : layout.base
  return CODE_EXTENSIONS.map((ext) => under(dir, `${id}.${ext}`))
}

/** The folder all samples of the layout's site are under. */
export function samplesRoot(layout: Layout): string {
  if (layout.kind === 'simple') return under(layout.base, SIMPLE_SAMPLES)
  return under(layout.base, siteOf(layout) === 'boj' ? `${HUB_REVIEW}/${HUB_SAMPLES}` : `${HUB_REVIEW}/${HUB_SAMPLES}/${HUB_PROGRAMMERS}`)
}

export function samplesDir(layout: Layout, id: string): string {
  return `${samplesRoot(layout)}/${id}`
}

/**
 * Samples are the sites' material, for this computer only: a `.gitignore` of `*` in each problem's samples folder keeps them
 * (and itself) out of git, so a solution pushed to a public repository does not carry them. It sits beside the samples, so a
 * `.gitignore` of the person's further up cannot let them in; it is the one file of its kind written.
 */
export const samplesIgnoreFor = (layout: Layout, id: string): string => `${samplesDir(layout, id)}/.gitignore`
export const SAMPLES_IGNORE_TEXT = '# PS Workbench: 예제는 문제 사이트의 자료라 git에 올리지 않습니다(이 파일도 함께 빠짐).\n*\n'

/** A file named after the tab's title: BaekjoonHub's, outside its review folder. */
export function needsTitle(layout: Layout, path: string): boolean {
  return layout.kind === 'hub' && !path.startsWith(`${reviewDir(layout)}/`)
}

/** Whether `rel` has a shape this layout writes; what each part may contain is checked where files are written. */
export function isWritable(layout: Layout, rel: string): boolean {
  const parts = rel.split('/')
  const base = layout.base === '' ? [] : layout.base.split('/')
  if (parts.length <= base.length || base.some((part, i) => parts[i] !== part)) return false
  const rest = parts.slice(base.length)
  const site = siteOf(layout)
  const id = (s: string | undefined): boolean => isProblemIdOf(site, s ?? '')
  const codeFile = (name: string | undefined): boolean => {
    const n = name ?? ''
    const dot = n.lastIndexOf('.')
    return dot > 0 && id(n.slice(0, dot)) && languageOfPath(n) !== null
  }
  // A sample, or the .gitignore beside them.
  const sample = (s: string | undefined): boolean => SAMPLE_NAME.test(s ?? '') || s === '.gitignore'
  if (layout.kind === 'hub') {
    // <marker>/<group>/<id>. <title>/<code file>; the group is any name, as BaekjoonHub's may be.
    if (rest[0] === markerOf(site)) {
      const folder = rest[2] ?? ''
      const dot = folder.indexOf('.')
      return rest.length === 4 && dot > 0 && id(folder.slice(0, dot)) && languageOfPath(rest[3] ?? '') !== null
    }
    if (rest[0] !== HUB_REVIEW) return false
    if (site === 'boj') {
      return (rest.length === 2 && codeFile(rest[1])) || (rest.length === 4 && rest[1] === HUB_SAMPLES && id(rest[2]) && sample(rest[3]))
    }
    return (rest.length === 3 && rest[1] === HUB_PROGRAMMERS && codeFile(rest[2]))
      || (rest.length === 5 && rest[1] === HUB_SAMPLES && rest[2] === HUB_PROGRAMMERS && id(rest[3]) && sample(rest[4]))
  }
  if (rest.length === 1) return codeFile(rest[0])
  return rest.length === 3 && rest[0] === SIMPLE_SAMPLES && id(rest[1]) && sample(rest[2])
}

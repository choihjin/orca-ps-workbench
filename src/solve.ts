import type { Language } from './languages'
import { codeExt, type Layout, newFilePath, reviewPath } from './layout'
import { toHubName } from './naming'
import type { TierChoice } from './protocol'

export type SolveInput = {
  id: string
  title: string
  /** HEAD has code for this number: it was solved before. */
  committed: boolean
  /** Files on disk named for this problem: 복습/<id>.<ext> (hub) or <folder>/<id>.<ext> (simple). */
  reviewFiles: readonly string[]
  /** <백준 or 프로그래머스>/<tier or level>/<id>.… folders on disk, and the code files in them, relative to the workspace. */
  folders: readonly string[]
  codeFiles: readonly string[]
  /** The folder a new file goes in: a tier (BOJ) or `lv<n>` (Programmers); `unknown` is the review folder. */
  tier: TierChoice | `lv${number}` | null
  /** The person's pick among `choose`. */
  file: string | null
  /** What a new file is written in; a file that is there is opened whatever it is. */
  language: Language
  layout: Layout
}
/** `choices` stays with a picked path, so the person can pick another. */
export type SolvePlan =
  | { kind: 'open' | 'create'; path: string; choices?: string[] }
  | { kind: 'needs-tier' }
  /** `makes`: the choices are files to make (folders without code), not files that are there. */
  | { kind: 'choose'; choices: string[]; makes: boolean }

export function decideSolve(i: SolveInput): SolvePlan {
  if (i.reviewFiles.length > 0) return pick(i.reviewFiles, i.file, 'open')
  // The simple layout has one file per problem and language, with no history, title or tier.
  if (i.layout.kind === 'simple') return { kind: 'create', path: newFilePath(i.layout, i.id, '', null, i.language) }
  const review = reviewPath(i.layout, i.id, i.language)
  if (i.committed) return { kind: 'create', path: review }
  if (i.codeFiles.length > 0) return pick(i.codeFiles, i.file, 'open')
  if (i.folders.length > 0) return pick(i.folders.map((f) => `${f}/${toHubName(i.title)}.${codeExt(i.layout, i.language)}`), i.file, 'create')
  if (i.tier === null) return { kind: 'needs-tier' }
  if (i.tier === 'unknown') return { kind: 'create', path: review }
  return { kind: 'create', path: newFilePath(i.layout, i.id, i.title, i.tier, i.language) }
}

function pick(paths: readonly string[], file: string | null, kind: 'open' | 'create'): SolvePlan {
  if (paths.length === 1) return { kind, path: paths[0]! }
  const choices = [...paths]
  return file !== null && choices.includes(file) ? { kind, path: file, choices } : { kind: 'choose', choices, makes: kind === 'create' }
}

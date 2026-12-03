// Every read and write of the person's workspace. Writes make new files only: nothing is changed, replaced or removed.
import { lstat, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import { dirname, join } from 'node:path'
import { CODE_EXTENSIONS, languageOfPath } from './languages'
import { HUB_PROBLEMS, hubProblemsDir, isWritable, type Layout, reviewCandidates, SAMPLE_NAME, SAMPLES_IGNORE_TEXT, samplesDir, samplesIgnoreFor, under } from './layout'
import { isSafeName } from './naming'
import { isProblemIdOf } from './sites'

export class PathRejected extends Error {}

export type ProblemScan = { folders: string[]; codeFiles: string[]; reviewFiles: string[] }
/** Every path is relative to the workspace and must have a shape the layout writes. */
export type WorkspaceFiles = {
  /** `<root>/<base>/<marker>` (백준 unless told) is a real folder: not a file, not a link. */
  isHubDir(root: string, base: string, marker?: string): Promise<boolean>
  /** What is wrong with the layout's folder on disk: a part that is not a folder, or a link. null: fine, or not made yet. */
  checkBase(root: string, base: string): Promise<'not-folder' | 'link' | null>
  createExclusive(root: string, layout: Layout, rel: string, content: string): Promise<'created' | 'exists'>
  scanProblem(root: string, layout: Layout, id: string): Promise<ProblemScan>
  savedAt(root: string, layout: Layout, rel: string): Promise<number | null>
  listSamples(root: string, layout: Layout, id: string): Promise<Map<string, string>>
  saveSamples(root: string, layout: Layout, id: string, writes: readonly { name: string; content: string }[]): Promise<void>
  /** Writes the samples folder's `.gitignore` when the folder is there and has none; makes no folder. */
  keepSamplesOutOfGit(root: string, layout: Layout, id: string): Promise<void>
  /** The absolute path of a code file to run, in a language it can be run as. */
  resolveSource(root: string, layout: Layout, rel: string): Promise<string>
}

const CODE = new RegExp(`\\.(?:${CODE_EXTENSIONS.join('|')})$`)

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null)?.code
const sameText = (a: string, b: string): boolean => a.normalize('NFC') === b.normalize('NFC')

async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path)
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return null
    throw error
  }
}

// The absolute path of a file the layout writes, after checking that no part of it is a link out of there.
async function safePath(root: string, layout: Layout, rel: string): Promise<string> {
  const parts = rel.split('/')
  if (!isWritable(layout, rel)) throw new PathRejected(`허용된 폴더 밖입니다: ${rel}`)
  if (!parts.every(isSafeName)) throw new PathRejected(`쓸 수 없는 경로입니다: ${rel}`)
  let current = await realpath(root)
  for (const [i, part] of parts.entries()) {
    current = join(current, part)
    const found = await lstatOrNull(current)
    if (found === null) continue
    if (found.isSymbolicLink()) throw new PathRejected(`심볼릭 링크는 쓰지 않습니다: ${rel}`)
    if (i < parts.length - 1 && !found.isDirectory()) throw new PathRejected(`폴더가 아닙니다: ${rel}`)
  }
  return current
}

async function makeParent(root: string, rel: string, target: string): Promise<void> {
  let current = await realpath(root)
  for (const part of rel.split('/').slice(0, -1)) {
    current = join(current, part)
    try {
      await mkdir(current)
    } catch (error) {
      if (codeOf(error) !== 'EEXIST') throw error
    }
  }
  // Looked at again after the folders exist: what is written to is really there.
  if (!sameText(await realpath(dirname(target)), dirname(target))) throw new PathRejected(`심볼릭 링크는 쓰지 않습니다: ${rel}`)
}

async function folderNames(path: string): Promise<string[]> {
  try {
    return (await readdir(path, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return []
    throw error
  }
}

async function fileNames(path: string): Promise<string[]> {
  try {
    return (await readdir(path, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name)
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return []
    throw error
  }
}

// The samples folder is checked before it is listed, through a sample's path: a link on the way leads out of the workspace.
const checkSamplesFolder = (root: string, layout: Layout, dir: string): Promise<string> => safePath(root, layout, `${dir}/1.in`)

const samplesRel = (layout: Layout, id: string): string => {
  if (!isProblemIdOf(layout.site ?? 'boj', id)) throw new PathRejected(`문제 번호가 아닙니다: ${id}`)
  return samplesDir(layout, id)
}

export function createWorkspaceFiles(): WorkspaceFiles {
  async function createExclusive(root: string, layout: Layout, rel: string, content: string): Promise<'created' | 'exists'> {
    const target = await safePath(root, layout, rel)
    await makeParent(root, rel, target)
    try {
      await writeFile(target, content, { flag: 'wx' })
      return 'created'
    } catch (error) {
      if (codeOf(error) === 'EEXIST') return 'exists'
      throw error
    }
  }

  return {
    createExclusive,

    async isHubDir(root, base, marker = HUB_PROBLEMS) {
      try {
        return (await lstatOrNull(join(await realpath(root), under(base, marker))))?.isDirectory() === true
      } catch (error) {
        // A part of the folder is a file: there is no 백준 under it.
        if (codeOf(error) === 'ENOTDIR') return false
        throw error
      }
    },

    async checkBase(root, base) {
      let current = await realpath(root)
      for (const part of base === '' ? [] : base.split('/')) {
        current = join(current, part)
        const found = await lstatOrNull(current)
        if (found === null) return null
        if (found.isSymbolicLink()) return 'link'
        if (!found.isDirectory()) return 'not-folder'
      }
      return null
    },

    async scanProblem(root, layout, id) {
      const folders: string[] = []
      const codeFiles: string[] = []
      const base = await realpath(root)
      const problems = hubProblemsDir(layout)
      // A 백준 folder that is a link (or not a folder) leads out of the workspace: nothing in it is listed.
      const listed = layout.kind === 'hub' && (await lstatOrNull(join(base, problems)))?.isDirectory() === true
      for (const tier of listed ? await folderNames(join(base, problems)) : []) {
        for (const name of await folderNames(join(base, problems, tier))) {
          if (!name.startsWith(`${id}.`)) continue
          const folder = `${problems}/${tier}/${name}`
          folders.push(folder)
          for (const file of await fileNames(join(base, folder))) if (CODE.test(file)) codeFiles.push(`${folder}/${file}`)
        }
      }
      const reviewFiles: string[] = []
      for (const rel of reviewCandidates(layout, id)) if ((await lstatOrNull(join(base, rel)))?.isFile() === true) reviewFiles.push(rel)
      return { folders, codeFiles, reviewFiles }
    },

    async savedAt(root, layout, rel) {
      const found = await lstatOrNull(await safePath(root, layout, rel))
      return found?.isFile() ? found.mtimeMs : null
    },

    async listSamples(root, layout, id) {
      const dir = samplesRel(layout, id)
      await checkSamplesFolder(root, layout, dir)
      const found = new Map<string, string>()
      for (const name of await fileNames(join(await realpath(root), dir))) {
        if (SAMPLE_NAME.test(name)) found.set(name, await readFile(await safePath(root, layout, `${dir}/${name}`), 'utf8'))
      }
      return found
    },

    async saveSamples(root, layout, id, writes) {
      const rels = writes.map((w) => {
        if (!SAMPLE_NAME.test(w.name)) throw new PathRejected(`예제 파일 이름이 아닙니다: ${w.name}`)
        return `${samplesRel(layout, id)}/${w.name}`
      })
      for (const rel of rels) {
        if ((await lstatOrNull(await safePath(root, layout, rel))) !== null) throw new Error(`이미 있는 예제입니다: ${rel}`)
      }
      // Kept out of git before the first sample is there; a .gitignore already in its place is left as it is.
      await createExclusive(root, layout, samplesIgnoreFor(layout, id), SAMPLES_IGNORE_TEXT)
      for (const [i, rel] of rels.entries()) {
        if ((await createExclusive(root, layout, rel, writes[i]!.content)) === 'exists') throw new Error(`이미 있는 예제입니다: ${rel}`)
      }
    },

    async keepSamplesOutOfGit(root, layout, id) {
      const dir = samplesRel(layout, id)
      await checkSamplesFolder(root, layout, dir)
      if ((await lstatOrNull(join(await realpath(root), dir)))?.isDirectory() !== true) return
      await createExclusive(root, layout, samplesIgnoreFor(layout, id), SAMPLES_IGNORE_TEXT)
    },

    async resolveSource(root, layout, rel) {
      if (languageOfPath(rel) === null) throw new PathRejected(`실행할 수 없는 파일입니다: ${rel}`)
      const path = await safePath(root, layout, rel)
      if ((await lstatOrNull(path))?.isFile() !== true) throw new PathRejected(`파일이 없습니다: ${rel}`)
      return path
    },
  }
}

// Checks each request and hands it to the service. Loading this file and activating start no process and ask for nothing:
// everything begins with a press in the panel.
import { existsSync } from 'node:fs'
import type { PluginRequests } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'
import { type ExecFile, nodeExecFile } from './exec'
import { committedCodeExists } from './git'
import { isLanguageId } from './languages'
import { TIERS } from './naming'
import { createOrcaCli, resolveOrcaCliPath } from './orca-cli'
import type { Failure, LevelChoice, TierChoice } from './protocol'
import { createRunner, nodeRunnerDeps, nodeSpawn, type RunnerDeps } from './runner'
import { isSampleText } from './samples'
import { createService, type Focus, type Service } from './service'
import { ENABLED_SITES } from './release'
import { isProblemIdOf, isProgrammersLevel, isSite, type Site } from './sites'
import { findGit, isExecutableFile, isStandIn, nodeToolEnv, realpathOf } from './toolchain'
import { createWorkspaceFiles } from './workspace-files'

/** `gitPath`: where git is, or null; looked for again while it is not found. */
export type WorkerDeps = {
  exec: ExecFile; cliPath: () => string; gitPath: () => Promise<string | null>; runner: RunnerDeps
  isFile?: (path: string) => boolean; realpath?: (path: string) => string
  /** The sites followed; the build's own unless told. */
  sites?: readonly Site[]
}

const MAX_ROOT = 1024
type Obj = Record<string, unknown>
const isRoot = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= MAX_ROOT
// A file picked among several: a folder of the layout plus a title can pass 300 characters.
const isPath = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_ROOT
// A site that is not given is BOJ; the number follows the rule of its site. A site this build does not follow is
// refused by the service, which says so.
const siteOf = (o: Obj): Site | null => (o.site === undefined ? 'boj' : isSite(o.site) ? o.site : null)
const isIdOn = (site: Site | null, v: unknown): v is string => site !== null && typeof v === 'string' && isProblemIdOf(site, v)
const isTier = (v: unknown): v is TierChoice => v === 'unknown' || TIERS.some((t) => t === v)
const isLevelChoice = (v: unknown): v is LevelChoice => v === 'unknown' || isProgrammersLevel(v)
const branchName = (branch: string | null): string => (branch ?? '').replace(/^refs\/heads\//, '')

const BAD_INPUT: Failure = { ok: false, code: 'bad-input', message: '요청을 읽지 못했습니다.' }

async function focusOf(orca: OrcaWorkerApi): Promise<Focus | null> {
  const context = await orca.host.call('workspace.readContext', {})
  if (context === null) return null
  const { workspaces } = await orca.host.call('workspace.list', {})
  const rows = workspaces.filter((w) =>
    context.workspaceId !== undefined
      ? w.id === context.workspaceId
      : w.name === context.displayName && branchName(w.branch) === branchName(context.branch))
  const row = rows.length === 1 ? rows[0] : undefined
  // Files and programs are on this computer, so a workspace of another host is not one to work in.
  return row !== undefined && (row.hostId === 'local' || row.hostId === null) ? { workspaceId: row.id, root: row.path } : null
}

export function createWorkerModule(deps: WorkerDeps): { default(orca: OrcaWorkerApi): void; deactivate(): Promise<void> } {
  let service: Service | null = null
  let git: string | null = null
  const sites = deps.sites ?? ENABLED_SITES
  const isFile = deps.isFile ?? isExecutableFile
  const realpath = deps.realpath ?? realpathOf
  // Kept while it is there, like the tools; a /usr/bin stand-in (or a link to one) is looked for each time.
  const gitPath = async (): Promise<string | null> => (git !== null && isFile(git) && !isStandIn(git, realpath) ? git : (git = await deps.gitPath()))

  function activate(orca: OrcaWorkerApi): void {
    const s = createService({
      focus: () => focusOf(orca),
      files: createWorkspaceFiles(),
      committed: async (dir, id, site) => committedCodeExists(deps.exec, await gitPath(), dir, id, site),
      settings: { get: (key) => orca.settings.get(key) },
      platform: process.platform,
      cli: createOrcaCli(deps.cliPath(), deps.exec),
      runner: createRunner(deps.runner),
      store: { get: (key) => orca.storage.get(key), set: (key, value) => orca.storage.set(key, value) },
      openEditor: async (workspaceId, path) => void (await orca.host.call('editor.open', { workspaceId, path })),
      onRunUpdate: (view) => orca.panels.post('run.update', view),
      sites,
    })
    service = s

    // The input comes from a panel as any JSON; `check` answers null for what is not a request.
    const handle = <K extends keyof PluginRequests>(
      name: K, check: (o: Obj, signal: AbortSignal) => Promise<PluginRequests[K]['output']> | null,
    ): void => {
      const register = orca.panels.handle as unknown as (n: K, h: (raw: unknown, ctx: { signal: AbortSignal }) => Promise<unknown>) => void
      register.call(orca.panels, name, async (raw, ctx) => {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return BAD_INPUT
        return (await check(raw as Obj, ctx.signal)) ?? BAD_INPUT
      })
    }

    // A tier is BOJ's and a level is Programmers'.
    handle('solve.start', (o) => {
      const site = siteOf(o)
      const group = site === 'boj' ? o.level === undefined && (o.tier === undefined || isTier(o.tier)) : o.tier === undefined && (o.level === undefined || isLevelChoice(o.level))
      return site !== null && isRoot(o.root) && isIdOn(site, o.id) && group && (o.file === undefined || isPath(o.file))
        && (o.language === undefined || isLanguageId(o.language))
        ? s.solve(o.root, o.id, (o.tier as TierChoice | undefined) ?? null, o.file ?? null, o.language ?? null, site, (o.level as LevelChoice | undefined) ?? null)
        : null
    })
    handle('language.set', (o) => (isRoot(o.root) && isLanguageId(o.language) ? s.setLanguage(o.root, o.language) : null))
    handle('samples.fetch', (o) => {
      const site = siteOf(o)
      return site !== null && isRoot(o.root) && isIdOn(site, o.id) ? s.fetchSamples(o.root, o.id, site) : null
    })
    handle('samples.save', (o) => {
      const site = siteOf(o)
      return site !== null && isRoot(o.root) && isIdOn(site, o.id) && isSampleText(o.input) && isSampleText(o.output) ? s.pasteSample(o.root, o.id, o.input, o.output, site) : null
    })
    handle('run.start', (o, signal) => {
      const site = siteOf(o)
      return site !== null && isRoot(o.root) && isIdOn(site, o.id) && (o.file === undefined || isPath(o.file)) ? s.run(o.root, o.id, o.file ?? null, signal, site) : null
    })
    orca.panels.handle('tab.current', () => s.current())
    orca.panels.handle('run.stop', () => {
      s.stop()
      return { ok: true as const, value: null }
    })
    orca.commands.register('ps.run', () => s.runShortcut())
  }

  // Orca waits for this before it ends the worker, so the program and its folder are gone by then.
  async function deactivate(): Promise<void> {
    service?.stop()
    await service?.idle()
  }

  return { default: activate, deactivate }
}

const real = createWorkerModule({
  exec: nodeExecFile(),
  cliPath: () => resolveOrcaCliPath(process.env, existsSync),
  gitPath: () => findGit(nodeToolEnv(nodeSpawn())),
  runner: nodeRunnerDeps(),
})
export default real.default
export const deactivate = real.deactivate

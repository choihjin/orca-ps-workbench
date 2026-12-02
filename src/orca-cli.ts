import type { ExecFile } from './exec'
import type { Tab } from './tabs'

const CLI_TIMEOUT_MS = 15_000
const BUNDLED = '/Applications/Orca.app/Contents/Resources/bin/orca'

export class CliError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'CliError'
    this.code = code
  }
}

export function resolveOrcaCliPath(env: Record<string, string | undefined>, exists: (path: string) => boolean): string {
  const fromEnv = env.ORCA_CLI_COMMAND
  if (fromEnv && exists(fromEnv)) return fromEnv
  return exists(BUNDLED) ? BUNDLED : 'orca'
}

export type OrcaCli = {
  /** The browser tabs of the workspace at this path. */
  listTabs(root: string): Promise<Tab[]>
  /** Runs `expression` in the page, unless the page has moved from `expectUrl`. */
  evaluate(pageId: string, expectUrl: string, expression: string): Promise<string>
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const badReply = (): CliError => new CliError('cli_bad_reply', 'Orca CLI의 응답을 읽지 못했습니다.')

export function createOrcaCli(cliPath: string, exec: ExecFile): OrcaCli {
  async function call(args: readonly string[]): Promise<Obj> {
    let out: { code: number; stdout: string }
    try {
      out = await exec(cliPath, [...args, '--json'], { timeoutMs: CLI_TIMEOUT_MS })
    } catch (error) {
      throw new CliError('cli_exec_failed', error instanceof Error ? error.message : String(error))
    }
    if (out.code === 124) throw new CliError('cli_timeout', 'Orca CLI가 제시간에 답하지 않았습니다.')
    let reply: unknown
    try {
      reply = JSON.parse(out.stdout)
    } catch {
      throw badReply()
    }
    if (!isObj(reply)) throw badReply()
    if (reply.ok !== true) {
      const error = isObj(reply.error) ? reply.error : {}
      const code = typeof error.code === 'string' ? error.code : 'cli_error'
      throw new CliError(code, typeof error.message === 'string' ? error.message : code)
    }
    return isObj(reply.result) ? reply.result : {}
  }

  return {
    async listTabs(root) {
      const { tabs } = await call(['tab', 'list', '--worktree', `path:${root}`])
      if (!Array.isArray(tabs)) throw badReply()
      return (tabs as unknown[]).flatMap((row): Tab[] =>
        isObj(row) && typeof row.browserPageId === 'string' && typeof row.url === 'string'
          ? [{
              pageId: row.browserPageId, url: row.url, title: typeof row.title === 'string' ? row.title : '',
              loaded: row.loaded === true, active: row.active === true,
            }]
          : [])
    },
    async evaluate(pageId, expectUrl, expression) {
      const { result } = await call(['eval', '--page', pageId, '--expect-url', expectUrl, '--expression', expression])
      if (typeof result !== 'string') throw badReply()
      return result
    },
  }
}

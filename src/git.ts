import { type ExecFile, TIMED_OUT_CODE } from './exec'
import { languageOfPath } from './languages'
import { markerOf } from './layout'
import type { Site } from './sites'

const GIT_TIMEOUT_MS = 5_000

/**
 * Whether HEAD has code for this problem under `<dir>/백준` (`<dir>/프로그래머스` for Programmers), in
 * `<tier or level>/<id>. <title>/<file>`. false also when there is no git, no repository or no commit (no history to tell
 * from). null: git failed or took too long, so it cannot tell. Told by exit codes, not by messages, which git words in the
 * person's language.
 */
export async function committedCodeExists(exec: ExecFile, git: string | null, dir: string, id: string, site: Site = 'boj'): Promise<boolean | null> {
  const marker = markerOf(site)
  if (git === null) return false
  // A partial clone would fetch what it lacks from its remote: this asks the local history only.
  const run = (...args: string[]) => exec(git, ['-C', dir, ...args], { timeoutMs: GIT_TIMEOUT_MS, env: { GIT_NO_LAZY_FETCH: '1' } })
  try {
    const inside = await run('rev-parse', '--is-inside-work-tree')
    if (inside.code === TIMED_OUT_CODE) return null
    if (inside.code !== 0) return false
    const head = await run('rev-parse', '--verify', '-q', 'HEAD')
    if (head.code === TIMED_OUT_CODE) return null
    if (head.code !== 0) return false
    const out = await run('ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', marker)
    if (out.code !== 0) return null
    return out.stdout.split('\0').some((path) => {
      const [top, , folder, file, ...rest] = path.split('/')
      return top === marker && rest.length === 0 && folder?.startsWith(`${id}.`) === true && languageOfPath(file ?? '') !== null
    })
  } catch (error) {
    // Only a git that cannot be started is no git; output past the limit or a kill from outside is a failure.
    const code = (error as { code?: unknown } | null)?.code
    return code === 'ENOENT' || code === 'EACCES' ? false : null
  }
}

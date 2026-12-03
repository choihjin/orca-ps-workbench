import { execFile } from 'node:child_process'

export type ExecFile = (
  file: string, args: readonly string[], o: { timeoutMs: number; env?: Readonly<Record<string, string>> },
) => Promise<{ code: number; stdout: string; stderr: string }>

/** The exit code that stands for a command stopped at its time limit. */
export const TIMED_OUT_CODE = 124

/** Exit code 124 stands for a command stopped at its time limit; one that cannot start rejects. */
export function nodeExecFile(): ExecFile {
  return (file, args, { timeoutMs, env }) =>
    new Promise((resolve, reject) => {
      execFile(file, [...args], { timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', ...(env ? { env: { ...process.env, ...env } } : {}) }, (error, stdout, stderr) => {
        if (error === null) return resolve({ code: 0, stdout, stderr })
        if (error.killed === true) return resolve({ code: TIMED_OUT_CODE, stdout, stderr })
        if (typeof error.code === 'number') return resolve({ code: error.code, stdout, stderr })
        reject(error)
      })
    })
}

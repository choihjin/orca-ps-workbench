// The sites a problem can come from, told by the address of a tab alone (no page is read).
export type Site = 'boj' | 'programmers'
/** Programmers levels: Lv. 0 to Lv. 5. */
export type ProgrammersLevel = 0 | 1 | 2 | 3 | 4 | 5
export const isSite = (v: unknown): v is Site => v === 'boj' || v === 'programmers'
export const isProgrammersLevel = (v: unknown): v is ProgrammersLevel => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 5

const BOJ_HOSTS = new Set(['acmicpc.net', 'www.acmicpc.net'])
const PROGRAMMERS_HOSTS = new Set(['school.programmers.co.kr', 'programmers.co.kr'])
const ID_DIGITS: Record<Site, number> = { boj: 6, programmers: 7 }

export function isProblemIdOf(site: Site, id: string): boolean {
  return new RegExp(`^[0-9]{1,${ID_DIGITS[site]}}$`).test(id)
}

/** The site's own https address only: `host` has the port, and a user part is refused. */
function siteUrl(raw: string): URL | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  return url.protocol === 'https:' && url.username === '' && url.password === '' && (BOJ_HOSTS.has(url.host) || PROGRAMMERS_HOSTS.has(url.host)) ? url : null
}

/** The site of an address on BOJ or Programmers, problem page or not. */
export function hostSite(raw: string): Site | null {
  const url = siteUrl(raw)
  return url === null ? null : BOJ_HOSTS.has(url.host) ? 'boj' : 'programmers'
}

export function siteOfUrl(raw: string): { site: Site; id: string } | null {
  const url = siteUrl(raw)
  if (url === null) return null
  if (BOJ_HOSTS.has(url.host)) {
    const id = /^\/problem\/([0-9]+)\/?$/.exec(url.pathname)?.[1]
    return id !== undefined && isProblemIdOf('boj', id) ? { site: 'boj', id } : null
  }
  const id = /^\/learn\/courses\/30\/lessons\/([0-9]+)\/?$/.exec(url.pathname)?.[1]
  return id !== undefined && isProblemIdOf('programmers', id) ? { site: 'programmers', id } : null
}

/** A Programmers tab is titled "코딩테스트 연습 - <name> | 프로그래머스 스쿨" (checked on a real tab). */
export function titleOfProgrammers(tabTitle: string): string | null {
  const name = /^코딩테스트 연습 - (.*) \| 프로그래머스 스쿨$/.exec(tabTitle.trim())?.[1]?.trim() ?? ''
  return name === '' ? null : name
}

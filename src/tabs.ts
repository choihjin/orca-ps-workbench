import { hostSite, type Site, siteOfUrl, titleOfProgrammers } from './sites'

export type Tab = { pageId: string; url: string; title: string; loaded: boolean; active: boolean }

// A problem is a site and a number: BOJ 1000 and Programmers 1000 are two problems.
function problemOf(tab: Tab): { site: Site; id: string } | null {
  return siteOfUrl(tab.url)
}
const idOn = (tab: Tab, site: Site): string | null => {
  const p = problemOf(tab)
  return p !== null && p.site === site ? p.id : null
}

export function matchProblemTab(tabs: readonly Tab[], id: string, site: Site = 'boj'): Tab | null {
  const matches = tabs.filter((t) => t.loaded && idOn(t, site) === id)
  return matches.find((t) => t.active) ?? matches[0] ?? null
}

export function openProblemIds(tabs: readonly Tab[], site: Site = 'boj'): string[] {
  return [...new Set(tabs.flatMap((t) => idOn(t, site) ?? []))]
}

/** A last problem with no site is BOJ's (what an older version stored). */
export type Last = { site?: Site; id: string; title: string | null }
/** The last problem of each site, and the site seen last (it decides off both sites). */
export type Lasts = { boj: Last | null; programmers: Last | null; seen: Site | null }
export type Resolved =
  | { kind: 'problem'; site: Site; id: string; title: string | null; tab: Tab | null; from: 'active' | 'last-tab' | 'only' | 'last' }
  | { kind: 'several' }
  | { kind: 'none' }
/** The problem's name from a tab's title, when that title is of the problem the tab is at. */
export function titleOf(tab: Tab): string | null {
  const p = problemOf(tab)
  if (p === null) return null
  // A Programmers title has no number to match: it is taken as the tab's own (new files wait for a loaded tab).
  if (p.site === 'programmers') return titleOfProgrammers(tab.title)
  const m = /^(\d+)번:(.*)$/.exec(tab.title.trim())
  const name = m?.[2]?.trim() ?? ''
  return m !== null && m[1] === p.id && name !== '' ? name : null
}

// Which problem the person is on: the tab in front; on another page of a site (submit, status, a list) that site's last one,
// so that they can run again from there; else the last one's tab, the only one open, or the last one.
export function resolveProblem(tabs: readonly Tab[], given: Last | null | Lasts): Resolved {
  const lasts: Lasts = given !== null && 'seen' in given ? given : { boj: given, programmers: null, seen: null }
  const siteOf = (l: Last): Site => l.site ?? 'boj'
  const keyOf = (site: Site, id: string): string => `${site}:${id}`
  const open = [...new Set(tabs.flatMap((t) => { const p = problemOf(t); return p === null ? [] : [keyOf(p.site, p.id)] }))]
  const of = (site: Site, id: string, from: 'active' | 'last-tab' | 'only'): Resolved => {
    const own = tabs.filter((t) => idOn(t, site) === id)
    const tab = matchProblemTab(own, id, site) ?? own.find((t) => t.active) ?? own[0] ?? null
    const last = lasts[site]
    // A BOJ title carries its number, so any tab's will do. A Programmers title does not: once the chosen tab has loaded,
    // only its own counts, as another tab of the address may still show the page before.
    const titled = site === 'programmers' && tab !== null && tab.loaded ? [tab] : own
    const title = titled.map(titleOf).find((name) => name !== null) ?? (last?.id === id ? last.title : null)
    return { kind: 'problem', site, id, title, tab, from }
  }
  const back = (l: Last): Resolved => (open.includes(keyOf(siteOf(l), l.id)) ? of(siteOf(l), l.id, 'last-tab') : { kind: 'problem', site: siteOf(l), id: l.id, title: l.title, tab: null, from: 'last' })
  const front = tabs.find((t) => t.active && problemOf(t) !== null)
  if (front !== undefined) {
    const p = problemOf(front)!
    return of(p.site, p.id, 'active')
  }
  // On a site's other page: that site's last problem.
  const onSite = tabs.find((t) => t.active && hostSite(t.url) !== null)
  const onSiteLast = onSite === undefined ? null : lasts[hostSite(onSite.url)!]
  if (onSiteLast !== null) return back(onSiteLast)
  // On a site's page without a last problem there: that site's only open problem.
  const ofSite = onSite === undefined ? [] : open.filter((k) => k.startsWith(`${hostSite(onSite.url)}:`))
  if (ofSite.length === 1) {
    const [site, id] = ofSite[0]!.split(':') as [Site, string]
    return of(site, id, 'only')
  }
  const seen = lasts[lasts.seen ?? 'boj'] ?? lasts[lasts.seen === 'programmers' ? 'boj' : 'programmers']
  if (seen !== null && open.includes(keyOf(siteOf(seen), seen.id))) return of(siteOf(seen), seen.id, 'last-tab')
  if (open.length === 1 && onSite === undefined) {
    const [site, id] = open[0]!.split(':') as [Site, string]
    return of(site, id, 'only')
  }
  if (open.length === 1 && seen === null) {
    const [site, id] = open[0]!.split(':') as [Site, string]
    return of(site, id, 'only')
  }
  if (seen !== null) return back(seen)
  return { kind: open.length > 1 ? 'several' : 'none' }
}

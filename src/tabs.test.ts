import { assert, test } from 'orca/testing'
import { matchProblemTab, openProblemIds, resolveProblem, titleOf, type Tab } from './tabs'

const t = (url: string, o: Partial<Tab> = {}): Tab => ({ pageId: 'p', url, title: '', loaded: true, active: false, ...o })

test('finds the tab of the problem on either host', () => {
  assert.equal(matchProblemTab([t('https://acmicpc.net/problem/15649')], '15649')?.url, 'https://acmicpc.net/problem/15649')
  assert.ok(matchProblemTab([t('https://www.acmicpc.net/problem/15649/?x=1#a')], '15649'))
})

test('refuses other pages', () => {
  for (const u of [
    'https://www.acmicpc.net/submit/15649', 'https://www.acmicpc.net/problem/156490', 'http://acmicpc.net/problem/15649',
    'https://evil.net/problem/15649', 'https://acmicpc.net.evil.net/problem/15649', 'https://acmicpc.net@evil.net/problem/15649',
    'https://acmicpc.net:8443/problem/15649', 'about:blank', 'not a url',
  ]) assert.equal(matchProblemTab([t(u)], '15649'), null, u)
})

test('waits for a page that is still loading', () => {
  assert.equal(matchProblemTab([t('https://acmicpc.net/problem/15649', { loaded: false })], '15649'), null)
})

test('prefers the active tab', () => {
  const tabs = [t('https://acmicpc.net/problem/1'), t('https://acmicpc.net/problem/1', { active: true, pageId: 'q' })]
  assert.equal(matchProblemTab(tabs, '1')?.pageId, 'q')
})

test('lists the open problems', () => {
  assert.deepEqual(openProblemIds([t('https://acmicpc.net/problem/1'), t('https://www.acmicpc.net/problem/1'), t('https://acmicpc.net/submit/2'), t('https://example.com/')]), ['1'])
})

// --- which problem the person is on
const problem = (id: string, o: Partial<Tab> = {}) => t(`https://acmicpc.net/problem/${id}`, { pageId: `p${id}`, title: `${id}번: 문제 ${id}`, ...o })
const other = (path: string, o: Partial<Tab> = {}) => t(`https://acmicpc.net/${path}`, { title: 'x', ...o })
const last = (id: string) => ({ id, title: `문제 ${id}` })
const at = (r: ReturnType<typeof resolveProblem>) => (r.kind === 'problem' ? [r.id, r.title, r.from, r.tab?.pageId ?? null] : r.kind)

test('the tab in front is the problem', () => {
  assert.deepEqual(at(resolveProblem([problem('1'), problem('2', { active: true })], last('1'))), ['2', '문제 2', 'active', 'p2'])
})

test('else the tab of the last problem', () => {
  assert.deepEqual(at(resolveProblem([problem('1'), problem('2'), other('status', { active: true })], last('2'))), ['2', '문제 2', 'last-tab', 'p2'])
})

test('else the only problem tab', () => {
  const elsewhere = t('https://solved.ac/', { active: true })
  assert.deepEqual(at(resolveProblem([problem('1'), elsewhere], last('9'))), ['1', '문제 1', 'only', 'p1'])
  assert.deepEqual(at(resolveProblem([problem('1')], null)), ['1', '문제 1', 'only', 'p1'])
})

test('resolveProblem falls back to the last problem', () => {
  assert.deepEqual(at(resolveProblem([other('submit/1', { active: true })], last('1'))), ['1', '문제 1', 'last', null])
  assert.deepEqual(at(resolveProblem([], last('1'))), ['1', '문제 1', 'last', null])
})

test('several problem tabs and no last one need a choice', () => {
  assert.deepEqual(at(resolveProblem([problem('1'), problem('2')], null)), 'several')
})

test('several problem tabs with a last one keep it', () => {
  assert.deepEqual(at(resolveProblem([problem('1'), problem('2')], last('9'))), ['9', '문제 9', 'last', null])
})

test('no problem anywhere', () => {
  assert.equal(at(resolveProblem([other('status')], null)), 'none')
  assert.equal(at(resolveProblem([], null)), 'none')
})

test('two tabs of one problem are one problem', () => {
  const tabs = [problem('1', { pageId: 'a', loaded: false }), problem('1', { pageId: 'b' })]
  assert.deepEqual(at(resolveProblem(tabs, null)), ['1', '문제 1', 'only', 'b'])
})

test('a tab that is loading is still the problem in front', () => {
  assert.deepEqual(at(resolveProblem([problem('1', { active: true, loaded: false })], null)), ['1', '문제 1', 'active', 'p1'])
})

test('a title counts only for the number of its address', () => {
  assert.equal(titleOf(problem('15649', { title: '15649번: N과 M (1)' })), 'N과 M (1)')
  assert.equal(titleOf(problem('15649', { title: ' 15649번:   N과 M (1)  ' })), 'N과 M (1)')
  for (const title of ['', '1번: 다른 문제', '15649', 'acmicpc.net', '15649번: ', '15649번:   ']) assert.equal(titleOf(problem('15649', { title })), null, title)
})

test('the last title is kept when the tab has none yet', () => {
  assert.deepEqual(at(resolveProblem([problem('1', { active: true, title: 'acmicpc.net' })], last('1'))), ['1', '문제 1', 'active', 'p1'])
  assert.deepEqual(at(resolveProblem([problem('1', { active: true, title: 'acmicpc.net' })], last('2'))), ['1', null, 'active', 'p1'])
})

test('a page of the judge in front keeps the last problem, whatever else is open', () => {
  for (const path of ['submit/1', 'status?problem_id=1', 'problemset']) {
    assert.deepEqual(at(resolveProblem([other(path, { active: true }), problem('2')], last('1'))), ['1', '문제 1', 'last', null], path)
  }
  assert.deepEqual(at(resolveProblem([other('status', { active: true }), problem('2')], null)), ['2', '문제 2', 'only', 'p2'])
})

// --- sites
const pg = (id: string, o: Partial<Tab> = {}): Tab => t(`https://school.programmers.co.kr/learn/courses/30/lessons/${id}`, { pageId: `g${id}`, title: `코딩테스트 연습 - 문제 ${id} | 프로그래머스 스쿨`, ...o })

test('a Programmers tab in front is a Programmers problem', () => {
  const r = resolveProblem([t('https://acmicpc.net/problem/1', { title: '1번: A' }), pg('468381', { active: true })], null)
  assert.ok(r.kind === 'problem' && r.site === 'programmers' && r.id === '468381' && r.title === '문제 468381' && r.tab?.pageId === 'g468381')
})

test('tabs of each site are found by their own numbers', () => {
  const tabs = [t('https://acmicpc.net/problem/1000'), pg('1000')]
  assert.equal(matchProblemTab(tabs, '1000')?.url, 'https://acmicpc.net/problem/1000')
  assert.equal(matchProblemTab(tabs, '1000', 'programmers')?.pageId, 'g1000')
  assert.deepEqual([openProblemIds(tabs), openProblemIds(tabs, 'programmers')], [['1000'], ['1000']])
})

test('each site keeps its last problem, and the one seen last is used off both sites', () => {
  const lasts = { boj: { site: 'boj' as const, id: '1', title: 'A' }, programmers: { site: 'programmers' as const, id: '42748', title: 'K번째수' }, seen: 'programmers' as const }
  const status = t('https://acmicpc.net/status', { active: true })
  const onBoj = resolveProblem([status], lasts)
  assert.ok(onBoj.kind === 'problem' && onBoj.site === 'boj' && onBoj.id === '1')
  const pgList = t('https://school.programmers.co.kr/learn/challenges', { active: true })
  const onPg = resolveProblem([pgList], lasts)
  assert.ok(onPg.kind === 'problem' && onPg.site === 'programmers' && onPg.id === '42748')
  const away = resolveProblem([t('https://example.com/', { active: true })], lasts)
  assert.ok(away.kind === 'problem' && away.site === 'programmers' && away.id === '42748')
})

test('an old last problem without a site is a BOJ one', () => {
  const r = resolveProblem([], { id: '1', title: 'A' })
  assert.ok(r.kind === 'problem' && r.site === 'boj')
})

test('the title is the chosen tab\'s once it has loaded', () => {
  const old = pg('1', { active: false, loaded: false, title: '코딩테스트 연습 - 옛 제목 | 프로그래머스 스쿨' })
  const now = pg('1', { title: '코딩테스트 연습 - 새 제목 | 프로그래머스 스쿨' })
  const r = resolveProblem([old, now], null)
  assert.ok(r.kind === 'problem' && r.title === '새 제목', JSON.stringify(r))
})

test('on a site\'s page without its last problem, the only open problem of that site', () => {
  const list = t('https://school.programmers.co.kr/learn/challenges', { title: '코딩테스트 연습 | 프로그래머스 스쿨', active: true })
  const r = resolveProblem([list, pg('42748', { active: false })], { boj: { site: 'boj', id: '1000', title: 'A+B' }, programmers: null, seen: 'boj' })
  assert.ok(r.kind === 'problem' && r.site === 'programmers' && r.id === '42748', JSON.stringify(r))
})

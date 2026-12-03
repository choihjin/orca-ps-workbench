// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom, Badge, Box, Button, Callout, Code, CodeView, EmptyState, Grid, Heading, IconButton, Image, on, plugin, Progress, read, RelativeTime, Row,
  Select, Separator, set, Skeleton, Spinner, Stack, Text, Textarea, Toolbar, type PanelContext, type Tone,
} from 'orca'
import { LANGUAGES } from './languages'
import { ENABLED_SITES } from './release'
import type { Failure, LanguageId, LevelChoice, PanelView, ProblemView, Result, RunView, SampleResultView, SampleView, Site, SourceView, TierChoice } from './protocol'
import { levelName, markOf } from './tier'

const POLL_MS = 5_000
const RUN_TIMEOUT_MS = 110_000
// Calls of the Orca CLI and one of git, each with its own limit in the worker.
const PAGE_TIMEOUT_MS = 60_000
const TIER_OPTIONS = [
  ...['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ruby'].map((t) => ({ value: t, label: t })),
  { value: 'unknown', label: '모름 (복습 폴더에 만들기)' },
]
const LEVEL_OPTIONS = [
  ...[0, 1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `Lv. ${n}` })),
  { value: 'unknown', label: '모름 (복습 폴더에 만들기)' },
]
const LANGUAGE_OPTIONS = LANGUAGES.map((l) => ({ value: l.id, label: l.label }))
// Programmers runs solutions in these; C is not one of them.
const PROGRAMMERS_OPTIONS = LANGUAGE_OPTIONS.filter((o) => o.value !== 'c')
// A remembered C is shown and made as C++ on Programmers, and stays remembered.
const languageOn = (site: Site, language: LanguageId): LanguageId => (site === 'programmers' && language === 'c' ? 'cpp' : language)
const PG_EXAMPLE = '예: 인자 [1, 5, 2], [[2, 5, 3]] · 결과 [5, 6, 3]. 예제 표의 한 줄을 통째로 붙여 넣어도 됩니다.'
const STACK_HINT = '깊은 재귀라면 로컬 스택(8MB) 한도 때문일 수 있습니다.'
const STATUS: Record<SampleResultView['status'], { label: string; tone: Tone }> = {
  pass: { label: '통과', tone: 'success' },
  diff: { label: '다름', tone: 'warning' },
  timeout: { label: '시간 초과', tone: 'danger' },
  runtime: { label: '런타임 오류', tone: 'danger' },
  'output-limit': { label: '출력 초과', tone: 'danger' },
  skipped: { label: '실행 안 함', tone: 'neutral' },
  'not-run': { label: '시간 부족', tone: 'danger' },
}
const HINTS: Record<NonNullable<PanelView['hint']>, string> = {
  none: `${ENABLED_SITES.map((s) => (s === 'boj' ? '백준' : '프로그래머스')).join('이나 ')} 문제 탭을 여세요`,
  several: '보려는 문제 탭을 앞으로 두세요',
  cli: '탭을 확인하지 못했습니다',
}

type Note = { tone: Tone; text: string }
/** What the person picked for one problem; it does not follow them to the next. `askTier`: the tier (BOJ) or level (Programmers) is asked. */
type Picks = { of: string; askTier: boolean; tier: TierChoice | null; level: LevelChoice | null; file: string | null }

const view = atom<PanelView | null>(null)
const problem = atom<Failure | null>(null)
/** `of` is the problem it is about (see `keyOf`); null: about none, so it is shown on any. */
const note = atom<(Note & { of: string | null }) | null>(null)
const working = atom(false)
const run = atom<RunView | null>(null)
const picks = atom<Picks | null>(null)
/** The problem a sample is being added to by hand. */
const adding = atom<string | null>(null)
const addInput = atom('')
const addOutput = atom('')

// A problem is its workspace, site and number: the same number on the other site is another problem.
const keyOf = (root: string, site: Site, id: string): string => `${root}\n${site}\n${id}`
const NO_PICKS = (of: string): Picks => ({ of, askTier: false, tier: null, level: null, file: null })
const picksOf = (of: string): Picks => {
  const p = read(picks)
  return p?.of === of ? p : NO_PICKS(of)
}

const DETAIL_PREFIX: Partial<Record<Failure['code'], string>> = { conflict: '저장된 곳: ' }
function noteOf(f: Failure): Note {
  return { tone: 'danger', text: f.detail ? `${f.message} ${DETAIL_PREFIX[f.code] ?? ''}${f.detail}` : f.message }
}
function rejected(error: unknown): Failure {
  return { ok: false, code: 'failed', message: `플러그인이 응답하지 않았습니다. (${error instanceof Error ? error.message : String(error)})` }
}
async function answer<T>(request: Promise<Result<T>>): Promise<Result<T>> {
  return request.catch(rejected)
}

// Answers are applied in the order they were asked for: whatever is asked or pressed later drops the ones still out.
let asked = 0
let loading = false
async function load(): Promise<void> {
  const mine = (asked += 1)
  loading = true
  const r = await answer(plugin.request('tab.current'))
  if (mine !== asked) return
  loading = false
  set(problem, r.ok ? null : r)
  if (r.ok) apply(r.value)
}
function apply(v: PanelView): void {
  const before = read(view)
  const same = before?.root === v.root && before.problem?.site === v.problem?.site && before.problem?.id === v.problem?.id
  set(view, v)
  if (!same) giveUpAdding()
  if (v.run !== null) told(v.run)
  // The worker knows of no run: one shown as going on has ended unheard, unless this panel is still starting it.
  else if (starting === 0 && read(run)?.running) set(run, null)
}
// Of two sayings about a run the later holds, in whatever order they come.
function told(next: RunView): void {
  const now = read(run)
  if (now === null || next.at >= now.at) set(run, next)
}
let starting = 0
function giveUpAdding(): void {
  set(adding, null)
  set(addInput, '')
  set(addOutput, '')
}

let acting = false
/** A workspace change heard during a press: read once the press is over, so its answer is not dropped. */
let readAfterPress = false
type Done = { note: Note | null; view?: PanelView }
// One press at a time. What it answers is for the problem it was pressed on.
// `keepNote`: what is said under the problem stays (picking a language says nothing new).
async function act(root: string, site: Site, id: string, work: () => Promise<Done | Failure>, keepNote = false): Promise<void> {
  if (acting) return
  acting = true
  const mine = (asked += 1)
  loading = false
  set(working, true)
  if (!keepNote) set(note, null)
  try {
    const out = await work()
    const still = mine === asked
    if ('ok' in out) await refuse(root, site, id, out, still)
    else {
      if (out.view && still) apply(out.view)
      if (out.note) set(note, { ...out.note, of: keyOf(root, site, id) })
    }
  } finally {
    acting = false
    set(working, false)
    if (readAfterPress) {
      readAfterPress = false
      void load()
    }
  }
}
async function refuse(root: string, site: Site, id: string, f: Failure, still: boolean): Promise<void> {
  const elsewhere = f.code === 'moved' || f.code === 'problem-changed'
  if (elsewhere && still) await load()
  set(note, { ...noteOf(f), of: elsewhere ? null : keyOf(root, site, id) })
}

// `language`: the one the large [풀기] shows; opening a file that is there sends none.
const solve = (root: string, site: Site, id: string, source: SourceView, language: LanguageId | null): Promise<void> => act(root, site, id, async () => {
  const p = picksOf(keyOf(root, site, id))
  const asked = source.needsTier && p.askTier
  // A tier is BOJ's, a level Programmers'.
  const group = !asked ? {} : site === 'boj' ? (p.tier ? { tier: p.tier } : {}) : p.level !== null ? { level: p.level } : {}
  const file = source.choices.length > 0 ? p.file : null
  const input = { root, site, id, ...group, ...(file ? { file } : {}), ...(language ? { language } : {}) }
  const r = await answer(plugin.request('solve.start', input, { timeoutMs: PAGE_TIMEOUT_MS }))
  if (!r.ok) {
    if (r.code === 'tier-required' || r.code === 'level-required') set(picks, { ...p, askTier: true })
    return r
  }
  if (!r.value.opened) return { note: { tone: 'warning', text: `Orca가 파일을 열지 못했습니다. 직접 여세요: ${r.value.path}` }, view: r.value.view }
  return { note: { tone: 'success', text: `${r.value.created ? '파일을 만들었습니다' : '파일을 열었습니다'}: ${r.value.path}` }, view: r.value.view }
})

const chooseLanguage = (root: string, site: Site, id: string, language: LanguageId): Promise<void> => act(root, site, id, async () => {
  const r = await answer(plugin.request('language.set', { root, language }))
  if (!r.ok) return r
  // A file picked among the folders is named in the old language; it is none of the new choices.
  const p = picksOf(keyOf(root, site, id))
  if (p.file !== null && !(r.value.source?.choices ?? []).includes(p.file)) set(picks, { ...p, file: null })
  return { note: null, view: r.value }
}, true)

// BOJ only: Programmers samples are put in by hand.
const fetchSamples = (root: string, id: string): Promise<void> => act(root, 'boj', id, async () => {
  const r = await answer(plugin.request('samples.fetch', { root, site: 'boj', id }, { timeoutMs: PAGE_TIMEOUT_MS }))
  if (!r.ok) return r
  const { saved, same } = r.value
  const text = saved.length === 0 ? `예제 ${Math.ceil(same.length / 2)}개가 이미 저장돼 있습니다.` : `예제 ${Math.ceil(saved.length / 2)}개를 저장했습니다.`
  return { note: { tone: saved.length === 0 ? 'neutral' : 'success', text }, view: r.value.view }
})

const addSample = (root: string, site: Site, id: string): Promise<void> => act(root, site, id, async () => {
  const r = await answer(plugin.request('samples.save', { root, site, id, input: read(addInput), output: read(addOutput) }))
  if (!r.ok) return r
  if (read(adding) === keyOf(root, site, id)) giveUpAdding()
  return { note: null, view: r.value.view }
})

async function start(root: string, site: Site, id: string, source: SourceView): Promise<void> {
  asked += 1
  loading = false
  set(note, null)
  const file = source.choices.length > 0 ? picksOf(keyOf(root, site, id)).file : null
  const before = read(run)
  const began: RunView = { at: Date.now(), root, site, id, path: null, savedAt: null, running: true, results: [] }
  set(run, began)
  starting += 1
  const r = await answer(plugin.request('run.start', { root, site, id, ...(file ? { file } : {}) }, { timeoutMs: RUN_TIMEOUT_MS }))
  starting -= 1
  asked += 1
  loading = false
  if (r.ok) told(r.value)
  else if (r.code === 'compile' || r.code === 'no-compiler') {
    // The run itself says this too, unless that saying was lost.
    if (read(run)?.message === undefined) set(run, { ...began, at: Date.now(), running: false, message: r.message, ...(r.detail ? { detail: r.detail } : {}) })
  } else {
    // Refused before it ran, or stopped: what was there stays, and the worker says what is going on now.
    if (read(run) === began) set(run, before?.running ? null : before)
    if (read(run)?.message !== r.message) await refuse(root, site, id, r, true)
  }
  if (r.ok || (r.code !== 'moved' && r.code !== 'problem-changed')) await load()
}
async function stop(): Promise<void> {
  await answer(plugin.request('run.stop'))
  if (starting === 0) await load()
}

/** Runs once before the first render; what it pushes to `subscriptions` ends with the panel. */
export function setup(ctx: PanelContext): void {
  let workspace: string | null | undefined
  ctx.subscriptions.push(plugin.on('run.update', told))
  ctx.subscriptions.push(on('workspace.changed', ({ context }) => {
    const next = context === null ? null : (context.workspaceId ?? `${context.displayName}\n${context.branch}`)
    if (next === workspace) return
    workspace = next
    set(note, null)
    set(picks, null)
    if (acting) readAfterPress = true
    else if (read(ctx.visible)) void load()
    else {
      // Read when it is seen again; what it showed was of the workspace left.
      asked += 1
      loading = false
      set(view, null)
    }
  }))
  // Reads the list of tabs, never a page, so that the panel follows the tab in front.
  const poll = setInterval(() => {
    if (read(ctx.visible) && !acting && !loading) void load()
  }, POLL_MS)
  ctx.subscriptions.push({ dispose: () => clearInterval(poll) })
  void load()
}

function Head({ p, source }: { p: ProblemView; source: SourceView | null }) {
  // BOJ: the tier and its mark. Programmers: the site, and the level once picked.
  const tier = p.site === 'boj' ? levelName(p.level) : `프로그래머스${p.level === null ? '' : ` · Lv. ${p.level}`}`
  const mark = p.site === 'boj' ? markOf(p.level) : null
  return (
    <Stack gap="xs">
      <Row justify="between" align="center">
        <Row gap="sm" align="center">
          {mark === null ? null : <Image src={mark} alt="" size="xs" />}
          <Stack gap="none">
            <Heading level={2}>{p.title === null ? `${p.id}번` : `${p.id} ${p.title}`}</Heading>
            {tier === null ? null : <Text size="xs" muted>{tier}</Text>}
          </Stack>
        </Row>
        <IconButton icon="refresh" label="다시 확인" size="sm" disabled={read(working)} onPress={load} />
      </Row>
      <Row gap="xs" align="center">
        <Box grow minWidth={0}>
          <Text size="xs" muted truncate>{source?.path ? shortPath(source.path) : source?.needsTier ? '새 문제' : '파일 없음'}</Text>
        </Box>
        {source?.savedAt ? <Box shrink={false}><Row gap="xs"><RelativeTime at={source.savedAt} muted /><Text size="xs" muted>저장</Text></Row></Box> : null}
      </Row>
    </Stack>
  )
}

// The folders between the first and the file say little at this width.
const shortPath = (path: string): string => {
  const parts = path.split('/')
  return parts.length > 2 ? `${parts[0]}/…/${parts[parts.length - 1]}` : path
}

type Next = 'solve' | 'fetch' | 'add' | 'run'
const nextOf = (site: Site, source: SourceView, samples: readonly SampleView[]): Next =>
  (!source.exists ? 'solve' : samples.length > 0 ? 'run' : site === 'boj' ? 'fetch' : 'add')

function Actions({ v, site, id, source, next }: { v: PanelView; site: Site; id: string; source: SourceView; next: Next }) {
  const { root } = v
  const key = keyOf(root, site, id)
  const busy = read(working)
  const p = picksOf(key)
  const ready = source.choices.length === 0 || source.path !== null || p.file !== null
  const going = read(run)
  if (going?.running) {
    const elsewhere = going.root !== root ? `다른 작업 공간에서 ${going.id}번 예제 실행 중` : going.id !== id || going.site !== site ? `${going.id}번 예제 실행 중` : null
    return (
      <Stack gap="xs" align="stretch">
        {elsewhere === null ? null : <Text size="sm" weight="medium">{elsewhere}</Text>}
        <Button variant="solid" tone="danger" icon="stop" onPress={stop}>중지</Button>
      </Stack>
    )
  }
  return (
    <Row gap="xs" justify="between">
      <Box grow>
        <Stack align="stretch">
          {/* A remembered C makes C++ on Programmers without changing what is remembered, so none is sent. */}
          {next === 'solve' ? <Button variant="solid" tone="accent" icon="edit" disabled={busy || !ready} onPress={() => solve(root, site, id, source, languageOn(site, v.language) === v.language ? v.language : null)}>풀기</Button> : null}
          {next === 'fetch' ? <Button variant="solid" tone="accent" icon="download" disabled={busy} onPress={() => fetchSamples(root, id)}>예제 가져오기</Button> : null}
          {next === 'add' ? <Button variant="solid" tone="accent" icon="add" disabled={busy} onPress={() => set(adding, key)}>예제 추가</Button> : null}
          {next === 'run' ? <Button variant="solid" tone="accent" icon="play" tooltip="저장된 파일로 실행 (⌥⌘Enter)" disabled={busy} onPress={() => start(root, site, id, source)}>실행</Button> : null}
        </Stack>
      </Box>
      <Toolbar label="문제 동작" gap="xs">
        {next === 'solve' ? null : <IconButton icon="edit" label="풀이 파일 열기" tooltip={source.path ?? undefined} disabled={busy} onPress={() => solve(root, site, id, source, null)} />}
        {next === 'run' && site === 'boj' ? <IconButton icon="download" label="예제 다시 가져오기" disabled={busy} onPress={() => fetchSamples(root, id)} /> : null}
        {next === 'add' ? null : <IconButton icon="add" label="예제 직접 추가" disabled={busy} onPress={() => (read(adding) === key ? giveUpAdding() : set(adding, key))} />}
      </Toolbar>
    </Row>
  )
}

function Choices({ v, site, id, source, next }: { v: PanelView; site: Site; id: string; source: SourceView; next: Next }) {
  const p = picksOf(keyOf(v.root, site, id))
  return (
    <>
      {next === 'solve' && source.makesFile && !read(run)?.running
        ? (
            <Select
              label="언어" value={languageOn(site, v.language)} options={site === 'boj' ? LANGUAGE_OPTIONS : PROGRAMMERS_OPTIONS} disabled={read(working)}
              onChange={(language) => chooseLanguage(v.root, site, id, language as LanguageId)}
            />
          )
        : null}
      {p.askTier && source.needsTier && site === 'boj'
        ? <Select label="등급" value={p.tier ?? undefined} placeholder="등급을 고르세요" options={TIER_OPTIONS} onChange={(tier) => set(picks, { ...p, tier: tier as TierChoice })} />
        : null}
      {p.askTier && source.needsTier && site === 'programmers'
        ? (
            <Select
              label="레벨" value={p.level === null ? undefined : String(p.level)} placeholder="레벨을 고르세요" options={LEVEL_OPTIONS}
              onChange={(level) => set(picks, { ...p, level: level === 'unknown' ? 'unknown' : (Number(level) as LevelChoice) })}
            />
          )
        : null}
      {source.choices.length > 0
        ? <Select label="풀이 파일" value={p.file ?? source.path ?? ''} placeholder="파일을 고르세요" options={source.choices.map((c) => ({ value: c, label: c }))} onChange={(file) => set(picks, { ...p, file })} />
        : null}
    </>
  )
}

function AddSample({ root, site, id }: { root: string; site: Site; id: string }) {
  if (read(adding) !== keyOf(root, site, id)) return null
  const pg = site === 'programmers'
  return (
    <Box padding="sm" border radius="md">
      <Stack gap="sm">
        {/* A table row pasted whole into the arguments, with no result, is split by the worker when it is saved. */}
        <Textarea label={pg ? '인자' : '입력'} rows={2} value={read(addInput)} onChange={(t) => set(addInput, t)} />
        <Textarea label={pg ? '결과' : '출력'} rows={2} value={read(addOutput)} onChange={(t) => set(addOutput, t)} />
        {pg ? <Text size="xs" muted>{PG_EXAMPLE}</Text> : null}
        <Text size="xs" muted>{pg ? '결과를 비우면 비교하지 않습니다.' : '출력을 비우면 비교하지 않습니다.'}</Text>
        <Row gap="xs">
          <Button size="sm" disabled={read(working) || (read(addInput) === '' && read(addOutput) === '')} onPress={() => addSample(root, site, id)}>저장</Button>
          <Button size="sm" variant="ghost" onPress={giveUpAdding}>취소</Button>
        </Row>
      </Stack>
    </Box>
  )
}

const sampleName = (name: string): string => (name.startsWith('u') ? `내 예제 ${name.slice(1)}` : `예제 ${name}`)

function SampleRow({ site, sample, result, waiting }: { site: Site; sample: SampleView; result: SampleResultView | undefined; waiting: boolean }) {
  const name = <Text size="sm">{sampleName(sample.name)}</Text>
  const noOutput = sample.hasOutput ? null : <Text size="xs" muted>{site === 'boj' ? '기대 출력 없음' : '기대 결과 없음'}</Text>
  // Before a run there is nothing to say about a sample but its name.
  if (result === undefined) {
    return <Row justify="between" align="center">{name}<Row gap="xs">{noOutput}{waiting ? <Badge>대기</Badge> : null}</Row></Row>
  }
  const { label, tone } = STATUS[result.status]
  const ended = result.signal ? `신호 ${result.signal}` : `종료 코드 ${result.exitCode}`
  return (
    <Box padding="sm" border radius="md" background={result.status === 'diff' ? 'warning' : 'none'}>
      <Stack gap="xs">
        <Row justify="between">
          {name}
          <Row gap="xs">
            {noOutput}
            {result.status === 'diff' && result.line !== undefined ? <Text size="xs" muted>{`${result.line}번째 줄`}</Text> : null}
            {result.status === 'runtime' ? <Text size="xs" muted>{ended}</Text> : null}
            <Badge tone={tone}>{label}</Badge>
          </Row>
        </Row>
        {result.status === 'diff'
          ? (
              <Grid columns={2} gap="xs">
                <Box minWidth={0}><Stack gap="xs"><Text size="xs" muted>기대</Text><CodeView code={result.expected ?? ''} wrap maxHeight="sm" /></Stack></Box>
                <Box minWidth={0}><Stack gap="xs"><Text size="xs" muted>실제</Text><CodeView code={result.actual ?? ''} wrap maxHeight="sm" /></Stack></Box>
              </Grid>
            )
          : null}
        {result.output ? <CodeView label="출력" code={result.output} maxHeight="sm" wrap /> : null}
        {result.stderr !== '' ? <CodeView label="표준 오류" code={result.stderr} maxHeight="sm" wrap /> : null}
      </Stack>
    </Box>
  )
}

// The file the panel is about: the one picked here, else the one the worker named.
const shownFile = (v: PanelView, site: Site, id: string): string | null => picksOf(keyOf(v.root, site, id)).file ?? v.source?.path ?? null
// A run is this problem's when its workspace, site and number are all this one's.
const runOf = (v: PanelView, site: Site, id: string): RunView | null => {
  const r = read(run)
  return r !== null && r.root === v.root && r.site === site && r.id === id ? r : null
}

function Samples({ v, site, id }: { v: PanelView; site: Site; id: string }) {
  const mine = runOf(v, site, id)
  if (v.samples.length === 0 && mine === null) return null
  // Results are of the file they ran: those of another one are not this one's.
  const file = shownFile(v, site, id)
  const other = mine !== null && mine.path !== null && file !== null && file !== mine.path ? mine.path : null
  const results = mine === null || other !== null ? [] : mine.results
  const ran = results.filter((x) => x.status !== 'skipped' && x.status !== 'not-run')
  const notRun = results.filter((x) => x.status === 'not-run').length
  const passed = ran.filter((x) => x.status === 'pass').length
  const running = mine?.running === true
  const older = mine !== null && other === null && mine.savedAt !== null && v.source?.savedAt != null && v.source.savedAt > mine.savedAt
  const count = running ? null : ran.length === 0 ? `저장된 예제 ${v.samples.length}개` : notRun > 0 ? `실행 ${ran.length}개 중 ${passed}개 통과` : `${passed} / ${ran.length} 통과`
  return (
    <>
      <Separator />
      <Stack gap="sm">
        {older ? <Text size="xs" tone="warning">파일이 바뀌었습니다. 다시 실행하세요.</Text> : null}
        <Row justify="between" align="center">
          <Text size="sm" weight="semibold">예제</Text>
          {running ? <Row gap="xs" align="center"><Spinner label="실행 중" labelHidden /><Text size="xs" muted>실행 중…</Text></Row> : <Text size="xs" muted>{count}</Text>}
        </Row>
        {notRun > 0 && !running ? <Text size="xs" tone="warning">{`시간 부족으로 미실행 ${notRun}개`}</Text> : null}
        {ran.length > 0 && notRun === 0 && !running ? <Progress label="통과한 예제" labelHidden value={Math.round((passed / ran.length) * 100)} /> : null}
        {mine !== null && other === null && mine.savedAt !== null && !running && results.length > 0
          ? <Row gap="xs"><Text size="xs" muted>실행한 파일 ·</Text><RelativeTime at={mine.savedAt} muted /><Text size="xs" muted>저장본</Text></Row>
          : null}
        {other === null ? null : <Text size="xs" muted>{`마지막 실행은 ${shortPath(other)}입니다.`}</Text>}
        <Stack gap="xs">
          {v.samples.map((s) => <SampleRow key={s.name} site={site} sample={s} result={results.find((x) => x.name === s.name)} waiting={running} />)}
        </Stack>
        {results.some((x) => x.status === 'diff') ? <Text size="xs" muted>답이 여럿인 문제는 다름이어도 맞을 수 있습니다.</Text> : null}
        {results.some((x) => x.signal === 'SIGSEGV') ? <Text size="xs" muted>{STACK_HINT}</Text> : null}
      </Stack>
    </>
  )
}

// Why the last run of this problem ended without results, however it was started.
function Failed({ v, site, id }: { v: PanelView; site: Site; id: string }) {
  const r = runOf(v, site, id)
  if (r === null || r.running || r.message === undefined) return null
  // A compile error of another file is not this one's.
  const file = shownFile(v, site, id)
  if (r.path !== null && file !== null && r.path !== file) return null
  return (
    <>
      <Callout tone="danger">{r.message}</Callout>
      {r.detail ? <CodeView label="컴파일러 출력" code={r.detail} maxHeight="md" wrap /> : null}
    </>
  )
}

function Problem({ v, p }: { v: PanelView; p: ProblemView }) {
  const { root, source } = v
  const { site } = p
  const key = keyOf(root, site, p.id)
  const shown = read(note)
  const n = shown !== null && (shown.of === null || shown.of === key) ? shown : null
  return (
    <Stack gap="md">
      <Head p={p} source={source} />
      {v.hint === 'cli' ? <Callout tone="warning">{`${HINTS.cli}. 마지막 문제를 보여 줍니다. (${v.reason})`}</Callout> : null}
      {v.layoutIssue !== null ? <Callout tone="danger">{v.layoutIssue}</Callout> : null}
      {v.issue !== null ? <Callout tone="danger">{v.issue}</Callout> : null}
      {v.issue === null && v.layoutIssue === null && source === null ? <Callout tone="danger">git 기록을 읽지 못해 어떤 파일인지 정할 수 없습니다.</Callout> : null}
      {source === null || v.issue !== null ? null : <Choices v={v} site={site} id={p.id} source={source} next={nextOf(site, source, v.samples)} />}
      {source === null || v.issue !== null ? null : <Actions v={v} site={site} id={p.id} source={source} next={nextOf(site, source, v.samples)} />}
      {n === null ? null : n.tone === 'success' || n.tone === 'neutral' ? <Text size="xs" tone={n.tone === 'success' ? 'success' : undefined} muted={n.tone === 'neutral'}>{n.text}</Text> : <Callout tone={n.tone}>{n.text}</Callout>}
      <Failed v={v} site={site} id={p.id} />
      <AddSample root={root} site={site} id={p.id} />
      <Samples v={v} site={site} id={p.id} />
    </Stack>
  )
}

const ABOUT = '풀이를 이 컴퓨터에서 컴파일하고 실행합니다. 사이트에 제출하지 않습니다.'

function Nothing({ title, description, icon }: { title: string; description: string; icon: 'globe' | 'folder' }) {
  return (
    <EmptyState title={title} description={description} icon={icon}>
      <Row gap="xs">
        <Button icon="refresh" onPress={load}>다시 읽기</Button>
        {read(run)?.running ? <Button icon="stop" tone="danger" onPress={stop}>중지</Button> : null}
      </Row>
    </EmptyState>
  )
}

export default function Panel() {
  const v = read(view)
  const failed = read(problem)
  if (failed !== null) {
    const elsewhere = failed.code === 'no-workspace'
    return <Nothing title={failed.message} description={elsewhere ? `이 컴퓨터에 있는 작업 공간을 여세요. ${ABOUT}` : ABOUT} icon="folder" />
  }
  if (v === null) return <Skeleton lines={4} label="탭을 확인하는 중" />
  if (v.problem === null) {
    const how = v.hint === 'cli' ? `(${v.reason})` : 'Orca 탭에서 문제를 열면 번호와 제목이 여기에 나타납니다.'
    return <Nothing title={HINTS[v.hint ?? 'none']} description={`${how} ${ABOUT}`} icon="globe" />
  }
  return <Problem v={v} p={v.problem} />
}

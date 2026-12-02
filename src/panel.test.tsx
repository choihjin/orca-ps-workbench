import { afterEach, mock } from 'node:test'
import { assert, hostError, mockHost, mount, test } from 'orca/testing'
import type { Failure, PanelView, RunView, SampleResultView } from './protocol'
import * as panel from './panel'

const FILE = '복습/15649.cpp'
const VIEW: PanelView = {
  root: '/ws', problem: { site: 'boj', id: '15649', title: 'N과 M (1)', level: 8 }, hint: null, reason: null, issue: null, run: null, language: 'cpp',
  layout: { kind: 'hub', base: '', auto: true }, layoutIssue: null,
  source: { path: FILE, exists: true, savedAt: Date.now() - 60_000, needsTier: false, choices: [], makesFile: false },
  samples: [{ name: '1', hasOutput: true }, { name: '2', hasOutput: true }, { name: 'u1', hasOutput: false }],
}
const OTHER: PanelView = { ...VIEW, problem: { site: 'boj', id: '1000', title: 'A+B', level: null } }
const NEW: PanelView = { ...VIEW, problem: { site: 'boj', id: '1000', title: 'A+B', level: null }, source: { path: null, exists: false, savedAt: null, needsTier: true, choices: [], makesFile: true }, samples: [] }
const FRESH: PanelView = { ...VIEW, samples: [] }
const FRESH_FILE: PanelView = { ...VIEW, source: { ...VIEW.source!, exists: false, savedAt: null, makesFile: true } }
const NONE: PanelView = { ...VIEW, problem: null, hint: 'none', source: null, samples: [] }
const ok = <T,>(value: T) => ({ ok: true as const, value })
const no = (code: Failure['code'], message: string, detail?: string): Failure => ({ ok: false, code, message, ...(detail ? { detail } : {}) })

// A test that fails leaves its panel open, and the panel's timer would keep the tests from ending.
const mounted: { unmount(): Promise<void> }[] = []
afterEach(async () => {
  mock.timers.reset()
  for (const view of mounted.splice(0)) await Promise.race([view.unmount().catch(() => {}), new Promise((r) => setTimeout(r, 200))])
})

type Requests = Record<string, unknown>
async function show(requests: Requests = {}) {
  const asked: [string, unknown][] = []
  const record = (name: string, answer: unknown) => (input: unknown) => {
    asked.push([name, input])
    return typeof answer === 'function' ? (answer as (i: unknown) => unknown)(input) : answer
  }
  const all: Requests = { 'tab.current': ok(VIEW), ...requests }
  const host = mockHost({ requests: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, record(k, v)])) as never })
  const view = await mount(panel, { host })
  mounted.push(view)
  return { view, asked, of: (name: string) => asked.filter(([n]) => n === name).map(([, i]) => i) }
}
type Shown = Awaited<ReturnType<typeof show>>
const text = ({ view }: Shown): string => JSON.stringify(view.tree())
const button = (label: string) => ({ type: 'Button', text: label })
const icon = (label: string) => ({ type: 'IconButton', label })
const enabled = (s: Shown, label: string): boolean => s.view.find(button(label))?.disabled === false
const buttons = (s: Shown): string[] => [...s.view.findAll({ type: 'Button' }).map((b) => b.text), ...s.view.findAll({ type: 'IconButton' }).map((b) => b.label!)]
// An act resolves only once every request is answered, so acts during one are started and looked at a turn later.
const turns = async (): Promise<void> => { for (let i = 0; i < 10; i += 1) await new Promise((r) => setImmediate(r)) }
async function done(s: Shown): Promise<void> {
  assert.deepEqual([s.view.errors, s.view.refusals, s.view.warnings], [[], [], []])
  await s.view.unmount()
}
const RAN: RunView = { at: Date.now() + 60_000, root: '/ws', site: 'boj', id: '15649', path: FILE, savedAt: VIEW.source!.savedAt, running: false, results: [] }
const R = (o: Partial<SampleResultView>): SampleResultView => ({ name: '1', status: 'pass', exitCode: 0, signal: null, stderr: '', ...o })

// --- what is shown
test('shows the problem with its number, its tier and its file', async () => {
  const s = await show()
  assert.equal(s.view.find({ type: 'Heading' })?.text, '15649 N과 M (1)')
  assert.equal(s.view.find({ type: 'Image' })?.props.src, 'assets/tier/silver-3.png')
  // The mark is beside the title, the tier under it, and the file on a line of its own.
  const head = s.view.find({ type: 'Row', text: /N과 M \(1\).*Silver III/ })
  assert.ok(head && !head.text.includes(FILE), head?.text)
  for (const part of ['Silver III', FILE]) assert.ok(text(s).includes(part), part)
  await done(s)
})

test('a tier that is not known yet is not shown', async () => {
  const s = await show({ 'tab.current': ok(NEW) })
  assert.equal(s.view.find({ type: 'Image' }), null)
  assert.equal(s.view.find({ type: 'Heading' })?.text, '1000 A+B')
  await done(s)
})

test('a title that is not known yet is the number', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, problem: { site: 'boj', id: '15649', title: null, level: null } }) })
  assert.equal(s.view.find({ type: 'Heading' })?.text, '15649번')
  await done(s)
})

test('says what to do without a problem', async () => {
  for (const [hint, words] of [['none', '백준이나 프로그래머스 문제 탭을 여세요'], ['several', '앞으로 두세요'], ['cli', '탭을 확인하지 못했습니다']] as const) {
    const s = await show({ 'tab.current': ok({ ...NONE, hint, reason: hint === 'cli' ? 'spawn ENOENT' : null }) })
    assert.ok(text(s).includes(words), words)
    assert.equal(text(s).includes('spawn ENOENT'), hint === 'cli')
    assert.ok(text(s).includes('이 컴퓨터에서 컴파일하고 실행'))
    await done(s)
  }
})

test('says that the tabs could not be read beside the last problem', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, hint: 'cli', reason: '느림' }) })
  assert.ok(text(s).includes('탭을 확인하지 못했습니다') && text(s).includes('느림') && enabled(s, '실행'))
  await done(s)
})

test('a workspace it does not work in shows why, and can be read again', async () => {
  let answer: unknown = no('no-workspace', '이 컴퓨터에 있는 작업 공간을 먼저 여세요.')
  const s = await show({ 'tab.current': () => answer })
  assert.ok(text(s).includes('작업 공간을 먼저 여세요'))
  answer = ok(VIEW)
  await s.view.press(button('다시 읽기'))
  assert.ok(text(s).includes('N과 M (1)'))
  await done(s)
})

test('nothing of the curriculum is left', async () => {
  const s = await show()
  assert.equal(/커리큘럼|완료/.test(text(s)), false)
  await done(s)
})

// --- one thing to do next
test('the large button is the next thing to do', async () => {
  const at = async (v: PanelView) => {
    const s = await show({ 'tab.current': ok(v) })
    const found = buttons(s)
    await done(s)
    return found
  }
  assert.deepEqual(await at(NEW), ['풀기', '다시 확인', '예제 직접 추가'])
  assert.deepEqual(await at(FRESH), ['예제 가져오기', '다시 확인', '풀이 파일 열기', '예제 직접 추가'])
  assert.deepEqual(await at(VIEW), ['실행', '다시 확인', '풀이 파일 열기', '예제 다시 가져오기', '예제 직접 추가'])
})

test('a problem that could not be read says why and offers nothing to press on it', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, source: null, samples: [], issue: '심볼릭 링크는 쓰지 않습니다' }) })
  assert.ok(text(s).includes('심볼릭 링크는 쓰지 않습니다'))
  assert.deepEqual(buttons(s), ['다시 확인'])
  await done(s)
})

test('a problem whose samples cannot be read offers nothing to press on it either', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, samples: [], issue: '심볼릭 링크는 쓰지 않습니다' }) })
  assert.deepEqual(buttons(s), ['다시 확인'])
  await done(s)
})

test('a git it cannot read is told', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, source: null }) })
  assert.ok(text(s).includes('git 기록을 읽지 못해'))
  await done(s)
})

// --- solve
test('[풀기] makes the file', async () => {
  const s = await show({ 'tab.current': ok(NEW), 'solve.start': ok({ path: '백준/Silver/x.cc', created: true, opened: true, view: { ...FRESH, problem: NEW.problem } }) })
  await s.view.press(button('풀기'))
  assert.deepEqual(s.of('solve.start'), [{ root: '/ws', site: 'boj', id: '1000', language: 'cpp' }])
  assert.ok(s.view.find({ type: 'Text', text: /파일을 만들었습니다/ })?.props.tone === 'success' && s.view.find(button('예제 가져오기')))
  assert.equal(s.view.find({ type: 'Callout' }), null) // an everyday note is small text
  await done(s)
})

test('a tier that could not be read can be tried again, or picked', async () => {
  const s = await show({ 'tab.current': ok(NEW), 'solve.start': (i: { tier?: string }) => (i.tier ? ok({ path: 'p', created: true, opened: true, view: FRESH }) : no('tier-required', '티어를 읽지 못했습니다.')) })
  assert.equal(s.view.find({ type: 'Select', label: '등급' }), null)
  await s.view.press(button('풀기'))
  assert.equal(enabled(s, '풀기'), true)
  await s.view.press(button('풀기'))
  await s.view.select({ type: 'Select', label: '등급' }, 'Gold')
  await s.view.press(button('풀기'))
  assert.deepEqual(s.of('solve.start'), [{ root: '/ws', site: 'boj', id: '1000', language: 'cpp' }, { root: '/ws', site: 'boj', id: '1000', language: 'cpp' }, { root: '/ws', site: 'boj', id: '1000', tier: 'Gold', language: 'cpp' }])
  await done(s)
})

test('a picked tier is not sent for a problem that does not need one', async () => {
  let answer: unknown = ok(NEW)
  const s = await show({ 'tab.current': () => answer, 'solve.start': no('tier-required', '티어를 읽지 못했습니다.') })
  await s.view.press(button('풀기'))
  await s.view.select({ type: 'Select', label: '등급' }, 'Gold')
  answer = ok({ ...NEW, source: { ...NEW.source!, needsTier: false, path: '복습/1000.cpp' } })
  await s.view.press(icon('다시 확인'))
  assert.equal(s.view.find({ type: 'Select', label: '등급' }), null)
  assert.equal(enabled(s, '풀기'), true)
  await s.view.press(button('풀기'))
  assert.deepEqual(s.of('solve.start').at(-1), { root: '/ws', site: 'boj', id: '1000', language: 'cpp' })
  await done(s)
})

test('several files are picked from, before and after', async () => {
  const several: PanelView = { ...VIEW, source: { path: null, exists: false, savedAt: null, needsTier: false, choices: ['x/a.cc', 'x/b.cc'], makesFile: false } }
  const picked: PanelView = { ...VIEW, source: { ...VIEW.source!, path: 'x/b.cc', choices: ['x/a.cc', 'x/b.cc'] } }
  const s = await show({ 'tab.current': ok(several), 'solve.start': ok({ path: 'x/b.cc', created: false, opened: true, view: picked }) })
  assert.equal(enabled(s, '풀기'), false)
  await s.view.select({ type: 'Select', label: '풀이 파일' }, 'x/b.cc')
  await s.view.press(button('풀기'))
  assert.equal(s.view.valueOf({ type: 'Select', label: '풀이 파일' }), 'x/b.cc')
  await s.view.select({ type: 'Select', label: '풀이 파일' }, 'x/a.cc')
  await s.view.press(icon('풀이 파일 열기'))
  // The large [풀기] says the language it shows; opening a file that is there says none.
  assert.deepEqual(s.of('solve.start'), [{ root: '/ws', site: 'boj', id: '15649', file: 'x/b.cc', language: 'cpp' }, { root: '/ws', site: 'boj', id: '15649', file: 'x/a.cc' }])
  await done(s)
})

test('a file Orca did not show is still named', async () => {
  const s = await show({ 'solve.start': ok({ path: FILE, created: false, opened: false, view: VIEW }) })
  await s.view.press(icon('풀이 파일 열기'))
  assert.ok(text(s).includes('직접 여세요'))
  await done(s)
})

test('two presses at once send one request', async () => {
  const ends: ((v: unknown) => void)[] = []
  const s = await show({ 'tab.current': ok(NEW), 'solve.start': () => new Promise((r) => ends.push(r)) })
  const acts = [s.view.press(button('풀기')), s.view.press(button('풀기')).catch(() => {})]
  await turns()
  const sent = ends.length
  for (const end of ends) end(ok({ path: 'p', created: true, opened: true, view: FRESH }))
  await Promise.all(acts)
  assert.equal(sent, 1)
  await done(s)
})

// --- samples
test('fetch tells what it saved, or that nothing is new', async () => {
  let answer = ok({ saved: ['1.in', '1.out', '2.in', '2.out'], same: [] as string[], view: VIEW })
  const s = await show({ 'tab.current': ok(FRESH), 'samples.fetch': () => answer })
  await s.view.press(button('예제 가져오기'))
  assert.deepEqual(s.of('samples.fetch'), [{ root: '/ws', site: 'boj', id: '15649' }])
  assert.ok(text(s).includes('예제 2개를 저장했습니다') && s.view.find(button('실행')))
  answer = ok({ saved: [], same: ['1.in', '1.out'], view: VIEW })
  await s.view.press(icon('예제 다시 가져오기'))
  assert.ok(text(s).includes('이미 저장돼 있습니다'))
  await done(s)
})

test('a refusal shows its message and detail', async () => {
  const s = await show({ 'samples.fetch': no('conflict', '이미 다른 예제가 있습니다.', '복습/예제/15649') })
  await s.view.press(icon('예제 다시 가져오기'))
  assert.ok(text(s).includes('이미 다른 예제가 있습니다.') && text(s).includes('복습/예제/15649'))
  await done(s)
})

test('a request that fails altogether shows a message and leaves the buttons', async () => {
  const s = await show({ 'samples.fetch': () => { throw hostError('timeout', '느림') } })
  await s.view.press(icon('예제 다시 가져오기'))
  assert.ok(text(s).includes('응답하지 않았습니다') && enabled(s, '실행'))
  await done(s)
})

test('samples are listed, with what has no expected output', async () => {
  const s = await show()
  for (const part of ['예제 1', '예제 2', '내 예제 1', '기대 출력 없음', '저장된 예제 3개']) assert.ok(text(s).includes(part), part)
  await done(s)
})

test('adding a sample saves it, empties the boxes and closes', async () => {
  const s = await show({ 'samples.save': ok({ saved: ['u2.in', 'u2.out'], view: VIEW }) })
  assert.equal(s.view.find({ type: 'Textarea' }), null)
  await s.view.press(icon('예제 직접 추가'))
  assert.deepEqual(s.view.findAll({ type: 'Textarea' }).map((t) => t.props.rows), [2, 2])
  assert.equal(enabled(s, '저장'), false)
  await s.view.type({ type: 'Textarea', label: '입력' }, '1 2')
  await s.view.type({ type: 'Textarea', label: '출력' }, '3')
  await s.view.press(button('저장'))
  assert.deepEqual(s.of('samples.save'), [{ root: '/ws', site: 'boj', id: '15649', input: '1 2', output: '3' }])
  assert.equal(s.view.find({ type: 'Textarea' }), null)
  await s.view.press(icon('예제 직접 추가'))
  assert.equal(s.view.valueOf({ type: 'Textarea', label: '입력' }), '')
  await done(s)
})

test('adding can be given up', async () => {
  const s = await show()
  await s.view.press(icon('예제 직접 추가'))
  await s.view.type({ type: 'Textarea', label: '입력' }, '1 2')
  await s.view.press(button('취소'))
  assert.equal(s.view.find({ type: 'Textarea' }), null)
  await done(s)
})

// --- run
test('run shows each result in words, how many passed, and the two sides of a difference', async () => {
  const samples = ['1', '2', '3', '4', '5', '6', 'u1'].map((name) => ({ name, hasOutput: name !== 'u1' }))
  const results = [
    R({}), R({ name: '2', status: 'diff', line: 3, expected: '1 4', actual: '1 3' }), R({ name: '3', status: 'timeout' }),
    R({ name: '4', status: 'runtime', exitCode: null, signal: 'SIGSEGV', stderr: 'boom' }), R({ name: '5', status: 'output-limit' }), R({ name: '6', status: 'not-run' }), R({ name: 'u1', status: 'skipped' }),
  ]
  const s = await show({ 'tab.current': ok({ ...VIEW, samples }), 'run.start': ok<RunView>({ ...RAN, results }) })
  await s.view.press(button('실행'))
  assert.deepEqual(s.of('run.start'), [{ root: '/ws', site: 'boj', id: '15649' }])
  for (const part of ['통과', '다름', '3번째 줄', '기대', '1 4', '실제', '1 3', '시간 초과', '런타임 오류', 'SIGSEGV', 'boom', '출력 초과', '시간 부족', '실행 안 함', '실행 5개 중 1개 통과', '시간 부족으로 미실행 1개', '다름이어도 맞을 수']) assert.ok(text(s).includes(part), part)
  assert.equal(text(s).includes('틀림'), false)
  assert.equal(s.view.find({ type: 'Progress' }), null) // part of them did not run
  assert.equal(s.view.findAll({ type: 'CodeView' }).filter((c) => c.props.wrap === true && c.props.maxHeight === 'sm').length >= 2, true)
  await done(s)
})

test('before a run, samples are only named', async () => {
  const s = await show()
  assert.equal(s.view.find({ type: 'Progress' }), null)
  assert.equal(s.view.find({ type: 'Badge' }), null)
  assert.equal(s.view.find({ type: 'Box', text: /예제 1/ }), null)
  await done(s)
})

test('while this problem runs, the samples not done yet wait, and a spinner turns', async () => {
  const s = await show()
  await s.view.post('run.update', { ...RAN, running: true, results: [R({})] })
  assert.ok(s.view.find({ type: 'Spinner' }))
  assert.equal(s.view.findAll({ type: 'Badge', text: '대기' }).length, 2)
  await done(s)
})

test('while it runs, [중지] is all there is, and progress shows', async () => {
  let end: (v: unknown) => void = () => {}
  const s = await show({ 'run.start': () => new Promise((r) => { end = r }), 'run.stop': ok(null) })
  const acts = [s.view.press(button('실행'))]
  await turns()
  acts.push(s.view.post('run.update', { ...RAN, running: true, results: [R({})] }))
  await turns()
  assert.deepEqual(buttons(s), ['중지', '다시 확인'])
  assert.ok(text(s).includes('통과') && text(s).includes('실행 중'))
  acts.push(s.view.press(button('중지')))
  await turns()
  assert.equal(s.of('run.stop').length, 1)
  end(no('failed', '중지했습니다.'))
  await Promise.all(acts)
  assert.ok(enabled(s, '실행') && text(s).includes('중지했습니다.'))
  await done(s)
})

test('a run started by the shortcut is shown, before and after the panel opens', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, run: { ...RAN, results: [R({}), R({ name: '2', status: 'timeout' })] } }) })
  assert.ok(text(s).includes('시간 초과') && text(s).includes('1 / 2 통과'))
  await s.view.post('run.update', { ...RAN, at: RAN.at + 1, running: true, results: [] })
  assert.ok(s.view.find(button('중지')))
  await done(s)
})

test('a compile error shows the compiler output', async () => {
  const s = await show({ 'run.start': no('compile', '컴파일하지 못했습니다.', 'a.cpp:3: error: x') })
  await s.view.press(button('실행'))
  assert.ok(text(s).includes('컴파일하지 못했습니다.') && text(s).includes('a.cpp:3: error: x'))
  await done(s)
})

test('results of another problem or workspace are not shown', async () => {
  const s = await show()
  await s.view.post('run.update', { ...RAN, id: '1000', results: [R({ status: 'timeout' })] })
  assert.equal(text(s).includes('시간 초과'), false)
  await s.view.post('run.update', { ...RAN, root: '/other', results: [R({ status: 'timeout' })] })
  assert.equal(text(s).includes('시간 초과'), false)
  await done(s)
})

test('after a run the problem is read again, and an older result says so', async () => {
  const at = VIEW.source!.savedAt!
  let saved = at
  const s = await show({
    'tab.current': () => ok({ ...VIEW, source: { ...VIEW.source!, savedAt: saved } }),
    'run.start': ok<RunView>({ ...RAN, savedAt: at, results: [R({})] }),
  })
  await s.view.press(button('실행'))
  assert.equal(s.of('tab.current').length, 2)
  assert.equal(text(s).includes('파일이 바뀌었습니다'), false)
  assert.ok(text(s).includes('실행한 파일') && text(s).includes('저장본'))
  saved = at + 60_000
  await s.view.press(icon('다시 확인'))
  const warning = s.view.find({ type: 'Text', text: '파일이 바뀌었습니다. 다시 실행하세요.' })
  assert.ok(warning && warning.props.tone === 'warning')
  assert.equal(s.view.find({ type: 'Callout' }), null) // one line, not a box
  await done(s)
})

test('a run can be stopped when nothing else can be shown', async () => {
  let answer: unknown = ok(VIEW)
  const s = await show({ 'tab.current': () => answer, 'run.stop': ok(null) })
  await s.view.post('run.update', { ...RAN, running: true })
  answer = no('no-workspace', '작업 공간을 먼저 여세요.')
  await s.view.press(icon('다시 확인'))
  await s.view.press(button('중지'))
  assert.equal(s.of('run.stop').length, 1)
  await done(s)
})

// --- following the tab
test('polls only while visible', async () => {
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    const s = await show()
    const count = () => s.of('tab.current').length
    mock.timers.tick(5_000)
    await s.view.settled()
    assert.equal(count(), 2)
    await s.view.setVisible(false)
    mock.timers.tick(20_000)
    await s.view.settled()
    assert.equal(count(), 2)
    await s.view.setVisible(true)
    mock.timers.tick(5_000)
    await s.view.settled()
    assert.equal(count(), 3)
    await done(s)
    mock.timers.tick(20_000)
    assert.equal(count(), 3)
  } finally {
    mock.timers.reset()
  }
})

test('another problem in the tab replaces the one shown', async () => {
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    let answer: unknown = ok(VIEW)
    const s = await show({ 'tab.current': () => answer, 'samples.fetch': no('no-tab', '탭이 없습니다.') })
    await s.view.press(icon('예제 다시 가져오기'))
    await s.view.press(icon('예제 직접 추가'))
    await s.view.type({ type: 'Textarea', label: '입력' }, '1 2')
    answer = ok(OTHER)
    mock.timers.tick(5_000)
    await s.view.settled()
    assert.equal(s.view.find({ type: 'Heading' })?.text, '1000 A+B')
    assert.equal(text(s).includes('탭이 없습니다.'), false) // the other problem's note
    assert.equal(s.view.find({ type: 'Textarea' }), null) // and what was typed for it
    await s.view.press(icon('예제 직접 추가'))
    assert.equal(s.view.valueOf({ type: 'Textarea', label: '입력' }), '')
    await done(s)
  } finally {
    mock.timers.reset()
  }
})

test('a poll does not replace a result', async () => {
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    let end: (v: unknown) => void = () => {}
    const s = await show({ 'tab.current': () => ok(FRESH), 'samples.fetch': () => new Promise((r) => { end = r }) })
    const acts = [s.view.press(button('예제 가져오기'))]
    await turns()
    mock.timers.tick(20_000)
    await turns()
    assert.equal(s.of('tab.current').length, 1) // none while the press is going on
    end(ok({ saved: ['1.in', '1.out'], same: [], view: VIEW }))
    await Promise.all(acts)
    assert.ok(s.view.find(button('실행')))
    await done(s)
  } finally {
    mock.timers.reset()
  }
})

test('an answer that was asked for before a press does not undo it', async () => {
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    const waiting: ((v: unknown) => void)[] = []
    let first = true
    const s = await show({
      'tab.current': () => { if (first) { first = false; return ok(FRESH) } return new Promise((r) => waiting.push(r)) },
      'samples.fetch': ok({ saved: ['1.in', '1.out'], same: [], view: VIEW }),
    })
    mock.timers.tick(5_000)
    await turns()
    assert.equal(waiting.length, 1)
    const acts = [s.view.press(button('예제 가져오기'))]
    await turns()
    waiting[0]!(ok(FRESH))
    await Promise.all(acts)
    await turns()
    await s.view.settled()
    assert.ok(s.view.find(button('실행')))
    await done(s)
  } finally {
    mock.timers.reset()
  }
})

test('polls do not pile up', async () => {
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    const waiting: ((v: unknown) => void)[] = []
    let first = true
    const s = await show({ 'tab.current': () => { if (first) { first = false; return ok(VIEW) } return new Promise((r) => waiting.push(r)) } })
    mock.timers.tick(5_000)
    await turns()
    mock.timers.tick(15_000)
    await turns()
    assert.equal(waiting.length, 1)
    waiting[0]!(ok(VIEW))
    await s.view.settled()
    await done(s)
  } finally {
    mock.timers.reset()
  }
})

test('a problem or workspace that changed is shown, and said', async () => {
  for (const code of ['problem-changed', 'moved'] as const) {
    let answer: unknown = ok(VIEW)
    const s = await show({ 'tab.current': () => answer, 'run.start': () => { answer = ok(OTHER); return no(code, '바뀌었습니다.') } })
    await s.view.press(button('실행'))
    assert.equal(s.view.find({ type: 'Heading' })?.text, '1000 A+B', code)
    assert.ok(text(s).includes('바뀌었습니다.'), code)
    await done(s)
  }
})

test('an answer for a problem no longer shown changes nothing', async () => {
  let end: (v: unknown) => void = () => {}
  let answer: unknown = ok(VIEW)
  const s = await show({ 'tab.current': () => answer, 'samples.fetch': () => new Promise((r) => { end = r }) })
  const acts = [s.view.press(icon('예제 다시 가져오기'))]
  await turns()
  answer = ok(OTHER)
  acts.push(s.view.emit('workspace.changed', { context: { workspaceId: 'b', branch: 'main', displayName: 'x', terminals: [] } }))
  await turns()
  end(ok({ saved: ['1.in', '1.out'], same: [], view: VIEW }))
  await Promise.all(acts)
  await turns()
  await s.view.settled()
  assert.equal(s.view.find({ type: 'Heading' })?.text, '1000 A+B')
  assert.equal(text(s).includes('저장했습니다'), false)
  await done(s)
})

test('another workspace is read when the focus moves there, not on every change', async () => {
  const s = await show()
  const at = (o: object) => ({ context: { branch: 'main', displayName: 'x', terminals: [], ...o } })
  await s.view.emit('workspace.changed', at({ workspaceId: 'a' }))
  await s.view.emit('workspace.changed', at({ workspaceId: 'a' }))
  await s.view.emit('workspace.changed', at({ workspaceId: 'b' }))
  assert.equal(s.of('tab.current').length, 3)
  await s.view.emit('workspace.changed', at({ displayName: 'y' }))
  await s.view.emit('workspace.changed', at({ displayName: 'z' }))
  assert.equal(s.of('tab.current').length, 5)
  await done(s)
})

// --- findings of the final review
test('why a run failed is shown, however it was started', async () => {
  const failed: RunView = { ...RAN, message: '컴파일하지 못했습니다.', detail: 'a.cpp:3: error: x' }
  const s = await show({ 'tab.current': ok({ ...VIEW, run: failed }) })
  assert.ok(text(s).includes('컴파일하지 못했습니다.') && text(s).includes('error: x'))
  await s.view.post('run.update', { ...RAN, at: RAN.at + 1, running: true })
  assert.equal(text(s).includes('error: x'), false)
  await s.view.post('run.update', { ...RAN, at: RAN.at + 2, message: '중지했습니다.' })
  assert.ok(text(s).includes('중지했습니다.'))
  await done(s)
})

test('an old compile error does not stay beside a run that passed', async () => {
  const s = await show({ 'run.start': no('compile', '컴파일하지 못했습니다.', 'error: x') })
  await s.view.press(button('실행'))
  assert.ok(text(s).includes('error: x'))
  await s.view.post('run.update', { ...RAN, results: [R({}), R({ name: '2' })] })
  assert.ok(text(s).includes('2 / 2 통과'))
  assert.equal(/컴파일하지 못했습니다|error: x/.test(text(s)), false)
  await done(s)
})

test('a refusal before the run leaves the results that were there', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, run: { ...RAN, at: 1, results: [R({})] } }), 'run.start': no('no-samples', '먼저 예제를 가져오세요.') })
  await s.view.press(button('실행'))
  assert.ok(text(s).includes('먼저 예제를 가져오세요.') && text(s).includes('1 / 1 통과') && enabled(s, '실행'))
  await done(s)
})

test('the file picked is the one that runs', async () => {
  const several: PanelView = { ...VIEW, source: { ...VIEW.source!, path: 'x/a.cc', choices: ['x/a.cc', 'x/b.cc'] } }
  const s = await show({ 'tab.current': ok(several), 'run.start': ok<RunView>({ ...RAN, path: 'x/b.cc' }) })
  await s.view.select({ type: 'Select', label: '풀이 파일' }, 'x/b.cc')
  await s.view.press(button('실행'))
  assert.deepEqual(s.of('run.start'), [{ root: '/ws', site: 'boj', id: '15649', file: 'x/b.cc' }])
  await done(s)
})

test('results of another file are named, not shown as those of this one', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, run: { ...RAN, path: 'x/other.cc', results: [R({}), R({ name: '2' })] } }) })
  assert.ok(text(s).includes('x/other.cc'))
  assert.equal(/통과/.test(text(s)), false)
  assert.equal(s.view.find({ type: 'Badge' }), null)
  await done(s)
})

test('a run the worker no longer knows ends here too', async () => {
  const s = await show()
  await s.view.post('run.update', { ...RAN, running: true })
  assert.ok(s.view.find(button('중지')))
  await s.view.press(icon('다시 확인'))
  assert.ok(s.view.find(button('실행')))
  await done(s)
})

test('a run refused as busy does not leave the panel running', async () => {
  const s = await show({ 'run.start': no('busy', '이미 실행 중입니다.') })
  await s.view.press(button('실행'))
  assert.ok(s.view.find(button('실행')) && text(s).includes('이미 실행 중입니다.'))
  await done(s)
})

test('stopping asks again what is going on', async () => {
  const s = await show({ 'run.stop': ok(null) })
  await s.view.post('run.update', { ...RAN, running: true })
  await s.view.press(button('중지'))
  assert.ok(s.view.find(button('실행')))
  await done(s)
})

test('of two sayings about a run the later holds, in whatever order they come', async () => {
  let release: (v: unknown) => void = () => {}
  let first = true
  const s = await show({ 'tab.current': () => { if (first) { first = false; return ok(VIEW) } return new Promise((r) => { release = r }) } })
  const acts = [s.view.press(icon('다시 확인'))]
  await turns()
  acts.push(s.view.post('run.update', { ...RAN, at: RAN.at + 5, results: [R({}), R({ name: '2' })] }))
  await turns()
  release(ok({ ...VIEW, run: { ...RAN, at: RAN.at + 4, running: true } }))
  await Promise.all(acts)
  assert.ok(s.view.find(button('실행')) && text(s).includes('2 / 2 통과'))
  await done(s)
})

test('a poll during a run does not bring an old result back', async () => {
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    let end: (v: unknown) => void = () => {}
    const s = await show({ 'tab.current': ok({ ...VIEW, run: { ...RAN, at: 1, results: [R({ status: 'timeout' })] } }), 'run.start': () => new Promise((r) => { end = r }) })
    const acts = [s.view.press(button('실행'))]
    await turns()
    mock.timers.tick(5_000)
    await turns()
    assert.deepEqual([s.view.find(button('실행')), text(s).includes('시간 초과')], [null, false])
    end(ok({ ...RAN, results: [R({})] }))
    await Promise.all(acts)
    assert.ok(text(s).includes('1 / 1 통과'))
    await done(s)
  } finally {
    mock.timers.reset()
  }
})

test('a hidden panel does not ask for the tabs when the workspace changes', async () => {
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    const s = await show()
    await s.view.setVisible(false)
    await s.view.emit('workspace.changed', { context: { workspaceId: 'b', branch: 'main', displayName: 'x', terminals: [] } })
    assert.equal(s.of('tab.current').length, 1)
    assert.equal(text(s).includes('N과 M (1)'), false) // it was of the workspace left
    await s.view.setVisible(true)
    mock.timers.tick(5_000)
    await s.view.settled()
    assert.equal(s.of('tab.current').length, 2)
    assert.ok(text(s).includes('N과 M (1)'))
    await done(s)
  } finally {
    mock.timers.reset()
  }
})

// --- the polish approved on 2026-11-26
const LONG = '백준/Gold/11657.\u2005타임머신/타임머신.cc'
test('a long path keeps its first folder and its file, and when it was saved', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, source: { ...VIEW.source!, path: LONG } }) })
  assert.ok(text(s).includes('백준/…/타임머신.cc') && text(s).includes('저장'))
  assert.equal(s.view.findAll({ type: 'Text' }).some((t) => t.text.includes('11657.\u2005타임머신/')), false)
  assert.equal(s.view.find(icon('풀이 파일 열기'))?.props.tooltip, LONG)
  await done(s)
})

test('a run of another problem says which one the stop is for', async () => {
  const s = await show()
  await s.view.post('run.update', { ...RAN, id: '1865', running: true })
  assert.ok(text(s).includes('1865번 예제 실행 중') && s.view.find(button('중지')))
  await s.view.post('run.update', { ...RAN, at: RAN.at + 1, root: '/other', running: true })
  assert.ok(text(s).includes('다른 작업 공간에서 15649번 예제 실행 중'))
  await s.view.post('run.update', { ...RAN, at: RAN.at + 2, running: true })
  assert.equal(text(s).includes('예제 실행 중'), false)
  await done(s)
})

test('when all of them ran, the count and the bar show it', async () => {
  const s = await show({ 'tab.current': ok({ ...VIEW, run: { ...RAN, results: [R({}), R({ name: '2', status: 'diff', line: 1, expected: 'a', actual: 'b' }), R({ name: 'u1', status: 'skipped' })] } }) })
  assert.ok(text(s).includes('1 / 2 통과'))
  assert.equal(s.view.find({ type: 'Progress' })?.props.value, 50)
  await done(s)
})

// --- languages
const LANGUAGE = { type: 'Select', label: '언어' }
const NAMED: PanelView = { ...NEW, source: { path: '백준/Silver/1000. A＋B/A＋B.cc', exists: false, savedAt: null, needsTier: false, choices: [], makesFile: true } }

test('the language is picked only when a new file is made', async () => {
  for (const v of [NEW, NAMED, FRESH_FILE]) {
    const s = await show({ 'tab.current': ok(v) })
    assert.equal(s.view.valueOf(LANGUAGE), 'cpp')
    assert.deepEqual((s.view.find(LANGUAGE)?.props.options as { label: string }[]).map((o) => o.label), ['C++17', 'C11', 'Python 3', 'Java 11', 'JavaScript (Node.js)'])
    await done(s)
  }
  const there = await show()
  assert.equal(there.view.find(LANGUAGE), null)
  await done(there)
  const running = await show({ 'tab.current': ok({ ...NEW, run: { ...RAN, running: true } }) })
  assert.equal(running.view.find(LANGUAGE), null)
  await done(running)
})

test('picking a language tells the worker and shows the new path', async () => {
  const python: PanelView = { ...NAMED, language: 'python', source: { ...NAMED.source!, path: '백준/Silver/1000. A＋B/A＋B.py' } }
  const s = await show({ 'tab.current': ok(NAMED), 'language.set': ok(python) })
  await s.view.select(LANGUAGE, 'python')
  assert.deepEqual(s.of('language.set'), [{ root: '/ws', language: 'python' }])
  assert.equal(s.view.valueOf(LANGUAGE), 'python')
  assert.ok(text(s).includes('백준/…/A＋B.py'), text(s).slice(0, 200))
  await done(s)
})

test('a language the worker refuses is said', async () => {
  const s = await show({ 'tab.current': ok(NAMED), 'language.set': no('failed', '저장하지 못했습니다.') })
  await s.view.select(LANGUAGE, 'java')
  assert.ok(text(s).includes('저장하지 못했습니다.'))
  await done(s)
})

test('[풀기] sends the language shown', async () => {
  const s = await show({ 'tab.current': ok({ ...NAMED, language: 'java' }), 'solve.start': ok({ path: 'p', created: true, opened: true, view: FRESH }) })
  await s.view.press(button('풀기'))
  assert.deepEqual(s.of('solve.start'), [{ root: '/ws', site: 'boj', id: '1000', language: 'java' }])
  await done(s)
})

test('the language cannot be changed while something is being done', async () => {
  const ends: ((v: unknown) => void)[] = []
  const s = await show({ 'tab.current': ok(NAMED), 'solve.start': () => new Promise((r) => ends.push(r)) })
  const act = s.view.press(button('풀기'))
  await turns()
  assert.equal(s.view.find(LANGUAGE)?.disabled, true)
  for (const end of ends) end(no('failed', 'x'))
  await act
  assert.equal(s.view.find(LANGUAGE)?.disabled, false)
  await done(s)
})

test('a crash by the signal SIGSEGV says the stack may be why', async () => {
  const HINT = '깊은 재귀라면 로컬 스택(8MB) 한도 때문일 수 있습니다.'
  const segv = await show({ 'run.start': ok<RunView>({ ...RAN, results: [R({ status: 'runtime', exitCode: null, signal: 'SIGSEGV' })] }) })
  await segv.view.press(button('실행'))
  assert.ok(text(segv).includes(HINT))
  await done(segv)
  const killed = await show({ 'run.start': ok<RunView>({ ...RAN, results: [R({ status: 'timeout', exitCode: null, signal: 'SIGKILL' })] }) })
  await killed.view.press(button('실행'))
  assert.equal(text(killed).includes(HINT), false)
  await done(killed)
})

test('the language box is not shown when picking among files that are there', async () => {
  const several: PanelView = { ...VIEW, source: { path: null, exists: false, savedAt: null, needsTier: false, choices: ['x/a.cc', 'x/b.py'], makesFile: false } }
  const s = await show({ 'tab.current': ok(several) })
  assert.ok(s.view.find(button('풀기')))
  assert.equal(s.view.find(LANGUAGE), null)
  await done(s)
  const folders: PanelView = { ...several, source: { ...several.source!, choices: ['p/A.cc', 'q/A.cc'], makesFile: true } }
  const f = await show({ 'tab.current': ok(folders) })
  assert.equal(f.view.valueOf(LANGUAGE), 'cpp')
  await done(f)
})

// --- layouts
test('a setting that cannot be used is shown above the problem', async () => {
  const issue = '설정의 폴더 값을 쓸 수 없습니다: ../x. Orca 설정 > PS Workbench에서 고치세요.'
  const s = await show({ 'tab.current': ok({ ...VIEW, layout: null, layoutIssue: issue, source: null, samples: [] }) })
  const callout = s.view.find({ type: 'Callout', text: /설정의 폴더 값/ })
  assert.equal(callout?.props.tone, 'danger')
  assert.equal(s.view.find({ type: 'Heading' })?.text, '15649 N과 M (1)')
  for (const label of ['풀기', '실행', '예제 가져오기']) assert.equal(s.view.find(button(label)), null, label)
  assert.equal(s.view.find(icon('예제 직접 추가')), null)
  await done(s)
})

test("the old 'no folder' screen is gone", async () => {
  const s = await show({ 'tab.current': no('no-workspace', '이 컴퓨터에 있는 작업 공간을 먼저 여세요.') })
  assert.equal(text(s).includes('백준 폴더'), false)
  await done(s)
})

test('the simple layout shows where the file will be', async () => {
  const simple: PanelView = { ...NEW, layout: { kind: 'simple', base: 'boj', auto: true }, source: { path: 'boj/1000.cpp', exists: false, savedAt: null, needsTier: false, choices: [], makesFile: true } }
  const s = await show({ 'tab.current': ok(simple) })
  assert.ok(text(s).includes('boj/1000.cpp'))
  await done(s)
})

// --- deferred minors
test('a language pick keeps the note that was shown', async () => {
  const s = await show({ 'tab.current': ok(NAMED), 'solve.start': no('tier-required', '티어를 읽지 못했습니다.'), 'language.set': ok({ ...NAMED, language: 'python' }) })
  await s.view.press(button('풀기'))
  assert.ok(text(s).includes('티어를 읽지 못했습니다.'))
  await s.view.select(LANGUAGE, 'python')
  assert.ok(text(s).includes('티어를 읽지 못했습니다.'))
  await done(s)
})

test('a file picked among folders is dropped when the language changes the choices', async () => {
  const folders = (ext: string): PanelView => ({ ...NAMED, language: ext === 'cc' ? 'cpp' : 'python', source: { path: null, exists: false, savedAt: null, needsTier: false, choices: [`p/A.${ext}`, `q/A.${ext}`], makesFile: true } })
  const s = await show({ 'tab.current': ok(folders('cc')), 'language.set': ok(folders('py')) })
  await s.view.select({ type: 'Select', label: '풀이 파일' }, 'q/A.cc')
  assert.equal(enabled(s, '풀기'), true)
  await s.view.select(LANGUAGE, 'python')
  assert.notEqual(s.view.valueOf({ type: 'Select', label: '풀이 파일' }), 'q/A.cc')
  assert.equal(enabled(s, '풀기'), false)
  await done(s)
})

// --- review fixes
test('results and errors of another file are not shown as this one\'s', async () => {
  const two: PanelView = { ...VIEW, source: { ...VIEW.source!, path: 'x/a.cc', choices: ['x/a.cc', 'x/b.cc'] } }
  const failed: RunView = { ...RAN, path: 'x/a.cc', message: '컴파일하지 못했습니다.', detail: 'error: x' }
  const s = await show({ 'tab.current': ok({ ...two, run: failed }) })
  assert.ok(text(s).includes('컴파일하지 못했습니다.'))
  await s.view.select({ type: 'Select', label: '풀이 파일' }, 'x/b.cc')
  assert.equal(text(s).includes('컴파일하지 못했습니다.'), false)
  await done(s)
  const passed = await show({ 'tab.current': ok({ ...two, run: { ...RAN, path: 'x/a.cc', results: [R({})] } }) })
  assert.ok(passed.view.find({ type: 'Badge', text: '통과' }))
  await passed.view.select({ type: 'Select', label: '풀이 파일' }, 'x/b.cc')
  assert.equal(passed.view.find({ type: 'Badge', text: '통과' }), null)
  await done(passed)
})

test('refresh and workspace changes wait for a press to finish', async () => {
  const ends: ((v: unknown) => void)[] = []
  const s = await show({ 'tab.current': ok(NAMED), 'solve.start': () => new Promise((r) => ends.push(r)) })
  const act = s.view.press(button('풀기'))
  await turns()
  assert.equal(s.view.find(icon('다시 확인'))?.disabled, true)
  const before = s.of('tab.current').length
  // The kit's emit settles only once every request is answered, so it is awaited after the press ends.
  const changed = s.view.emit('workspace.changed', { context: { workspaceId: 'other', branch: 'main', displayName: 'x', terminals: [] } })
  await turns()
  assert.equal(s.of('tab.current').length, before)
  for (const end of ends) end(ok({ path: 'p', created: true, opened: true, view: FRESH }))
  await Promise.all([act, changed])
  await turns()
  assert.equal(s.of('tab.current').length, before + 1)
  await done(s)
})

// --- Programmers
const PG_FILE = '프로그래머스/lv1/42748. K번째수/K번째수.cpp'
const PG: PanelView = {
  ...VIEW, problem: { site: 'programmers', id: '42748', title: 'K번째수', level: 1 }, layout: { site: 'programmers', kind: 'hub', base: '', auto: true },
  source: { path: PG_FILE, exists: true, savedAt: Date.now() - 60_000, needsTier: false, choices: [], makesFile: false },
  samples: [{ name: 'u1', hasOutput: true }, { name: 'u2', hasOutput: false }],
}
const PG_NEW: PanelView = { ...PG, problem: { ...PG.problem!, level: null }, source: { path: null, exists: false, savedAt: null, needsTier: true, choices: [], makesFile: true }, samples: [] }
const PG_EMPTY: PanelView = { ...PG, samples: [] }
// The BOJ problem with the same number, new too.
const BOJ_SAME: PanelView = { ...NEW, problem: { site: 'boj', id: '42748', title: '보이', level: null } }
const PG_RAN: RunView = { ...RAN, site: 'programmers', id: '42748', path: PG_FILE, savedAt: PG.source!.savedAt }
const MADE = ok({ path: 'p', created: true, opened: true, view: PG_EMPTY })

test('a Programmers problem shows the site and its level, and no tier mark', async () => {
  const s = await show({ 'tab.current': ok(PG) })
  assert.equal(s.view.find({ type: 'Heading' })?.text, '42748 K번째수')
  assert.ok(text(s).includes('프로그래머스 · Lv. 1'))
  assert.equal(s.view.find({ type: 'Image' }), null)
  await done(s)
  const n = await show({ 'tab.current': ok(PG_NEW) })
  assert.ok(text(n).includes('프로그래머스') && !text(n).includes('Lv.'))
  await done(n)
})

test('a new Programmers problem asks for the level after [풀기], and sends the level picked', async () => {
  const s = await show({ 'tab.current': ok(PG_NEW), 'solve.start': (i: { level?: unknown }) => (i.level !== undefined ? MADE : no('level-required', '레벨을 고르세요.')) })
  const options = s.view.find({ type: 'Select', label: '언어' })?.props.options as { value: string }[] | undefined
  assert.deepEqual(options?.map((o) => o.value), ['cpp', 'python', 'java', 'javascript'])
  assert.equal(s.view.find({ type: 'Select', label: '레벨' }), null)
  await s.view.press(button('풀기'))
  assert.equal(s.view.find({ type: 'Select', label: '등급' }), null)
  await s.view.select({ type: 'Select', label: '레벨' }, '1')
  await s.view.press(button('풀기'))
  assert.deepEqual(s.of('solve.start'), [{ root: '/ws', site: 'programmers', id: '42748', language: 'cpp' }, { root: '/ws', site: 'programmers', id: '42748', level: 1, language: 'cpp' }])
  await done(s)
})

test('"모름" is sent as unknown', async () => {
  const s = await show({ 'tab.current': ok(PG_NEW), 'solve.start': (i: { level?: unknown }) => (i.level !== undefined ? MADE : no('level-required', '레벨을 고르세요.')) })
  await s.view.press(button('풀기'))
  await s.view.select({ type: 'Select', label: '레벨' }, 'unknown')
  await s.view.press(button('풀기'))
  assert.equal((s.of('solve.start').at(-1) as { level?: unknown }).level, 'unknown')
  await done(s)
})

test('a remembered C is shown as C++ on Programmers, and is not sent', async () => {
  const s = await show({ 'tab.current': ok({ ...PG_NEW, language: 'c' }), 'solve.start': MADE })
  assert.equal(s.view.valueOf({ type: 'Select', label: '언어' }), 'cpp')
  await s.view.press(button('풀기'))
  assert.deepEqual(s.of('solve.start'), [{ root: '/ws', site: 'programmers', id: '42748' }])
  await done(s)
})

test('the large button goes [풀기], [예제 추가], [실행], and Programmers samples are never fetched', async () => {
  const at = async (v: PanelView) => {
    const s = await show({ 'tab.current': ok(v) })
    const found = buttons(s)
    await done(s)
    return found
  }
  assert.ok((await at(PG_NEW)).includes('풀기'))
  const empty = await at(PG_EMPTY)
  assert.ok(empty.includes('예제 추가') && !empty.includes('예제 가져오기') && !empty.includes('예제 직접 추가'), empty.join())
  const ready = await at(PG)
  assert.ok(ready.includes('실행') && ready.includes('예제 직접 추가') && !ready.includes('예제 다시 가져오기'), ready.join())
})

test('adding a Programmers sample takes arguments and a result; a table row goes to the worker as it is', async () => {
  const s = await show({ 'tab.current': ok(PG_EMPTY), 'samples.save': ok({ saved: ['u1.in', 'u1.out'], view: PG }) })
  await s.view.press(button('예제 추가'))
  assert.ok(text(s).includes('예: 인자') && text(s).includes('결과를 비우면 비교하지 않습니다'))
  await s.view.type({ type: 'Textarea', label: '인자' }, '[1, 2], [[1]]')
  await s.view.type({ type: 'Textarea', label: '결과' }, '[3]')
  await s.view.press(button('저장'))
  await s.view.press(icon('예제 직접 추가'))
  // Typed key by key, a row is never split on the way; the worker splits it when it is saved.
  await s.view.type({ type: 'Textarea', label: '인자' }, '[1, 2]\t[[1]]\t[3]')
  assert.equal(s.view.valueOf({ type: 'Textarea', label: '결과' }), '')
  await s.view.press(button('저장'))
  assert.deepEqual(s.of('samples.save'), [
    { root: '/ws', site: 'programmers', id: '42748', input: '[1, 2], [[1]]', output: '[3]' },
    { root: '/ws', site: 'programmers', id: '42748', input: '[1, 2]\t[[1]]\t[3]', output: '' },
  ])
  await done(s)
})

test('what a solution printed is shown as 출력, and a difference has no line number', async () => {
  const results = [R({ name: 'u1', output: 'i=0 j=4' }), R({ name: 'u2', status: 'diff', expected: '[5]', actual: '[6]' })]
  const s = await show({ 'tab.current': ok(PG), 'run.start': ok<RunView>({ ...PG_RAN, results }) })
  await s.view.press(button('실행'))
  assert.deepEqual(s.of('run.start'), [{ root: '/ws', site: 'programmers', id: '42748' }])
  for (const part of ['출력', 'i=0 j=4', '다름', '[5]', '[6]', '기대 결과 없음']) assert.ok(text(s).includes(part), part)
  assert.equal(text(s).includes('번째 줄'), false)
  await done(s)
})

test('a draft, a level asked for and a note do not follow to the other site', async () => {
  let shown: PanelView = PG_NEW
  const s = await show({ 'tab.current': () => ok(shown), 'solve.start': no('level-required', '레벨을 고르세요.') })
  await s.view.press(button('풀기'))
  assert.ok(s.view.find({ type: 'Select', label: '레벨' }) !== null && text(s).includes('레벨을 고르세요'))
  shown = BOJ_SAME
  await s.view.press(icon('다시 확인'))
  assert.equal(s.view.find({ type: 'Select', label: '레벨' }), null)
  assert.equal(s.view.find({ type: 'Select', label: '등급' }), null)
  assert.equal(text(s).includes('레벨을 고르세요'), false)
  // A sample being typed for one site's problem is dropped when the other site's comes in front.
  shown = PG_EMPTY
  await s.view.press(icon('다시 확인'))
  await s.view.press(button('예제 추가'))
  await s.view.type({ type: 'Textarea', label: '인자' }, '[1]')
  shown = { ...BOJ_SAME, source: VIEW.source, samples: [] }
  await s.view.press(icon('다시 확인'))
  assert.equal(s.view.find({ type: 'Textarea' }), null)
  await done(s)
})

test('a run is shown only for the same site and number', async () => {
  const boj = await show({ 'tab.current': ok({ ...PG, run: { ...RAN, id: '42748', path: PG_FILE, results: [R({ name: 'u1' })] } }) })
  assert.equal(boj.view.find({ type: 'Badge' }), null)
  await done(boj)
  const mine = await show({ 'tab.current': ok({ ...PG, run: { ...PG_RAN, results: [R({ name: 'u1' })] } }) })
  assert.ok(mine.view.find({ type: 'Badge' }) !== null)
  await done(mine)
})

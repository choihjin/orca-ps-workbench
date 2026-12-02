// `orca plugin check` renders the panel once per scenario. The answers are made up here, so no scenario reads a workspace,
// starts a program or asks the Orca CLI.
import { defineCheck } from 'orca/testing'
import type { PanelView, SampleResultView } from './protocol'

const SAVED = 1_795_000_000_000
const PG_FILE = '프로그래머스/lv1/42748.\u2005K번째수/K번째수.cpp'
const base: PanelView = {
  root: '/example/PS', problem: { site: 'boj', id: '15649', title: 'N과 M (1)', level: 8 }, hint: null, reason: null, issue: null, run: null, language: 'cpp',
  layout: { kind: 'hub', base: '', auto: true }, layoutIssue: null,
  source: { path: '복습/15649.cpp', exists: true, savedAt: SAVED, needsTier: false, choices: [], makesFile: false },
  samples: [{ name: '1', hasOutput: true }, { name: '2', hasOutput: true }, { name: '3', hasOutput: true }, { name: 'u1', hasOutput: true }],
}
const result = (name: string, o: Partial<SampleResultView> = {}): SampleResultView => ({ name, status: 'pass', exitCode: 0, signal: null, stderr: '', ...o })
const answer = (view: PanelView) => ({ requests: { 'tab.current': { ok: true as const, value: view } } })

export default defineCheck({
  'no-tab': answer({ ...base, problem: null, hint: 'none', source: null, samples: [] }),
  'bad-layout': answer({ ...base, layout: null, layoutIssue: '설정의 폴더 값을 쓸 수 없습니다: ../x. Orca 설정 > PS Workbench에서 고치세요.', source: null, samples: [] }),
  simple: answer({
    ...base, problem: { site: 'boj', id: '11657', title: '타임머신', level: 12 }, layout: { kind: 'simple', base: 'boj', auto: true }, samples: [],
    source: { path: 'boj/11657.cpp', exists: false, savedAt: null, needsTier: false, choices: [], makesFile: true },
  }),
  new: answer({ ...base, problem: { site: 'boj', id: '14888', title: '연산자 끼워넣기', level: null }, source: { path: null, exists: false, savedAt: null, needsTier: true, choices: [], makesFile: true }, samples: [] }),
  'no-samples': answer({ ...base, samples: [] }),
  ready: answer(base),
  results: answer({
    ...base,
    run: {
      at: SAVED, root: base.root, site: 'boj', id: '15649', path: '복습/15649.cpp', savedAt: SAVED, running: false,
      results: [result('1'), result('2', { status: 'diff', line: 3, expected: '1 4', actual: '1 3' }), result('3', { status: 'timeout', exitCode: null, signal: 'SIGKILL' }), result('u1')],
    },
  }),
  'new-python': answer({
    ...base, problem: { site: 'boj', id: '11657', title: '타임머신', level: 12 }, language: 'python',
    source: { path: '백준/Gold/11657.\u2005타임머신/타임머신.py', exists: false, savedAt: null, needsTier: false, choices: [], makesFile: true },
  }),
  segv: answer({
    ...base, language: 'python', source: { ...base.source!, path: '복습/15649.py' },
    run: {
      at: SAVED, root: base.root, site: 'boj', id: '15649', path: '복습/15649.py', savedAt: SAVED, running: false,
      results: [result('1'), result('2', { status: 'runtime', exitCode: null, signal: 'SIGSEGV' }), result('3'), result('u1')],
    },
  }),
  'pg-new': answer({
    ...base, problem: { site: 'programmers', id: '42748', title: 'K번째수', level: null }, layout: { site: 'programmers', kind: 'hub', base: '', auto: true },
    source: { path: null, exists: false, savedAt: null, needsTier: true, choices: [], makesFile: true }, samples: [],
  }),
  'pg-results': answer({
    ...base, problem: { site: 'programmers', id: '42748', title: 'K번째수', level: 1 }, layout: { site: 'programmers', kind: 'hub', base: '', auto: true },
    source: { path: PG_FILE, exists: true, savedAt: SAVED, needsTier: false, choices: [], makesFile: false },
    samples: [{ name: 'u1', hasOutput: true }, { name: 'u2', hasOutput: true }, { name: 'u3', hasOutput: true }],
    run: {
      at: SAVED, root: base.root, site: 'programmers', id: '42748', path: PG_FILE, savedAt: SAVED, running: false,
      results: [
        result('u1', { output: 'i=0 j=4 k=2\n' }),
        result('u2', { status: 'diff', expected: '[5, 6, 3]', actual: '[5, 6, 4]' }),
        result('u3', { status: 'runtime', stderr: 'solution이 값을 돌려주기 전에 프로그램이 끝났습니다(결과 파일 없음).' }),
      ],
    },
  }),
})

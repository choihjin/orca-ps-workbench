import { assert, test } from 'orca/testing'
import { harnessFor, NODE_PACKAGE, STDOUT_SYNC, STDOUT_SYNC_FILE } from './harness'
import { readSignature, type TypedSignature } from './signature'

const CPP = '#include <vector>\nusing namespace std;\nint solution(vector<vector<int>> grid) {\n  return 0;\n}'
const JAVA = 'class Solution {\n  public long[] solution(int[][] grid, String s, long n) {\n    return null;\n  }\n}'
const signature = (language: 'cpp' | 'java', source: string): TypedSignature => {
  const r = readSignature(language, source)
  if ('error' in r) throw new Error(r.error)
  return r
}
const file = (h: ReturnType<typeof harnessFor>, name: string): string => {
  const f = h.files.find((x) => x.name === name)
  if (f === undefined) throw new Error(`no ${name} in ${h.files.map((x) => x.name).join(', ')}`)
  return f.content
}

test('C++: the person\'s code, then a main that reads each parameter of solution and writes what it returns', () => {
  const h = harnessFor('cpp', CPP, signature('cpp', CPP))
  assert.equal(h.main, 'Main.cpp')
  assert.deepEqual(h.files.map((f) => f.name), ['Main.cpp'])
  const main = file(h, 'Main.cpp')
  assert.ok(main.startsWith(`${CPP}\n`), 'the code comes first, so its line numbers stay')
  assert.ok(main.includes('int main(int argc, char** argv)'))
  // The parameters are read in order, each by the type solution declares.
  assert.ok(main.includes('ps_workbench::run(solution, '))
  assert.ok(/\(\(sep<I>\(in\), read\(in, std::get<I>\(args\)\)\), \.\.\.\)/.test(main))
  assert.ok(main.includes('max_digits10'))
})

test('Java: Solution.java as it is, and Main.java calling new Solution().solution(...) with a reader per parameter', () => {
  const h = harnessFor('java', JAVA, signature('java', JAVA))
  assert.equal(h.main, 'Main.java')
  assert.deepEqual(h.files.map((f) => f.name), ['Solution.java', 'Main.java'])
  assert.equal(file(h, 'Solution.java'), JAVA)
  const main = file(h, 'Main.java')
  assert.ok(main.includes('public class Main'))
  assert.ok(main.includes('int[][] a0 = r_int_2(in);'))
  assert.ok(main.includes('String a1 = r_String(in);'))
  assert.ok(main.includes('long a2 = r_long(in);'))
  assert.ok(main.includes('new Solution().solution(a0, a1, a2)'))
  assert.ok(main.includes('static int[][] r_int_2(In in)') && main.includes('static int[] r_int_1(In in)'))
  assert.ok(!/\\u(?![0-9a-fA-F]{4})/.test(main.replace(/\\\\u/g, '')), 'no stray unicode escape for javac to trip on')
})

test('Java needs the shape', () => {
  assert.throws(() => harnessFor('java', JAVA, null))
})

test('Python and JavaScript: call solution with the arguments and write the result to the file given', () => {
  const py = harnessFor('python', 'def solution(a, b):\n    return a', null)
  assert.equal(py.main, 'Main.py')
  const pyMain = file(py, 'Main.py')
  assert.ok(pyMain.startsWith('def solution(a, b):\n    return a\n'))
  assert.ok(pyMain.includes('solution(*') && pyMain.includes('sys.argv[1]'))
  const js = harnessFor('javascript', 'function solution(a) { return a }', null)
  assert.equal(js.main, 'Main.js')
  assert.deepEqual(js.files.map((f) => f.name).sort(), ['Main.js', 'package.json', STDOUT_SYNC_FILE].sort())
  const jsMain = file(js, 'Main.js')
  assert.ok(jsMain.startsWith('function solution(a) { return a }\n'))
  assert.ok(jsMain.includes('solution(...') && jsMain.includes('process.argv[2]'))
  assert.equal(file(js, 'package.json'), NODE_PACKAGE)
  assert.equal(file(js, STDOUT_SYNC_FILE), STDOUT_SYNC)
})

import { assert, test } from 'orca/testing'
import { isPlaceholderOnly, PLACEHOLDER_TEXT, placeholderFor, readSignature, SOURCE_TEXT, type TypedSignature, type ValueType } from './signature'

const int: ValueType = { kind: 'int' }
const long: ValueType = { kind: 'long' }
const str: ValueType = { kind: 'string' }
const arr = (of: ValueType): ValueType => ({ kind: 'array', of })
const sig = (language: 'cpp' | 'java', source: string): TypedSignature => {
  const r = readSignature(language, source)
  if ('error' in r) throw new Error(r.error)
  return r
}
const error = (language: 'cpp' | 'java', source: string): { error: string; line?: number } => {
  const r = readSignature(language, source)
  if (!('error' in r)) throw new Error(`no error: ${JSON.stringify(r)}`)
  return r
}

// Starter code of the shape the site gives (made up here: a function of a 2D grid of cells).
const CPP_STARTER = `#include <string>
#include <vector>

using namespace std;

int solution(vector<vector<int>> cells) {
    int answer = 0;
    return answer;
}`
const JAVA_STARTER = `class Solution {
    public int solution(int[][] cells) {
        int answer = 0;
        return answer;
    }
}`

test('the starter code of each language', () => {
  assert.deepEqual(sig('cpp', CPP_STARTER), { params: [{ name: 'cells', type: arr(arr(int)) }], returns: int })
  assert.deepEqual(sig('java', JAVA_STARTER), { params: [{ name: 'cells', type: arr(arr(int)) }], returns: int })
})

test('C++ shapes', () => {
  assert.deepEqual(sig('cpp', 'vector<int> solution(vector<int> array, vector<vector<int>> commands) {\n return {};\n}'), {
    params: [{ name: 'array', type: arr(int) }, { name: 'commands', type: arr(arr(int)) }], returns: arr(int),
  })
  assert.deepEqual(sig('cpp', 'std::vector<std::string>\nsolution(\n  const std::vector<std::string>& names,\n  long long k,\n  vector<vector<int> > &m)\n{\n}'), {
    params: [{ name: 'names', type: arr(str) }, { name: 'k', type: long }, { name: 'm', type: arr(arr(int)) }], returns: arr(str),
  })
  // A preprocessor line right before the function is not part of what it returns.
  assert.deepEqual(sig('cpp', '#include <vector>\n#define SOLVE \\\n  solution(x) {\nint solution(std::vector<int> a) { return 0; }'), { params: [{ name: 'a', type: arr(int) }], returns: int })
  const returns = (t: string) => sig('cpp', `${t} solution(int n) { return {}; }`).returns
  assert.deepEqual([returns('long long'), returns('long'), returns('double'), returns('bool'), returns('string'), returns('char')],
    [long, long, { kind: 'double' }, { kind: 'bool' }, str, { kind: 'char' }])
})

test('Java shapes', () => {
  assert.deepEqual(sig('java', 'class Solution {\n  public int[] solution(int[] array, int[][] commands) {\n    return null;\n  }\n}'), {
    params: [{ name: 'array', type: arr(int) }, { name: 'commands', type: arr(arr(int)) }], returns: arr(int),
  })
  assert.deepEqual(sig('java', 'public class Solution {\n  public String[] solution(String[] a, long n, boolean b, char c, double d, final int x[]) { return a; }\n}'), {
    params: [{ name: 'a', type: arr(str) }, { name: 'n', type: long }, { name: 'b', type: { kind: 'bool' } }, { name: 'c', type: { kind: 'char' } }, { name: 'd', type: { kind: 'double' } }, { name: 'x', type: arr(int) }],
    returns: arr(str),
  })
  assert.deepEqual(sig('java', 'class Solution {\n  public long solution(int n) throws Exception {\n    return solution(n - 1);\n  }\n}').returns, long)
})

test('solution in comments and strings is not the function', () => {
  const cpp = `// int solution(pair<int,int> p) {}\n/* string solution(map<int,int> m) { */\nconst char* s = "int solution(float f) {";\n${CPP_STARTER}`
  assert.deepEqual(sig('cpp', cpp).params.map((p) => p.name), ['cells'])
  const java = `// solution(List<Integer> x) {\nclass Solution {\n  String t = "int solution(Integer x) {";\n  char q = '"';\n  public int solution(int[][] cells) { return 0; }\n}`
  assert.deepEqual(sig('java', java).params.map((p) => p.name), ['cells'])
})

test('calls and declarations without a body are not the function', () => {
  const cpp = `int solution(int n);\nint helper(int n) { return solution(n); }\nint solution(int n) {\n  if (solution(n - 1)) { return 1; }\n  return 0;\n}`
  assert.deepEqual(sig('cpp', cpp), { params: [{ name: 'n', type: int }], returns: int })
})

test('what cannot be run says why', () => {
  const missing = 'solution 함수를 찾지 못했습니다(입출력형 문제는 로컬 실행을 지원하지 않습니다)'
  assert.equal(error('cpp', '#include <cstdio>\nint main() { return 0; }').error, missing)
  assert.equal(error('java', 'import java.util.*;\npublic class Main { public static void main(String[] a) {} }').error, missing)
  const two = error('cpp', 'int solution(int a) { return a; }\nint solution(long long a) { return 0; }')
  assert.ok(two.error.includes('여럿') && two.line === 2, JSON.stringify(two))
  const pair = error('cpp', '#include <vector>\nusing namespace std;\nint solution(vector<int> a,\n  pair<int,int> p) {\n  return 0;\n}')
  assert.ok(pair.line === 4 && pair.error.includes('pair<int,int>') && pair.error.includes('4번째 줄'), JSON.stringify(pair))
  const list = error('java', 'import java.util.*;\nclass Solution {\n  public int solution(List<Integer> xs) { return 0; }\n}')
  assert.ok(list.line === 3 && list.error.includes('List<Integer>'), JSON.stringify(list))
  assert.ok(error('java', 'class Solution {\n  public Integer solution(int x) { return x; }\n}').error.includes('Integer'))
  assert.ok(error('cpp', 'void solution(int x) {\n}').error.includes('void'))
})

test('a file with only the starting note is told apart', () => {
  assert.equal(isPlaceholderOnly(`// ${PLACEHOLDER_TEXT}\n`), true)
  assert.equal(isPlaceholderOnly(`﻿  # ${PLACEHOLDER_TEXT}  \n\n`), true)
  assert.equal(isPlaceholderOnly(`// ${PLACEHOLDER_TEXT}\nint solution(int a) { return a; }`), false)
  assert.equal(isPlaceholderOnly(''), false)
  assert.equal(isPlaceholderOnly(CPP_STARTER), false)
  // What a new file starts with now, the source alone, and the one-line note of an older file are all still nothing to run.
  for (const language of ['cpp', 'java', 'python', 'javascript']) assert.equal(isPlaceholderOnly(placeholderFor(language)), true, language)
  assert.equal(isPlaceholderOnly(`// ${SOURCE_TEXT}\n`), true)
  assert.equal(isPlaceholderOnly('// 프로그래머스 편집기의 초기 코드를 여기에 붙여 넣으세요.\n'), true)
  assert.equal(isPlaceholderOnly(`${placeholderFor('cpp')}${CPP_STARTER}`), false)
})

test('a new file names its source for when the solution is published', () => {
  assert.equal(placeholderFor('cpp'), `// ${SOURCE_TEXT}\n// ${PLACEHOLDER_TEXT}\n`)
  assert.equal(placeholderFor('python'), `# ${SOURCE_TEXT}\n# ${PLACEHOLDER_TEXT}\n`)
  assert.ok(SOURCE_TEXT.includes('https://school.programmers.co.kr/learn/challenges') && SOURCE_TEXT.includes('프로그래머스 코딩 테스트 연습'))
  // The starter code pasted under it still reads as its shape.
  assert.deepEqual(sig('cpp', `${placeholderFor('cpp')}${CPP_STARTER}`).params.map((p) => p.name), ['cells'])
  assert.deepEqual(sig('java', `${placeholderFor('java')}${JAVA_STARTER}`).params.map((p) => p.name), ['cells'])
})

test('no parameters, unnamed ones, and a solution of another Java class', () => {
  assert.deepEqual(sig('cpp', 'int solution(void) {\n  return 7;\n}'), { params: [], returns: int })
  assert.deepEqual(sig('cpp', 'int solution() {\n  return 7;\n}'), { params: [], returns: int })
  assert.deepEqual(sig('cpp', 'int solution(int, vector<int>) {\n  return 7;\n}'), { params: [{ name: '', type: int }, { name: '', type: arr(int) }], returns: int })
  const helper = 'class Helper {\n  int solution(int x) { return x; }\n}\nclass Solution {\n  public int solution(int[] a) { return 0; }\n}'
  assert.deepEqual(sig('java', helper), { params: [{ name: 'a', type: arr(int) }], returns: int })
  assert.equal(error('java', 'class Helper {\n  int solution(int x) { return x; }\n}').error, 'solution 함수를 찾지 못했습니다(입출력형 문제는 로컬 실행을 지원하지 않습니다)')
})

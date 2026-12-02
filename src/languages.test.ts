import { assert, test } from 'orca/testing'
import { CODE_EXTENSIONS, DEFAULT_LANGUAGE, isLanguageId, languageById, languageOfPath, LANGUAGES } from './languages'

test('the five languages, in order, with their names', () => {
  assert.deepEqual(LANGUAGES.map((l) => [l.id, l.label, l.ext, l.reviewExt, [...l.readsAs]]), [
    ['cpp', 'C++17', 'cc', 'cpp', ['cc', 'cpp']],
    ['c', 'C11', 'c', 'c', ['c']],
    ['python', 'Python 3', 'py', 'py', ['py']],
    ['java', 'Java 11', 'java', 'java', ['java']],
    ['javascript', 'JavaScript (Node.js)', 'js', 'js', ['js']],
  ])
  assert.deepEqual([...CODE_EXTENSIONS], ['cc', 'cpp', 'c', 'py', 'java', 'js'])
  assert.equal(DEFAULT_LANGUAGE, 'cpp')
  assert.equal(languageById('java').label, 'Java 11')
})

test('languageOfPath goes by the extension alone', () => {
  const id = (path: string) => languageOfPath(path)?.id ?? null
  assert.deepEqual([id('백준/Gold/1. A/A.cc'), id('복습/1.cpp'), id('x.py'), id('a/b.c'), id('M.java'), id('m.js')], ['cpp', 'cpp', 'python', 'c', 'java', 'javascript'])
  assert.deepEqual(['x.PY', 'x.ts', 'x', 'x.cc.bak', '.cc', 'a/.py', 'a.b/c'].map(id), [null, null, null, null, null, null, null])
})

test('isLanguageId knows the five and nothing else', () => {
  assert.deepEqual(['cpp', 'c', 'python', 'java', 'javascript'].map(isLanguageId), [true, true, true, true, true])
  assert.deepEqual(['kotlin', 42, null, undefined, 'CPP', ''].map(isLanguageId), [false, false, false, false, false, false])
})

test('templates are what the design says', () => {
  const t = (id: Parameters<typeof languageById>[0]) => languageById(id).template
  assert.equal(t('cpp'), '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n\n}\n')
  assert.ok(t('c').includes('#include <stdio.h>') && t('c').includes('int main(void)'))
  assert.ok(t('python').includes('import sys') && t('python').includes('input = sys.stdin.readline'))
  assert.ok(t('java').includes('public class Main') && t('java').includes('BufferedReader'))
  assert.ok(t('javascript').includes("readFileSync('/dev/stdin', 'utf8')"))
})

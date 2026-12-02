// The languages a solution can be written in: the extension of a new file, the files run as each, and how a new file begins.
// Extensions follow BaekjoonHub (its scripts/baekjoon/variables.js); a C++ review file keeps the .cpp it always had.
import type { LanguageId } from './protocol'

export type Language = {
  id: LanguageId
  label: string
  /** A new file in a 백준 folder. */
  ext: string
  /** A new file in the review folder. */
  reviewExt: string
  /** Files run as this language. */
  readsAs: readonly string[]
  template: string
}

const CPP = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

}
`
const C = `#include <stdio.h>

int main(void) {

    return 0;
}
`
const PYTHON = `import sys
input = sys.stdin.readline

`
const JAVA = `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));

    }
}
`
const JAVASCRIPT = `const lines = require('fs').readFileSync('/dev/stdin', 'utf8').trim().split('\\n')

`

export const LANGUAGES: readonly Language[] = [
  { id: 'cpp', label: 'C++17', ext: 'cc', reviewExt: 'cpp', readsAs: ['cc', 'cpp'], template: CPP },
  { id: 'c', label: 'C11', ext: 'c', reviewExt: 'c', readsAs: ['c'], template: C },
  { id: 'python', label: 'Python 3', ext: 'py', reviewExt: 'py', readsAs: ['py'], template: PYTHON },
  { id: 'java', label: 'Java 11', ext: 'java', reviewExt: 'java', readsAs: ['java'], template: JAVA },
  { id: 'javascript', label: 'JavaScript (Node.js)', ext: 'js', reviewExt: 'js', readsAs: ['js'], template: JAVASCRIPT },
]
export const DEFAULT_LANGUAGE: LanguageId = 'cpp'
export const CODE_EXTENSIONS: readonly string[] = LANGUAGES.flatMap((l) => l.readsAs)

export function isLanguageId(v: unknown): v is LanguageId {
  return LANGUAGES.some((l) => l.id === v)
}

export function languageById(id: LanguageId): Language {
  return LANGUAGES.find((l) => l.id === id)!
}

export function languageOfPath(path: string): Language | null {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return null
  const ext = name.slice(dot + 1)
  return LANGUAGES.find((l) => l.readsAs.includes(ext)) ?? null
}

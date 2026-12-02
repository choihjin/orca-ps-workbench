// The plugin must never talk to a site itself: pages are read only through the Orca CLI, on a press.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'

export const FORBIDDEN = [
  /\bfetch\s*\(/, /['"](?:node:)?(?:https?|http2|net|tls|dgram|dns(?:\/promises)?|inspector)['"]/,
  /\bWebSocket\b/, /\bEventSource\b/, /XMLHttpRequest/, /sendBeacon/,
]
const SRC = join(process.cwd(), 'src')

test('src has no network code', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && f !== 'no-network.test.ts')
  assert.ok(files.length >= 4, `only ${files.length} files were checked`)
  for (const file of files) {
    const text = readFileSync(join(SRC, file), 'utf8')
    for (const re of FORBIDDEN) assert.ok(!re.test(text), `${file} matches ${re}`)
  }
})

test('the check sees every way in', () => {
  for (const code of ["fetch('x')", 'import a from "https"', "require('node:http2')", "import 'node:tls'", "await import('dgram')", 'new EventSource(u)', 'new WebSocket(u)', "import 'node:net'"]) {
    assert.ok(FORBIDDEN.some((re) => re.test(code)), code)
  }
})

export type CompareResult = { equal: true } | { equal: false; line: number; expected: string; actual: string }

const SHOWN = 200
const cut = (line: string): string => (line.length > SHOWN ? `${line.slice(0, SHOWN)}…` : line)

// Counted from the end: a pattern for this takes quadratic time on a long run of spaces, which a program may print.
function withoutTail(line: string): string {
  let end = line.length
  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t' || line[end - 1] === '\r')) end -= 1
  return line.slice(0, end)
}

// As judges do: spaces at the end of a line and blank lines at the end do not count.
function linesOf(text: string): string[] {
  const lines = text.split('\n').map(withoutTail)
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

export function compareOutput(expected: string, actual: string): CompareResult {
  const e = linesOf(expected)
  const a = linesOf(actual)
  for (let i = 0; i < Math.max(e.length, a.length); i += 1) {
    if (e[i] !== a[i]) return { equal: false, line: i + 1, expected: cut(e[i] ?? ''), actual: cut(a[i] ?? '') }
  }
  return { equal: true }
}

// The program that runs a Programmers `solution`: the person's code with a part that reads the sample's arguments (a JSON
// array on standard input), calls `solution` with them, and writes what it returns as JSON to the file named by the first
// argument. Standard output stays the person's, so nothing they print can change the verdict.
import type { TypedSignature, ValueType } from './signature'

export type HarnessLanguage = 'cpp' | 'java' | 'python' | 'javascript'
/** `main`: the file that is compiled or run. */
export type HarnessFiles = { files: { name: string; content: string }[]; main: string }

/** Read by Node before a solution: on macOS it writes to a pipe without waiting, so an early process.exit() would cut the output. */
export const STDOUT_SYNC = "for (const s of [process.stdout, process.stderr]) if (s._handle && typeof s._handle.setBlocking === 'function') s._handle.setBlocking(true)\n"
export const STDOUT_SYNC_FILE = 'stdout-sync.cjs'
/** Node takes the nearest package.json above a file; this one says CommonJS, as the judges run it. */
export const NODE_PACKAGE = '{"type":"commonjs"}\n'

const HEAD = 'PS Workbench: calls solution with the sample\'s arguments (JSON on standard input) and writes what it returns as JSON to the file named by the first argument.'

// The parameter types come from `solution` itself (template deduction), so `long` and `long long`, `const&` and `&` stay
// as the person wrote them. Integers are read from their text into the declared type; past its range is an error.
const CPP = String.raw`
// ---- ${HEAD}
#include <fcntl.h>
#include <unistd.h>
#include <cerrno>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <iterator>
#include <limits>
#include <string>
#include <tuple>
#include <type_traits>
#include <utility>
#include <vector>
namespace ps_workbench {
struct In {
  std::string s;
  std::size_t i = 0;
};
[[noreturn]] inline void fail(const std::string& why) {
  std::fprintf(stderr, "PS Workbench: %s\n", why.c_str());
  std::exit(3);
}
inline void ws(In& in) {
  while (in.i < in.s.size() && (in.s[in.i] == ' ' || in.s[in.i] == '\t' || in.s[in.i] == '\n' || in.s[in.i] == '\r')) in.i++;
}
inline bool peek(In& in, char c) {
  ws(in);
  return in.i < in.s.size() && in.s[in.i] == c;
}
inline void expect(In& in, char c) {
  if (!peek(in, c)) fail(std::string("인자를 읽지 못했습니다: '") + c + "'가 와야 하는 자리입니다");
  in.i++;
}
template <std::size_t I> void sep(In& in) {
  if (I > 0) expect(in, ',');
}
inline std::string number(In& in) {
  ws(in);
  std::size_t b = in.i;
  while (in.i < in.s.size() && std::string("+-.0123456789eE").find(in.s[in.i]) != std::string::npos) in.i++;
  if (b == in.i) fail("인자를 읽지 못했습니다: 숫자가 와야 하는 자리입니다");
  return in.s.substr(b, in.i - b);
}
template <class T> T integer(In& in) {
  std::string t = number(in);
  if (t.find_first_of(".eE") != std::string::npos) fail("정수 자리에 정수가 아닌 값이 있습니다: " + t);
  errno = 0;
  char* end = nullptr;
  long long v = std::strtoll(t.c_str(), &end, 10);
  if (*end != '\0' || errno == ERANGE || v < (long long)std::numeric_limits<T>::min() || v > (long long)std::numeric_limits<T>::max())
    fail("정수가 타입의 범위를 넘습니다: " + t);
  return static_cast<T>(v);
}
inline void read(In& in, int& v) { v = integer<int>(in); }
inline void read(In& in, long& v) { v = integer<long>(in); }
inline void read(In& in, long long& v) { v = integer<long long>(in); }
inline void read(In& in, double& v) {
  std::string t = number(in);
  char* end = nullptr;
  v = std::strtod(t.c_str(), &end);
  if (*end != '\0') fail("실수를 읽지 못했습니다: " + t);
}
inline void read(In& in, bool& v) {
  ws(in);
  if (in.s.compare(in.i, 4, "true") == 0) {
    v = true;
    in.i += 4;
  } else if (in.s.compare(in.i, 5, "false") == 0) {
    v = false;
    in.i += 5;
  } else {
    fail("인자를 읽지 못했습니다: true나 false가 와야 하는 자리입니다");
  }
}
inline unsigned hex4(In& in) {
  if (in.i + 4 > in.s.size()) fail("u 이스케이프 뒤에 16진수 네 자리가 와야 합니다");
  unsigned v = 0;
  for (int k = 0; k < 4; k++) {
    char c = in.s[in.i++];
    v <<= 4;
    if (c >= '0' && c <= '9') v |= unsigned(c - '0');
    else if (c >= 'a' && c <= 'f') v |= unsigned(c - 'a' + 10);
    else if (c >= 'A' && c <= 'F') v |= unsigned(c - 'A' + 10);
    else fail("u 이스케이프 뒤에 16진수 네 자리가 와야 합니다");
  }
  return v;
}
inline void utf8(std::string& o, unsigned c) {
  if (c < 0x80) {
    o += char(c);
  } else if (c < 0x800) {
    o += char(0xC0 | (c >> 6));
    o += char(0x80 | (c & 0x3F));
  } else if (c < 0x10000) {
    o += char(0xE0 | (c >> 12));
    o += char(0x80 | ((c >> 6) & 0x3F));
    o += char(0x80 | (c & 0x3F));
  } else {
    o += char(0xF0 | (c >> 18));
    o += char(0x80 | ((c >> 12) & 0x3F));
    o += char(0x80 | ((c >> 6) & 0x3F));
    o += char(0x80 | (c & 0x3F));
  }
}
inline void read(In& in, std::string& v) {
  expect(in, '"');
  v.clear();
  for (;;) {
    if (in.i >= in.s.size()) fail("문자열이 닫히지 않았습니다");
    char c = in.s[in.i++];
    if (c == '"') return;
    if (c != '\\') {
      v += c;
      continue;
    }
    if (in.i >= in.s.size()) fail("문자열이 닫히지 않았습니다");
    char e = in.s[in.i++];
    switch (e) {
      case '"': v += '"'; break;
      case '\\': v += '\\'; break;
      case '/': v += '/'; break;
      case 'b': v += '\b'; break;
      case 'f': v += '\f'; break;
      case 'n': v += '\n'; break;
      case 'r': v += '\r'; break;
      case 't': v += '\t'; break;
      case 'u': {
        unsigned c1 = hex4(in);
        if (c1 >= 0xD800 && c1 <= 0xDBFF && in.s.compare(in.i, 2, "\\u") == 0) {
          std::size_t back = in.i;
          in.i += 2;
          unsigned c2 = hex4(in);
          if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
            utf8(v, 0x10000 + ((c1 - 0xD800) << 10) + (c2 - 0xDC00));
            break;
          }
          in.i = back;
        }
        utf8(v, c1);
        break;
      }
      default: fail(std::string("쓸 수 없는 이스케이프입니다: ") + e);
    }
  }
}
inline void read(In& in, char& v) {
  std::string t;
  read(in, t);
  if (t.size() != 1) fail("char 자리에는 한 글자(ASCII)짜리 문자열이 와야 합니다");
  v = t[0];
}
template <class T> void read(In& in, std::vector<T>& v) {
  expect(in, '[');
  v.clear();
  if (peek(in, ']')) {
    in.i++;
    return;
  }
  for (;;) {
    T x{};
    read(in, x);
    v.push_back(std::move(x));
    if (peek(in, ',')) {
      in.i++;
      continue;
    }
    expect(in, ']');
    return;
  }
}
inline void write(std::string& o, int v) { o += std::to_string(v); }
inline void write(std::string& o, long v) { o += std::to_string(v); }
inline void write(std::string& o, long long v) { o += std::to_string(v); }
inline void write(std::string& o, bool v) { o += v ? "true" : "false"; }
inline void write(std::string& o, double v) {
  if (std::isnan(v)) {
    o += "NaN";
    return;
  }
  if (std::isinf(v)) {
    o += v > 0 ? "Infinity" : "-Infinity";
    return;
  }
  // The fewest digits that read back as the same double, up to max_digits10.
  char buf[64];
  for (int p = 1; p <= std::numeric_limits<double>::max_digits10; p++) {
    std::snprintf(buf, sizeof buf, "%.*g", p, v);
    if (std::strtod(buf, nullptr) == v) break;
  }
  o += buf;
}
inline void write(std::string& o, const std::string& v) {
  o += '"';
  for (std::size_t k = 0; k < v.size(); k++) {
    unsigned char c = static_cast<unsigned char>(v[k]);
    // A lone surrogate read from \u escapes is kept as its three bytes (ED A0..BF xx): written back as the escape.
    if (c == 0xED && k + 2 < v.size() && (static_cast<unsigned char>(v[k + 1]) & 0xE0) == 0xA0) {
      unsigned u = 0xD000 | ((static_cast<unsigned char>(v[k + 1]) & 0x3F) << 6) | (static_cast<unsigned char>(v[k + 2]) & 0x3F);
      char b[8];
      std::snprintf(b, sizeof b, "\\u%04x", u);
      o += b;
      k += 2;
      continue;
    }
    switch (c) {
      case '"': o += "\\\""; break;
      case '\\': o += "\\\\"; break;
      case '\n': o += "\\n"; break;
      case '\r': o += "\\r"; break;
      case '\t': o += "\\t"; break;
      case '\b': o += "\\b"; break;
      case '\f': o += "\\f"; break;
      default:
        if (c < 0x20) {
          char b[8];
          std::snprintf(b, sizeof b, "\\u%04x", c);
          o += b;
        } else {
          o += char(c);
        }
    }
  }
  o += '"';
}
inline void write(std::string& o, char v) { write(o, std::string(1, v)); }
template <class T> void write(std::string& o, const std::vector<T>& v) {
  o += '[';
  for (std::size_t k = 0; k < v.size(); k++) {
    if (k > 0) o += ", ";
    typename std::vector<T>::const_reference x = v[k];
    write(o, x);
  }
  o += ']';
}
template <class R, class... A, std::size_t... I>
void call(R (*f)(A...), In& in, const char* path, std::index_sequence<I...>) {
  std::tuple<typename std::decay<A>::type...> args;
  expect(in, '[');
  ((sep<I>(in), read(in, std::get<I>(args))), ...);
  expect(in, ']');
  ws(in);
  if (in.i != in.s.size()) fail("인자를 읽지 못했습니다: 인자 뒤에 남는 글자가 있습니다");
  R r = std::apply(f, args);
  std::string o;
  write(o, r);
  // Made new, never opened where something already is.
  int fd = ::open(path, O_WRONLY | O_CREAT | O_EXCL, 0644);
  if (fd < 0) fail("결과 파일을 만들지 못했습니다");
  for (std::size_t done = 0; done < o.size();) {
    ssize_t n = ::write(fd, o.data() + done, o.size() - done);
    if (n <= 0) fail("결과 파일을 쓰지 못했습니다");
    done += static_cast<std::size_t>(n);
  }
  if (::close(fd) != 0) fail("결과 파일을 쓰지 못했습니다");
}
template <class R, class... A> void run(R (*f)(A...), In& in, const char* path) {
  call(f, in, path, std::index_sequence_for<A...>{});
}
}  // namespace ps_workbench
int main(int argc, char** argv) {
  if (argc < 2) return 2;
  ps_workbench::In in;
  in.s.assign(std::istreambuf_iterator<char>(std::cin), std::istreambuf_iterator<char>());
  ps_workbench::run(solution, in, argv[1]);
  return 0;
}
`

// Java reads `\u` followed by hex anywhere in a source file, comments included, so this text never has one.
const JAVA_TOP = String.raw`import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;

// ${HEAD}
public class Main {
  static final class Bad extends RuntimeException {
    Bad(String why) {
      super(why);
    }
  }

  static final class In {
    final String s;
    int i = 0;

    In(String s) {
      this.s = s;
    }

    void ws() {
      while (i < s.length() && " \t\n\r".indexOf(s.charAt(i)) >= 0) i++;
    }

    boolean peek(char c) {
      ws();
      return i < s.length() && s.charAt(i) == c;
    }

    void expect(char c) {
      if (!peek(c)) throw new Bad("'" + c + "'가 와야 하는 자리입니다");
      i++;
    }

    boolean comma() {
      if (!peek(',')) return false;
      i++;
      return true;
    }

    String number() {
      ws();
      int b = i;
      while (i < s.length() && "+-.0123456789eE".indexOf(s.charAt(i)) >= 0) i++;
      if (b == i) throw new Bad("숫자가 와야 하는 자리입니다");
      return s.substring(b, i);
    }

    void end() {
      ws();
      if (i != s.length()) throw new Bad("인자 뒤에 남는 글자가 있습니다");
    }
  }

  static int r_int(In in) {
    String t = in.number();
    try {
      return Integer.parseInt(t);
    } catch (NumberFormatException e) {
      throw new Bad("int가 아니거나 범위를 넘습니다: " + t);
    }
  }

  static long r_long(In in) {
    String t = in.number();
    try {
      return Long.parseLong(t);
    } catch (NumberFormatException e) {
      throw new Bad("long이 아니거나 범위를 넘습니다: " + t);
    }
  }

  static double r_double(In in) {
    String t = in.number();
    try {
      return Double.parseDouble(t);
    } catch (NumberFormatException e) {
      throw new Bad("실수를 읽지 못했습니다: " + t);
    }
  }

  static boolean r_boolean(In in) {
    in.ws();
    if (in.s.startsWith("true", in.i)) {
      in.i += 4;
      return true;
    }
    if (in.s.startsWith("false", in.i)) {
      in.i += 5;
      return false;
    }
    throw new Bad("true나 false가 와야 하는 자리입니다");
  }

  static String r_String(In in) {
    in.expect('"');
    StringBuilder b = new StringBuilder();
    for (;;) {
      if (in.i >= in.s.length()) throw new Bad("문자열이 닫히지 않았습니다");
      char c = in.s.charAt(in.i++);
      if (c == '"') return b.toString();
      if (c != '\\') {
        b.append(c);
        continue;
      }
      if (in.i >= in.s.length()) throw new Bad("문자열이 닫히지 않았습니다");
      char e = in.s.charAt(in.i++);
      switch (e) {
        case '"': b.append('"'); break;
        case '\\': b.append('\\'); break;
        case '/': b.append('/'); break;
        case 'b': b.append('\b'); break;
        case 'f': b.append('\f'); break;
        case 'n': b.append('\n'); break;
        case 'r': b.append('\r'); break;
        case 't': b.append('\t'); break;
        case 'u':
          if (in.i + 4 > in.s.length()) throw new Bad("u 이스케이프 뒤에 16진수 네 자리가 와야 합니다");
          try {
            b.append((char) Integer.parseInt(in.s.substring(in.i, in.i + 4), 16));
          } catch (NumberFormatException x) {
            throw new Bad("u 이스케이프 뒤에 16진수 네 자리가 와야 합니다");
          }
          in.i += 4;
          break;
        default: throw new Bad("쓸 수 없는 이스케이프입니다: " + e);
      }
    }
  }

  static char r_char(In in) {
    String t = r_String(in);
    if (t.length() != 1) throw new Bad("char 자리에는 한 글자짜리 문자열이 와야 합니다");
    return t.charAt(0);
  }

  static void str(StringBuilder o, String s) {
    o.append('"');
    for (int k = 0; k < s.length(); k++) {
      char c = s.charAt(k);
      switch (c) {
        case '"': o.append("\\\""); break;
        case '\\': o.append("\\\\"); break;
        case '\n': o.append("\\n"); break;
        case '\r': o.append("\\r"); break;
        case '\t': o.append("\\t"); break;
        case '\b': o.append("\\b"); break;
        case '\f': o.append("\\f"); break;
        default:
          if (Character.isHighSurrogate(c) && k + 1 < s.length() && Character.isLowSurrogate(s.charAt(k + 1))) {
            o.append(c).append(s.charAt(++k));
          } else if (c < 0x20 || Character.isSurrogate(c)) {
            o.append(String.format("\\u%04x", (int) c));
          } else {
            o.append(c);
          }
      }
    }
    o.append('"');
  }

  static void dbl(StringBuilder o, double d) {
    if (Double.isNaN(d)) o.append("NaN");
    else if (Double.isInfinite(d)) o.append(d > 0 ? "Infinity" : "-Infinity");
    else o.append(Double.toString(d));
  }

  static void w(StringBuilder o, Object v) {
    if (v == null) {
      o.append("null");
    } else if (v instanceof String) {
      str(o, (String) v);
    } else if (v instanceof Character) {
      str(o, String.valueOf((char) (Character) v));
    } else if (v instanceof Boolean || v instanceof Integer || v instanceof Long) {
      o.append(v);
    } else if (v instanceof Double) {
      dbl(o, (Double) v);
    } else if (v instanceof int[]) {
      int[] a = (int[]) v;
      o.append('[');
      for (int k = 0; k < a.length; k++) o.append(k > 0 ? ", " : "").append(a[k]);
      o.append(']');
    } else if (v instanceof long[]) {
      long[] a = (long[]) v;
      o.append('[');
      for (int k = 0; k < a.length; k++) o.append(k > 0 ? ", " : "").append(a[k]);
      o.append(']');
    } else if (v instanceof boolean[]) {
      boolean[] a = (boolean[]) v;
      o.append('[');
      for (int k = 0; k < a.length; k++) o.append(k > 0 ? ", " : "").append(a[k]);
      o.append(']');
    } else if (v instanceof double[]) {
      double[] a = (double[]) v;
      o.append('[');
      for (int k = 0; k < a.length; k++) {
        if (k > 0) o.append(", ");
        dbl(o, a[k]);
      }
      o.append(']');
    } else if (v instanceof char[]) {
      char[] a = (char[]) v;
      o.append('[');
      for (int k = 0; k < a.length; k++) {
        if (k > 0) o.append(", ");
        str(o, String.valueOf(a[k]));
      }
      o.append(']');
    } else if (v instanceof Object[]) {
      Object[] a = (Object[]) v;
      o.append('[');
      for (int k = 0; k < a.length; k++) {
        if (k > 0) o.append(", ");
        w(o, a[k]);
      }
      o.append(']');
    } else {
      throw new IllegalStateException("돌려준 값을 JSON으로 쓸 수 없습니다: " + v.getClass().getName());
    }
  }
`

const JAVA_SCALAR: Record<Exclude<ValueType['kind'], 'array'>, { name: string; boxed: string }> = {
  int: { name: 'int', boxed: 'Integer' },
  long: { name: 'long', boxed: 'Long' },
  double: { name: 'double', boxed: 'Double' },
  bool: { name: 'boolean', boxed: 'Boolean' },
  char: { name: 'char', boxed: 'Character' },
  string: { name: 'String', boxed: 'String' },
}

function baseOf(type: ValueType): { base: Exclude<ValueType['kind'], 'array'>; depth: number } {
  let depth = 0
  let t = type
  while (t.kind === 'array') {
    depth += 1
    t = t.of
  }
  return { base: t.kind, depth }
}

const javaSpelling = (type: ValueType): string => {
  const { base, depth } = baseOf(type)
  return `${JAVA_SCALAR[base].name}${'[]'.repeat(depth)}`
}
const readerName = (type: ValueType): string => {
  const { base, depth } = baseOf(type)
  return depth === 0 ? `r_${JAVA_SCALAR[base].name}` : `r_${JAVA_SCALAR[base].name}_${depth}`
}

function javaArrayReader(base: Exclude<ValueType['kind'], 'array'>, depth: number): string {
  const { name, boxed } = JAVA_SCALAR[base]
  const type = `${name}${'[]'.repeat(depth)}`
  const item = depth === 1 ? boxed : `${name}${'[]'.repeat(depth - 1)}`
  const inner = depth === 1 ? `r_${name}` : `r_${name}_${depth - 1}`
  return `
  static ${type} r_${name}_${depth}(In in) {
    in.expect('[');
    ArrayList<${item}> list = new ArrayList<>();
    if (!in.peek(']')) {
      do {
        list.add(${inner}(in));
      } while (in.comma());
    }
    in.expect(']');
    ${type} a = new ${name}[list.size()]${'[]'.repeat(depth - 1)};
    for (int k = 0; k < a.length; k++) a[k] = list.get(k);
    return a;
  }
`
}

function javaMain(signature: TypedSignature): string {
  const readers = new Set<string>()
  const parts: string[] = []
  for (const p of signature.params) {
    const { base, depth } = baseOf(p.type)
    for (let d = 1; d <= depth; d += 1) {
      const key = `${base}:${d}`
      if (!readers.has(key)) {
        readers.add(key)
        parts.push(javaArrayReader(base, d))
      }
    }
  }
  const reads = signature.params.flatMap((p, k) => [
    ...(k > 0 ? ["      in.expect(',');"] : []),
    `      ${javaSpelling(p.type)} a${k} = ${readerName(p.type)}(in);`,
  ])
  const names = signature.params.map((_, k) => `a${k}`).join(', ')
  return `${JAVA_TOP}${parts.join('')}
  public static void main(String[] args) throws Exception {
    In in = new In(new String(System.in.readAllBytes(), StandardCharsets.UTF_8));
    Object result;
    try {
      in.expect('[');
${reads.join('\n')}${reads.length > 0 ? '\n' : ''}      in.expect(']');
      in.end();
      result = new Solution().solution(${names});
    } catch (Bad e) {
      System.err.println("PS Workbench: 인자를 읽지 못했습니다: " + e.getMessage());
      System.exit(3);
      return;
    }
    StringBuilder o = new StringBuilder();
    w(o, result);
    Files.write(Paths.get(args[0]), o.toString().getBytes(StandardCharsets.UTF_8), StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
  }
}
`
}

const PYTHON = `

# ---- ${HEAD}
def _ps_workbench_main():
    import json as _json
    import sys as _sys
    # Python 3.11 and later refuse integers of more than 4300 digits unless told otherwise.
    if hasattr(_sys, 'set_int_max_str_digits'):
        _sys.set_int_max_str_digits(0)
    _args = _json.loads(_sys.stdin.buffer.read().decode('utf-8'))
    _solution = globals().get('solution')
    if not callable(_solution):
        _sys.stderr.write('PS Workbench: solution 함수를 찾지 못했습니다.\\n')
        _sys.exit(3)
    _result = _solution(*_args)
    _text = _json.dumps(_result)
    with open(_sys.argv[1], 'x', encoding='utf-8') as _file:
        _file.write(_text)


if __name__ == '__main__':
    _ps_workbench_main()
`

const JAVASCRIPT = `
// ---- ${HEAD}
;(function psWorkbenchMain() {
  const fs = require('fs')
  const args = JSON.parse(fs.readFileSync(0, 'utf8'))
  if (typeof solution !== 'function') {
    process.stderr.write('PS Workbench: solution 함수를 찾지 못했습니다.\\n')
    process.exitCode = 3
    return
  }
  // JSON.stringify writes NaN, Infinity and undefined as null, and an integer past 2^53 with rounded or exponent digits:
  // each is written as what it is (the number's exact integer).
  const write = (v) => {
    if (v === undefined) return 'undefined'
    if (typeof v === 'bigint') return v.toString()
    if (typeof v === 'number') {
      if (Number.isNaN(v)) return 'NaN'
      if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity'
      if (Number.isInteger(v) && !Number.isSafeInteger(v)) return BigInt(v).toString()
      return JSON.stringify(v)
    }
    if (Array.isArray(v)) return '[' + Array.from(v, write).join(', ') + ']'
    const text = JSON.stringify(v)
    return text === undefined ? 'undefined' : text
  }
  const result = solution(...args)
  fs.writeFileSync(process.argv[2], write(result), { flag: 'wx' })
})()
`

// The person's code comes first, so the line numbers in its errors stay as in the file.
const after = (source: string, part: string): string => `${source}${source.endsWith('\n') ? '' : '\n'}${part}`

export function harnessFor(language: HarnessLanguage, userSource: string, signature: TypedSignature | null): HarnessFiles {
  switch (language) {
    case 'cpp':
      return { files: [{ name: 'Main.cpp', content: after(userSource, CPP) }], main: 'Main.cpp' }
    case 'java':
      if (signature === null) throw new Error('Java의 실행 틀에는 solution의 모양이 필요합니다.')
      return { files: [{ name: 'Solution.java', content: userSource }, { name: 'Main.java', content: javaMain(signature) }], main: 'Main.java' }
    case 'python':
      return { files: [{ name: 'Main.py', content: after(userSource, PYTHON) }], main: 'Main.py' }
    case 'javascript':
      return {
        files: [
          { name: 'Main.js', content: after(userSource, JAVASCRIPT) },
          { name: STDOUT_SYNC_FILE, content: STDOUT_SYNC },
          { name: 'package.json', content: NODE_PACKAGE },
        ],
        main: 'Main.js',
      }
  }
}

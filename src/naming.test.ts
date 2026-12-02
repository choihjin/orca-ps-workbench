import { assert, test } from 'orca/testing'
import { languageById } from './languages'
import { newFilePath } from './layout'
import { folderSourcePath, isProblemId, isSafeName, isTitleName, TIERS, toHubName } from './naming'

const cpp = languageById('cpp')

// The expected names are those of folders BaekjoonHub made in the user's repository.
test('turns a title into a BaekjoonHub name', () => {
  assert.equal(toHubName('A+B - 3'), 'A＋B － 3')
  assert.equal(toHubName('N과 M (1)'), 'N과 M （1）')
  assert.equal(toHubName('불!'), '불！')
  assert.equal(toHubName('a, b? c. d/e'), 'a， b？ c． d／e')
})

test('follows the whole BaekjoonHub table', () => {
  assert.equal(toHubName('!%&()*+,-./:;<=>?@[\\]^_`{|}~ '), '！％＆（）＊＋，－．／：；＜＝＞？＠［＼］＾＿｀｛｜｝～\u2005')
  assert.equal(toHubName('a:b*[c]~_$#"\''), 'a：b＊［c］～＿$#"\'')
})

test('leaves other characters alone', () => {
  assert.equal(toHubName('$A ＋ B$'), '$A ＋ B$')
})

test('builds the file name inside a folder', () => {
  assert.equal(folderSourcePath('백준/Gold/1000.\u2005A＋B', 'A+B', cpp), '백준/Gold/1000.\u2005A＋B/A＋B.cc')
  assert.equal(folderSourcePath('x', 'A+B', languageById('javascript')), 'x/A＋B.js')
})

test('checks numbers, names and tiers', () => {
  for (const good of ['1', '1000', '123456']) assert.equal(isProblemId(good), true, good)
  for (const bad of ['', '1234567', '1a', '../1', ' 1', '1\n']) assert.equal(isProblemId(bad), false, JSON.stringify(bad))
  for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'a\u0007', 'a\u0000', 'a\u0085b', 'a\u202eb', 'a\u2066b', 'a\u200fb', 'x'.repeat(256)]) assert.deepEqual([isSafeName(bad), isTitleName(bad)], [false, false], JSON.stringify(bad))
  assert.equal(isSafeName('줄 세우기'), true)
  assert.deepEqual([...TIERS], ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ruby'])
})

test('a title leaves room for its number and extension', () => {
  assert.deepEqual(['가'.repeat(80), 'x'.repeat(241)].map(isTitleName), [true, true])
  assert.deepEqual(['가'.repeat(81), 'x'.repeat(242)].map(isTitleName), [false, false])
  for (const part of newFilePath({ kind: 'hub', base: '', auto: true }, '123456', 'x'.repeat(241), 'Platinum', languageById('java')).split('/')) assert.equal(isSafeName(part), true, part.slice(0, 20))
})

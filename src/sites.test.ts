import { assert, test } from 'orca/testing'
import { isProblemIdOf, siteOfUrl, titleOfProgrammers } from './sites'

test('the address tells the site and the number', () => {
  assert.deepEqual(siteOfUrl('https://school.programmers.co.kr/learn/courses/30/lessons/468381'), { site: 'programmers', id: '468381' })
  assert.deepEqual(siteOfUrl('https://programmers.co.kr/learn/courses/30/lessons/1?language=cpp#x'), { site: 'programmers', id: '1' })
  assert.deepEqual(siteOfUrl('https://www.acmicpc.net/problem/1000'), { site: 'boj', id: '1000' })
  for (const u of [
    'https://school.programmers.co.kr/learn/courses/30/lessons/abc', 'https://school.programmers.co.kr/learn/courses/30/lessons/12345678',
    'https://school.programmers.co.kr/learn/courses/30', 'http://school.programmers.co.kr/learn/courses/30/lessons/1',
    'https://programmers.co.kr.evil.net/learn/courses/30/lessons/1', 'https://school.programmers.co.kr:8443/learn/courses/30/lessons/1', 'not a url',
  ]) assert.equal(siteOfUrl(u), null, u)
})

test('numbers follow the rules of each site', () => {
  assert.deepEqual(['123456', '1234567'].map((id) => isProblemIdOf('boj', id)), [true, false])
  assert.deepEqual(['1234567', '12345678', '', 'a1'].map((id) => isProblemIdOf('programmers', id)), [true, false, false, false])
})

test('the name comes from the tab title', () => {
  assert.equal(titleOfProgrammers('코딩테스트 연습 - 기차 선로 | 프로그래머스 스쿨'), '기차 선로')
  assert.equal(titleOfProgrammers('  코딩테스트 연습 - A - B | 프로그래머스 스쿨 '), 'A - B')
  for (const t of ['', '프로그래머스 스쿨', '코딩테스트 연습 -  | 프로그래머스 스쿨', '기차 선로']) assert.equal(titleOfProgrammers(t), null, t)
})

test('only the public coding-test practice (course 30) is a Programmers problem', () => {
  for (const url of ['https://school.programmers.co.kr/learn/courses/332/lessons/1', 'https://school.programmers.co.kr/learn/courses/15009/lessons/121', 'https://school.programmers.co.kr/skill_checks/1', 'https://career.programmers.co.kr/learn/courses/30/lessons/1']) {
    assert.equal(siteOfUrl(url), null, url)
  }
  assert.equal(titleOfProgrammers('파이썬 입문 - 변수 | 프로그래머스 스쿨'), null)
})

test('an address with a user or a password is not a problem', () => {
  assert.equal(siteOfUrl('https://:pw@school.programmers.co.kr/learn/courses/30/lessons/1'), null)
  assert.equal(siteOfUrl('https://u:pw@www.acmicpc.net/problem/1000'), null)
})

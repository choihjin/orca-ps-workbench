import type { Language } from './languages'
import type { Tier } from './protocol'

export const TIERS: readonly Tier[] = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ruby']

// What BaekjoonHub does to a title (its scripts/util.js), so a folder made here is the one it would make.
export const SPACE = '\u2005'
const WIDE: ReadonlyMap<string, string> = new Map([
  [' ', SPACE],
  ...[...'!%&()*+,-./:;<=>?@[\\]^_`{|}~'].map((c): [string, string] => [c, String.fromCharCode(c.charCodeAt(0) + 0xfee0)]),
])

export function isProblemId(s: string): boolean {
  return /^[0-9]{1,6}$/.test(s) && !s.includes('\n')
}

export function toHubName(title: string): string {
  return [...title].map((c) => WIDE.get(c) ?? c).join('')
}

// A file system's limit for one name, and what is put around a title here: `123456.`, a space and an extension.
const MAX_NAME_BYTES = 255
const AROUND_TITLE_BYTES = 14
// Separators, control characters, and those that change the direction of the text around them.
const UNSAFE = /[/\\\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/
const bytes = (name: string): number => new TextEncoder().encode(name).length

export function isSafeName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !UNSAFE.test(name) && bytes(name) <= MAX_NAME_BYTES
}

/** A title that can be part of a folder's and a file's name. */
export function isTitleName(name: string): boolean {
  return isSafeName(name) && bytes(name) <= MAX_NAME_BYTES - AROUND_TITLE_BYTES
}

export function folderSourcePath(folder: string, title: string, language: Language): string {
  return `${folder}/${toHubName(title)}.${language.ext}`
}


import type { ItemKind } from './types'

export interface ParsedText {
  readonly kind: ItemKind
  readonly text: string
  /** 표기 규칙으로 값을 바꿨는지 */ readonly corrected: boolean
}

const NUM = String.raw`\d+(?:\.\d+)?`,
  SIGNED = String.raw`[+\-±]?\s*${NUM}`
const TOLERANCE = String.raw`(?:\s*(?:[A-Za-z]{1,2}\d{1,2}|±\s*${NUM}|[+\-]\s*${NUM}(?:\s*[/ ]?\s*${SIGNED})?|0\s*[/ ]?\s*-\s*${NUM}))?`
const PREFIX = String.raw`(?:SØ|SR|Ø|R|C|S|t|T|□|P\.?\s?C\.?\s?D\.?)?`
const PATTERNS: readonly (readonly [ItemKind, RegExp])[] = [
  [
    'hole',
    new RegExp(String.raw`^\d+\s*[-xX]\s*Ø\s*${NUM}${TOLERANCE}(?:\s*(?:THRU|DP|DEEP|깊이|관통|드릴|DRILL).*)?$`, 'i'),
  ],
  [
    'thread',
    new RegExp(
      String.raw`^(?:\d+\s*[-xX]\s*)?M\d+(?:\.\d+)?(?:\s*[xX]\s*${NUM})?(?:\s*-\s*\d[A-Za-z]{1,2})?(?:\s*(?:TAP|DP|깊이).*)?$`,
      'i',
    ),
  ],
  [
    'material',
    /^(?:S\d{2}C|SCM\d{3}|SNCM\d{3}|SUS\s?\d{3}[A-Z]?|STS\d{3}[A-Z]?|SS\d{3}|SM\d{3}[A-Z]?|AL\s?\d{4}|A\d{4}|GCD?\d{3}|FCD?\d{3}|SKD\d+|SKH\d+|SUJ\d|SPCC|SPHC|C\d{4}|POM|MC|PEEK|PTFE)(?:-[A-Z0-9]+)?$/,
  ],
  ['roughness', new RegExp(String.raw`^R(?:a|z|max|y)\s*${NUM}$`, 'i')],
  ['dimension', new RegExp(String.raw`^\(?${PREFIX}\s*${NUM}(?:\s*[xX]\s*${NUM})?°?${TOLERANCE}\)?$`)],
]
/** 뒤에 설명이 길게 붙은 표기는 앞부분으로 종류를 정한다. */
const LEADING: readonly (readonly [ItemKind, RegExp])[] = [
  ['hole', /^\d+\s*[-xX]\s*Ø\s*\d/],
  ['thread', /^(?:\d+\s*[-xX]\s*)?M\d+(?:\.\d+)?(?:\s*[xX]\s*\d+(?:\.\d+)?)?\s+\S/],
  ['dimension', /^(?:Ø\s*\d|\d+(?:\.\d+)?\s*±)/],
]
const NOTE_LENGTH = 14

const unify = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[øΦφ⌀∅]/g, 'Ø')
    .replace(/×/g, 'x')
    .replace(/[–−]/g, '-')
    .replace(/：/g, ':')
const match = (s: string): ItemKind | null => [...PATTERNS, ...LEADING].find(([, p]) => p.test(s))?.[0] ?? null

/** 정수는 0으로 시작하지 않으므로, 숫자 앞의 0·O·Q는 Ø를 잘못 읽은 것으로 본다. 소수(0.5)와 도번은 건드리지 않는다. */
const restoreDiameter = (s: string) => s.replace(/^(\d+\s*[-xX]\s*)?[0OQ②](?=[1-9])/, '$1Ø').replace(/O(?=\.\d)/g, '0')

export function parseText(raw: string): ParsedText {
  const text = unify(raw),
    direct = match(text)
  if (direct && !/^(?:\d+\s*[-xX]\s*)?0[1-9]/.test(text)) return { kind: direct, text, corrected: false }
  const fixed = restoreDiameter(text.replace(/^[,._'`~]+|[,._'`~]+$/g, '').trim()),
    kind = match(fixed)
  if (kind) return { kind, text: fixed, corrected: fixed !== text }
  return { kind: text.length >= NOTE_LENGTH && /\s/.test(text) ? 'note' : 'other', text, corrected: false }
}

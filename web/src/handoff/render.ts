import { ITEMS, KINDS } from '../domain/labels'
import type { ItemKind, SourceKind } from '../domain/types'
import { csvText } from './csvText'
import type { Handoff, HandoffDrawing } from './handoff'

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ESCAPES[c]!)
const label = (kind: string) => ITEMS[kind as ItemKind] ?? kind
const table = (head: readonly string[], rows: readonly (readonly unknown[])[]) =>
  `<table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`

const STYLE = `body{font:15px/1.6 "Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif;color:#1b2638;max-width:960px;margin:32px auto;padding:0 20px;word-break:keep-all;overflow-wrap:anywhere}
h1{font-size:24px}h2{font-size:19px;margin-top:36px;border-bottom:2px solid #14284b;padding-bottom:4px}h3{font-size:16px}table{width:100%;border-collapse:collapse;margin:8px 0 16px}th,td{text-align:left;vertical-align:top;border:1px solid #d5dbe5;padding:5px 9px}th{background:#edf1f7}
.notice{border:1px solid #b9cff2;background:#e8f0fd;padding:10px 14px}.critical{border-left:4px solid #b9252b;padding-left:12px}.muted{color:#56637a}@media print{body{margin:0;max-width:none}h2{break-after:avoid}tr{break-inside:avoid}}`

/** 도면에 없다고 단정하지 않는다. */
const MISSING = '찾지 못함'
const values = (list: readonly { value: string; confirmed: boolean }[]) =>
  list.map(v => (v.confirmed ? v.value : `${v.value} (확인 안 함)`)).join(', ') || MISSING
const formatAt = (iso: string) => new Date(iso).toLocaleString('ko-KR')

function drawingHtml(d: HandoffDrawing): string {
  const t = d.titleBlock,
    title = Object.entries(t).flatMap(([kind, list]) => list.map(v => ({ kind, ...v })))
  const at = (i: { label: string; page: number | null }) => `${i.label}${i.page ? ` (${i.page}쪽)` : ''}`,
    rows = [...title, ...d.features, ...d.notes.map(n => ({ kind: 'note', ...n }))].map(v => [
      label(v.kind),
      v.value,
      `${v.page}쪽`,
      v.confirmed ? '확인함' : '확인 안 함',
      v.readAs !== null && v.readAs !== v.value ? v.readAs : '',
    ])
  return `<section><h2>${esc(d.id)} ${esc(d.file.name)}</h2>
${table(['도번', '품명', '재질', '개정', '단위', '척도'], [[values(t.drawingNo), values(t.name), values(t.material), values(t.revision), values(t.unit), values(t.scale)]])}
<p class="muted">${esc([...new Set(d.file.pages.map(p => KINDS[p.source as SourceKind] ?? p.source))].join(', '))} · ${d.file.pageCount}쪽 · sha256 ${esc(d.file.sha256)}</p>
<h3>읽은 값</h3>${table(['항목', '값', '위치', '사람 확인', '고치기 전 글자'], rows)}
${
  d.openIssues.length
    ? `<h3>해결되지 않은 점</h3>${table(
        ['문제', '내용'],
        d.openIssues.map(i => [at(i), i.detail]),
      )}`
    : ''
}
${
  d.acknowledged.length
    ? `<h3>이유를 남기고 넘긴 문제</h3>${table(
        ['문제', '내용', '이유'],
        d.acknowledged.map(a => [at(a), a.detail, a.reason]),
      )}`
    : ''
}</section>`
}

function pairHtml(p: Handoff['pairs'][number], names: ReadonlyMap<string, string>): string {
  const part = (title: string, list: Handoff['pairs'][number]['needsCheck'], cls = '') =>
    list.length
      ? `<div class="${cls}"><h3>${esc(title)} ${list.length}건</h3>${table(
          ['항목', p.target, p.reference, '이유'],
          list.map(d => [
            label(d.kind),
            d.target ?? MISSING,
            d.reference ?? MISSING,
            d.unconfirmed ? `${d.reason} (확인하지 않은 값 포함)` : d.reason,
          ]),
        )}</div>`
      : ''
  const skipped = p.uncompared.target + p.uncompared.reference
  return `<section><h2>비교: ${esc(p.target)} ↔ ${esc(p.reference)}</h2><p>${esc(names.get(p.target))} ↔ ${esc(names.get(p.reference))}<br>같은 값 ${p.sameValues}/${p.comparedValues}개${skipped ? `, 비교하지 못한 값 ${skipped}개` : ''}</p>
${p.criticalDifferences.length ? '' : '<p>읽은 값에서는 중요 차이를 찾지 못했습니다. 같은 부품이라는 뜻은 아닙니다.</p>'}
${part('중요 차이', p.criticalDifferences, 'critical')}${part('확인 필요', p.needsCheck)}${part('그 밖의 차이', p.otherDifferences)}</section>`
}

/** 인터넷 없이 열리는 보고서. 도면에서 읽은 글자는 모두 이스케이프하고 스크립트를 쓰지 않는다. */
export function reportHtml(h: Handoff): string {
  const names = new Map(h.drawings.map(d => [d.id, d.file.name]))
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width"><title>도면 사전 분석 보고서</title><style>${STYLE}</style></head><body>
<h1>도면 사전 분석 보고서</h1><p class="muted">만든 시각 ${esc(formatAt(h.exportedAt))} · 도면 ${h.drawings.length}장 · 비교 쌍 ${h.pairs.length}개</p><p class="notice">${esc(h.notice)}</p>
${table(
  ['번호', '파일명', '도번', '재질'],
  h.drawings.map(d => [d.id, d.file.name, values(d.titleBlock.drawingNo), values(d.titleBlock.material)]),
)}
${h.pairs.map(p => pairHtml(p, names)).join('\n')}
${h.drawings.map(drawingHtml).join('\n')}</body></html>`
}

export function valuesCsv(h: Handoff): string {
  const rows = h.drawings.flatMap(d =>
    [
      ...Object.entries(d.titleBlock).flatMap(([kind, list]) => list.map(v => ({ kind, ...v }))),
      ...d.features,
      ...d.notes.map(n => ({ kind: 'note', ...n })),
    ].map(v => [
      d.id,
      d.file.name,
      label(v.kind),
      v.value,
      'quantity' in v ? v.quantity : '',
      'nominal' in v ? v.nominal : '',
      'pitch' in v ? v.pitch : '',
      d.unit,
      v.page,
      v.confirmed ? '확인함' : '확인 안 함',
      v.readAs,
    ]),
  )
  return csvText([
    ['번호', '파일명', '항목', '값', '개수', '크기', '피치', '단위', '쪽', '사람 확인', '읽은 그대로'],
    ...rows,
  ])
}

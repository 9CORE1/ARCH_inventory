// 확정된 부품 묶음과 표기 규칙이 다음 도면의 분석에 주는 효과를 잰다. eval-app.mjs에서 쓴다. 모두 가상 도면이다.
const partOf = r => r.name.split('_')[0],
  confirmed = r => ({
    ...r,
    reading: {
      ...r.reading,
      items: r.reading.items.map(i => ({ ...i, status: i.kind === 'unread' ? 'ignored' : 'confirmed' })),
    },
  })
const TARGETS = ['dimension', 'hole', 'thread'],
  retext = (r, id, text) => ({
    ...r,
    id: `${r.id}-${id}`,
    sha256: `${r.sha256}-${id}`,
    reading: { ...r.reading, items: r.reading.items.map(i => (i.id === id ? { ...i, text } : i)) },
  })
/** 첫 숫자의 첫 자리를 헷갈리기 쉬운 숫자로 바꾼다. */
const SWAP = { 1: '7', 2: '7', 3: '8', 4: '9', 5: '6', 6: '5', 7: '1', 8: '3', 9: '4' }
const misread = text => text.replace(/(Ø|M|D |x)?(\d)/, (m, p, d) => (SWAP[d] ? `${p ?? ''}${SWAP[d]}` : m))

export async function partsEffect(results) {
  const { matchParts, proposalsFrom } = await import('../src/identity/match.ts'),
    { compare } = await import('../src/domain/compare.ts'),
    { NO_RULES } = await import('../src/domain/rules.ts')
  const pdf = results
      .filter(r => r.kind === 'pdf')
      .flatMap(r => r.records)
      .map(confirmed),
    names = [...new Set(pdf.map(partOf))].filter(n => !n.endsWith('N')),
    part = members => ({ members, links: [{ a: members[0], b: members[1] }], conflicts: [], indirect: [] })
  const parts = names.map(n => part(pdf.filter(r => partOf(r) === n))).filter(p => p.members.length > 1),
    store = { parts, different: [], recheck: [] },
    own = r => matchParts(r, store, NO_RULES).find(m => partOf(m.part.members[0]) === partOf(r).replace(/N$/, ''))
  // 새 도면으로 묶음에 든 도면의 복사본을 쓴다. 다른 값이 모두 같은 가장 유리한 조건이다.
  const copy = r => ({ ...r, id: `copy-${r.id}`, sha256: `copy-${r.sha256}` }),
    clean = parts.flatMap(p => p.members).map(copy),
    top = r => matchParts(r, store, NO_RULES)[0]
  const wrong = clean.flatMap(r =>
      r.reading.items
        .filter(i => TARGETS.includes(i.kind) && misread(i.text) !== i.text)
        .map(i => ({ item: i, record: retext(r, i.id, misread(i.text)) })),
    ),
    told = ({ item, record }) => {
      const m = top(record)
      return m && partOf(m.part.members[0]) === partOf(record) && m.suspect?.ids.includes(item.id)
    },
    hits = wrong.filter(told)
  const missed = wrong.filter(w => !hits.includes(w)).map(({ item }) => `${item.text}→${misread(item.text)}`)
  const double = wrong.flatMap(({ item, record }) => {
      const i = record.reading.items.find(
        x =>
          x.text !== item.text &&
          x.text !== misread(item.text) &&
          TARGETS.includes(x.kind) &&
          misread(x.text) !== x.text,
      )
      return i ? [{ item, second: i.text, record: retext(record, i.id, misread(i.text)) }] : []
    }),
    doubleSame = double.filter(({ record }) => top(record) && partOf(top(record).part.members[0]) === partOf(record))
  const others = results
      .filter(r => r.kind !== 'pdf')
      .flatMap(r => r.records.map(x => ({ ...confirmed(x), id: `o-${x.id}` }))),
    read = others.map(r => ({ name: r.name, m: own(r) })),
    fake = pdf.filter(r => partOf(r).endsWith('N')),
    fakeSeen = fake.filter(r => own(r)?.suspect || own(r)?.comparison.critical > 0)
  const steel = parts[0],
    renamed = steel.members.map((r, i) => ({
      ...r,
      reading: {
        ...r.reading,
        items: r.reading.items.map(x => (x.kind === 'material' ? { ...x, text: i ? 'SS275' : 'SS400' } : x)),
      },
    })),
    rules = new Set(proposalsFrom({ parts: [part(renamed)], different: [] }, new Set()).map(p => p.key))
  return [
    `묶음 ${parts.length}개. 묶음에 든 도면의 복사본에 한 글자 오류 1개를 넣은 가장 유리한 조건 ${wrong.length}건 가운데 1순위 묶음에서 자리까지 맞게 알린 것 ${hits.length}건, 놓친 것: ${[...new Set(missed)].join(', ') || '없음'}`,
    `서로 다른 값 2개가 틀린 ${double.length}건: 하나만 다르다고 알린 것 ${double.filter(({ record }) => top(record)?.suspect).length}건, 1순위 묶음이 맞은 것 ${doubleSame.length}건 | 실제로 다른 부품 ${fake.length}장 가운데 차이를 알린 것 ${fakeSeen.length}장`,
    '잘못된 의심의 비율: 가상 도면은 같은 부품의 값이 모두 같아 잴 수 없음. 실제 도면이 필요함',
    `스캔·선 변환 ${others.length}장: 맞는 묶음을 찾은 것 ${read.filter(x => x.m).length}장, 의심 ${
      read
        .filter(x => x.m?.suspect)
        .map(x => `${x.name} ${x.m.suspect.text}→${x.m.suspect.expected}`)
        .join(', ') || '없음'
    }`,
    `재질 이름만 다른 쌍의 중요 차이: 규칙 등록 전 ${compare(renamed[0], renamed[1]).critical}건, 등록 후 ${compare(renamed[0], renamed[1], rules).critical}건`,
  ]
}

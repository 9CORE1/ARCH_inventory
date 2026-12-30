// 앱이 읽은 값으로 부품 종류·치수 역할 제안과 부피 추정이 맞는지 센다. eval-app.mjs에서 쓴다.
const TYPES = { flange: ['flange'], shaft: ['stepped'], plate: ['plate'] },
  area = d => (Math.PI / 4) * d * d,
  close = (a, b) => Math.abs(a - b) < 1e-6
const roundVolume = s =>
  (area(s.od) - area(s.bore)) * s.thick +
  (area(s.hub) - area(s.bore)) * (s.length - s.thick) -
  s.n * area(s.hole) * s.thick
const volumeOf = s =>
  s.kind === 'flange' ? roundVolume(s) : s.kind === 'shaft' ? s.seg.reduce((v, [d, l]) => v + area(d) * l, 0) : null

function wanted(spec, id) {
  if (spec.kind === 'flange')
    return { od: spec.od, hubOd: spec.hub, bore: spec.bore, length: spec.length, flangeT: spec.thick }
  if (spec.kind === 'plate')
    return { width: Math.max(spec.w, spec.h), height: Math.min(spec.w, spec.h), thickness: spec.thick }
  const seg = id.endsWith('_B') ? [...spec.seg].reverse() : spec.seg
  return Object.assign(
    { length: seg.reduce((n, [, l]) => n + l, 0) },
    ...seg.map(([d, l], i) => ({ [`segD${i + 1}`]: d, [`segL${i + 1}`]: l })),
  )
}

export async function roleReport(records, truth) {
  const { guessPartType, suggestRoles } = await import('../src/analysis/roles.ts'),
    { volumeOf: estimate } = await import('../src/analysis/shape.ts'),
    { numbersOf } = await import('../src/handoff/numbers.ts')
  const sum = { types: 0, right: 0, wanted: 0, volumes: 0, volumeRight: 0 },
    wrong = []
  for (const r of records.filter(r => r.reading)) {
    const t = truth.find(t => t.id === r.name.replace(/\.\w+$/, '')),
      type = guessPartType(r),
      want = wanted(t.spec, t.id),
      got = suggestRoles(r, TYPES[t.spec.kind][0])
    if (TYPES[t.spec.kind].includes(type)) sum.types++
    else wrong.push(`${t.id} 종류=${type}`)
    sum.wanted += Object.keys(want).length
    for (const [id, role] of got) {
      const i = r.reading.items.find(i => i.id === id),
        n = numbersOf('dimension', i.text).nominal
      if (n !== null && close(want[role], n)) sum.right++
      else wrong.push(`${t.id} ${i.text}=${role}(정답 ${want[role]})`)
    }
    // 사람이 읽은 값을 그대로 확정하고 제안을 모두 적용했다고 가정한다.
    const v = estimate(
        {
          ...r,
          reading: {
            ...r.reading,
            items: r.reading.items.map(i => ({ ...i, status: 'confirmed', role: got.get(i.id) })),
          },
        },
        TYPES[t.spec.kind][0],
      ).volume,
      answer = volumeOf(t.spec)
    if (v && answer !== null) {
      sum.volumes++
      if (Math.abs(v.cm3 - answer / 1000) < answer / 1e5) sum.volumeRight++
      else wrong.push(`${t.id} 부피 ${v.cm3.toFixed(1)}(정답 ${(answer / 1000).toFixed(1)})`)
    }
  }
  return `종류 ${sum.types}/${records.length} | 역할 제안 맞음 ${sum.right}/${sum.wanted} | 부피 맞음 ${sum.volumeRight}/${sum.volumes} | 틀림: ${wrong.join(', ') || '없음'}`
}

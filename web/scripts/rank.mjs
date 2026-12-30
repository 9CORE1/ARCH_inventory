// 같은 부품을 다른 양식으로 그린 도면이 후보의 몇 번째에 나오는지, 가짜 부품(이름 끝 N)에 중요 차이를 알리는지 센다.
export async function rankReport(drawings) {
  const { findCandidates } = await import('../src/domain/candidates.ts'),
    { compare } = await import('../src/domain/compare.ts')
  const all = drawings.map((d, i) => ({
      ...d,
      id: String(i),
      sha256: String(i),
      pages: d.reading.pages,
      pageCount: d.reading.pages.length,
    })),
    ranks = []
  for (const t of all)
    if (all.some(o => o !== t && o.part === t.part))
      ranks.push(findCandidates(t, all).findIndex(c => c.record.part === t.part) + 1)
  const pairs = all.flatMap((a, i) => all.slice(i + 1).map(b => [a, b])),
    fake = pairs.filter(([a, b]) => a.part === `${b.part}N` || b.part === `${a.part}N`),
    same = pairs.filter(([a, b]) => a.part === b.part)
  const warned = list => list.filter(([a, b]) => compare(a, b).critical > 0).length,
    top = k => ranks.filter(r => r > 0 && r <= k).length
  return `Top1/3/5 = ${top(1)}/${top(3)}/${top(5)} (전체 ${ranks.length}) | 가짜 쌍 중요 차이 ${warned(fake)}/${fake.length} | 같은 부품 쌍 잘못된 중요 차이 ${warned(same)}/${same.length}`
}

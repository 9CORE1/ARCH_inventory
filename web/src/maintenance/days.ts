/** 날짜만 필요한 기록은 'YYYY-MM-DD'로 다룬다. 시각을 넣으면 지역에 따라 하루가 어긋난다. */
const DAY = 86_400_000,
  MIN_DAY = '2000-01-01',
  pad = (n: number) => String(n).padStart(2, '0')
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`)

export const dayOf = (t: number): string => {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const addDays = (day: string, n: number): string => new Date(utc(day) + n * DAY).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string): number => Math.round((utc(to) - utc(from)) / DAY)
/** 2월 30일처럼 없는 날짜를 거른다. */
export const isDay = (day: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= MIN_DAY && Number.isFinite(utc(day)) && addDays(day, 0) === day
/** 한 일의 날짜. 앞으로 할 일을 이미 한 것으로 적지 못하게 한다. */
export function pastDay(day: string, today: string, what: string): string {
  if (!isDay(day)) throw new Error(`${what}을 확인하세요.`)
  if (day > today) throw new Error(`${what}은 오늘보다 늦을 수 없습니다.`)
  return day
}

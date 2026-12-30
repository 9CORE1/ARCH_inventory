/** 엑셀이 수식으로 실행하지 않도록 =, +, -, @ 등으로 시작하는 글자 앞에 작은따옴표를 붙인다. 3/4, 1-2, 00123처럼 날짜나 다른 숫자로 바뀔 글자도 지킨다. */
const FORMULA = /^\s*[=+\-@]|^[\t\r]/,
  CONVERTED =
    /^\s*\d[\d\s.,:/-]*$|^\d+E[+-]?\d+$|^\d{1,4}[-/ ]?[A-Z]{3}[A-Z]*(?:[-/ ]?\d+)?$|^[A-Z]{3}[A-Z]*[-/ ]?\d{1,4}$/i
const isPlainNumber = (s: string) => s.length <= 15 && String(Number(s)) === s
const cell = (v: unknown) => {
  const s = String(v ?? '')
  return `"${(FORMULA.test(s) || (CONVERTED.test(s) && !isPlainNumber(s)) ? `'${s}` : s).replace(/"/g, '""')}"`
}
export const csvText = (rows: readonly (readonly unknown[])[]): string =>
  `\uFEFF${rows.map(r => r.map(cell).join(',')).join('\r\n')}`

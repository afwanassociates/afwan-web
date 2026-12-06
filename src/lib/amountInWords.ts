const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

/** 0 to 99 in words ('' for 0). */
function twoDigits(n: number): string {
  if (n < 20) return ONES[n]!
  const ones = n % 10
  return ones ? `${TENS[Math.floor(n / 10)]}-${ONES[ones]}` : TENS[Math.floor(n / 10)]!
}

/** 0 to 999 in words ('' for 0). */
function threeDigits(n: number): string {
  const hundreds = Math.floor(n / 100)
  const rest = twoDigits(n % 100)
  if (!hundreds) return rest
  return rest ? `${ONES[hundreds]} Hundred ${rest}` : `${ONES[hundreds]} Hundred`
}

/** A whole number in words, Bangladesh style: crore, lakh, thousand, hundred. */
function wholeInWords(n: number): string {
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const crore = Math.floor(n / 10_000_000)
  if (crore) parts.push(`${wholeInWords(crore)} Crore`)
  n %= 10_000_000
  const lakh = Math.floor(n / 100_000)
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`)
  n %= 100_000
  const thousand = Math.floor(n / 1000)
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`)
  n %= 1000
  if (n) parts.push(threeDigits(n))
  return parts.join(' ')
}

/**
 * Taka in words for a money receipt, as written in Bangladesh: 125000.5 →
 * "Taka One Lakh Twenty-Five Thousand and Fifty Paisa Only".
 */
export function takaInWords(amount: number): string {
  const cents = Math.round(Math.abs(amount) * 100)
  const taka = Math.floor(cents / 100)
  const paisa = cents % 100
  const words = `Taka ${wholeInWords(taka)}`
  return paisa ? `${words} and ${twoDigits(paisa)} Paisa Only` : `${words} Only`
}

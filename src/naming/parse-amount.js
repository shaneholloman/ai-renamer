/*
  Takes an amount the AI wrote apart into the number and the currency code.
  "$1,250.00", "1.250,00 €", "USD 1250" and "18.58 (2 items)" all work. The
  number has a dot for decimals and no thousands separators, like 1250.00
*/

const currencyCodes = new Set(Intl.supportedValuesOf('currency'))

// Longest first, so CA$ is not read as $
const symbols = [
  ['US$', 'USD'],
  ['CA$', 'CAD'],
  ['AU$', 'AUD'],
  ['NZ$', 'NZD'],
  ['HK$', 'HKD'],
  ['C$', 'CAD'],
  ['A$', 'AUD'],
  ['S$', 'SGD'],
  ['R$', 'BRL'],
  ['zł', 'PLN'],
  ['$', 'USD'],
  ['€', 'EUR'],
  ['£', 'GBP'],
  ['¥', 'JPY'],
  ['₹', 'INR'],
  ['₺', 'TRY'],
  ['₽', 'RUB'],
  ['₩', 'KRW'],
  ['₪', 'ILS'],
  ['₱', 'PHP'],
  ['฿', 'THB'],
  ['₫', 'VND'],
  ['₴', 'UAH'],
  ['₦', 'NGN']
]

const names = [
  [/\byen\b/i, 'JPY'],
  [/\blira\b/i, 'TRY'],
  [/\beuros?\b/i, 'EUR'],
  [/\bpounds?\b/i, 'GBP'],
  [/\brupees?\b/i, 'INR'],
  [/\bdollars?\b/i, 'USD'],
  [/\bswiss francs?\b/i, 'CHF']
]

/*
  The currency code in a text: a code like USD, a sign like € or a name
  like euros. In an amount only a code in capitals counts, so "18.58 all
  in" is not Albanian lek. anyCase is for the currency field
*/
const readCurrency = ({ text, anyCase }) => {
  const value = String(text || '')
  const code = (value.match(/(?<![a-z])[a-z]{3}(?![a-z])/gi) || []).find(
    word =>
      (anyCase || word === word.toUpperCase()) &&
      currencyCodes.has(word.toUpperCase())
  )
  if (code) return code.toUpperCase()

  const symbol = symbols.find(([sign]) => value.includes(sign))
  if (symbol) return symbol[1]
  return names.find(([pattern]) => pattern.test(value))?.[1] || null
}

// 1 250,00 and 1'250.00 are grouped with spaces (no-break ones too) or
// apostrophes
const numberPattern =
  /\d{1,3}(?:[\s'’]\d{3})+(?:[.,]\d+)?(?!\d)|\d[\d.,]*\d|\d/g

/*
  With a dot and a comma the last one is the decimal mark. With one of them,
  1,250 and 1.250.000 are thousands, 18.58 and 18,5 are decimals
*/
const findDecimalMark = ({ digits }) => {
  const dot = digits.lastIndexOf('.')
  const comma = digits.lastIndexOf(',')
  if (dot > -1 && comma > -1) return Math.max(dot, comma)

  const mark = Math.max(dot, comma)
  if (mark === -1) return -1
  const count = digits.split(digits[mark]).length - 1
  const after = digits.length - mark - 1
  return count === 1 && after !== 3 ? mark : -1
}

const normalizeNumber = ({ raw }) => {
  const digits = raw.replace(/[\s'’]/g, '')
  const mark = findDecimalMark({ digits })
  const whole = (mark > -1 ? digits.slice(0, mark) : digits)
    .replace(/[.,]/g, '')
    .replace(/^0+(?=\d)/, '')
  const decimals = mark > -1 ? digits.slice(mark + 1) : ''
  if (!decimals) return whole
  return `${whole}.${decimals.length === 1 ? `${decimals}0` : decimals}`
}

// The first number with decimals, "18.58 (2 items)" is 18.58. A minus in
// front, like -$18.58 for a refund, stays
const readNumber = ({ text }) => {
  const matches = [...text.matchAll(numberPattern)]
  if (!matches.length) return null

  const match = matches.find(item => /[.,]\d{1,2}$/.test(item[0])) || matches[0]
  const before = text.slice(0, match.index)
  const isNegative = /[-−]\s*[^\d\s]{0,3}\s*$/.test(before)
  return `${isNegative ? '-' : ''}${normalizeNumber({ raw: match[0] })}`
}

const parseAmount = ({ value }) => {
  if (value === null || value === undefined || value === '') {
    return { amount: null, currency: null }
  }
  const text = String(value)
  return { amount: readNumber({ text }), currency: readCurrency({ text }) }
}

module.exports = { parseAmount, readCurrency }

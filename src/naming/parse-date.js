// Reads a date the AI wrote, or one read from the file. The prompt asks for
// YYYY-MM-DD, small models also write 12/26/2025, 26.12.2025 or
// Friday, December 26th, 2025. Gives a moment, or null for no date
const moment = require('moment')

// Strict, so 18.58 or INV-2041 are never read as a date. Strict parsing
// reads 05 only with DD or MM and 5 only with D or M, so both are here
const formats = [
  'YYYY-MM-DD',
  'YYYY-M-D',
  'YYYY/MM/DD',
  'YYYY/M/D',
  'YYYY.MM.DD',
  'YYYY.M.D',
  'YYYY MM DD',
  'YYYY M D',
  'YYYYMMDD',
  'MMMM DD YYYY',
  'MMMM D YYYY',
  'MMM DD YYYY',
  'MMM D YYYY',
  'DD MMMM YYYY',
  'D MMMM YYYY',
  'DD MMM YYYY',
  'D MMM YYYY',
  'MMMM YYYY',
  'MMM YYYY',
  'YYYY-MM',
  'YYYY/MM',
  'YYYY'
]

// A date like 26.12.2025 or 12/26/25. With dots the day comes first, with
// slashes or dashes the month, unless the first number cannot be a month
const readNumeric = ({ text }) => {
  const match = /^(\d{1,2})([./-])(\d{1,2})\2(\d{2}|\d{4})$/.exec(text)
  if (!match) return null

  // Strict parsing reads 05 only with DD or MM
  const [, first, separator, second, year] = match
  const dayFirst = separator === '.' || Number(first) > 12
  const order = dayFirst ? 'DD-MM' : 'MM-DD'
  const yearFormat = year.length === 2 ? 'YY' : 'YYYY'
  const day = `${first.padStart(2, '0')}-${second.padStart(2, '0')}`
  return moment(`${day}-${year}`, `${order}-${yearFormat}`, true)
}

const cleanText = ({ value }) =>
  String(value)
    .trim()
    // 2025-12-26T10:00:00Z is its own day, not moved to the local time
    .replace(/^(\d{4}-\d{1,2}-\d{1,2})[T\s].*$/, '$1')
    .replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, '')
    .replace(/(\d)(st|nd|rd|th)\b/gi, '$1')
    .replace(/([a-z])\./gi, '$1')
    .replace(/[,\s]+/g, ' ')
    .trim()

const parseDate = ({ value }) => {
  if (value === null || value === undefined || value === '') return null

  const isDate = value instanceof Date || moment.isMoment(value)
  const text = isDate ? '' : cleanText({ value })
  const date = isDate
    ? moment(value)
    : readNumeric({ text }) || moment(text, formats, true)

  const year = date.year()
  return date.isValid() && year >= 1900 && year <= 2100 ? date : null
}

module.exports = parseDate

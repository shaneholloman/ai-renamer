// Puts a template's fields together into a filename (without the extension).
// The text around the fields stays, a field without a value is left out
const parseDate = require('./parse-date')
const joinParts = require('./join-parts')
const { limitLength } = require('./format-filename')
const { parseAmount, readCurrency } = require('./parse-amount')
const { aiFields, getTokens, fileFields, builtInKeys } = require('./fields')

// Characters a filename cannot have on Windows or macOS
// eslint-disable-next-line no-control-regex
const illegal = /[/\\:*?"<>|\u0000-\u001f]/g

// What goes between the words of an amount or a number in each case style
const joiners = {
  noCase: ' ',
  dotCase: '.',
  snakeCase: '_',
  capitalCase: ' ',
  sentenceCase: ' ',
  constantCase: '_',
  pascalSnakeCase: '_'
}

// Numbers like 18.58 or 1,250.00 stay whole in every case style
const decimalNumber = /(?<![\p{L}\d])(\d+(?:[.,]\d+)+)(?![\p{L}\d])/u

// Custom fields are text
const getKind = ({ key }) =>
  [...aiFields, ...fileFields].find(field => field.key === key)?.kind || 'text'

const formatDate = ({ value, dateFormat }) => {
  const date = parseDate({ value })
  return date ? date.format(dateFormat || 'YYYY-MM-DD') : ''
}

// The case style like format-filename.js, No case keeps the text as it is
const formatText = async ({ text, caseStyle }) => {
  if (caseStyle === 'noCase') return text.replace(/\s+/g, ' ')
  const changeCase = await import('change-case')
  const split = value =>
    value
      .split(decimalNumber)
      .flatMap((piece, index) =>
        index % 2 ? [piece] : changeCase.split(piece)
      )
  return (changeCase[caseStyle] || changeCase.kebabCase)(text, { split })
}

const formatValue = async ({ kind, value, caseStyle, dateFormat }) => {
  if (value === null || value === undefined || value === '') return ''
  if (kind === 'date') return formatDate({ value, dateFormat })

  const text = String(value).replace(illegal, '').trim()
  if (!text || kind === 'original') return text
  if (kind !== 'text') return text.split(/\s+/).join(joiners[caseStyle] ?? '-')
  // A custom field the AI wrote as a date, like a due date
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return formatDate({ dateFormat, value: text })
  }
  return formatText({ text, caseStyle })
}

/*
  The values made ready for the name: {date} without a date the AI could
  read is the photo or created date, the amount is a plain number and the
  currency its code, read from the amount when the AI left it out. A
  currency we do not know, like kr, stays as the AI wrote it
*/
const fillValues = ({ values }) => {
  const money = parseAmount({ value: values.amount })
  const currencyText = String(values.currency || '').trim()
  const shortCurrency = /^[^\d\s]{1,5}$/.test(currencyText)
    ? currencyText
    : null
  const date = [values.date, values.taken, values.created].find(value =>
    parseDate({ value })
  )

  return {
    ...values,
    date,
    amount: money.amount,
    currency:
      readCurrency({ anyCase: true, text: currencyText }) ||
      money.currency ||
      shortCurrency
  }
}

const countChars = ({ text }) => Array.from(text).length

// "blue-bottle-coffee" and "BlueBottleCoffee" start with "blue" and "Blue"
const firstWord = ({ text }) =>
  text.match(/^.+?(?=[\s._-]|(?<=[\p{Ll}\p{N}])\p{Lu}|$)/u)?.[0] || text

/*
  Over the limit, the title is shortened first, then custom fields and the
  other text fields, but each keeps at least its first word. Dates, amounts,
  numbers, the original name and custom fields with digits (codes, totals)
  are never cut, so a name can stay longer than the limit
*/
const shortenParts = ({ keys, parts, limit, pattern }) => {
  const custom = keys.filter(key => !builtInKeys.includes(key))
  const order = ['title', ...custom, 'type', 'person', 'company']
  const length = () => countChars({ text: joinParts({ parts, pattern }) })

  order.forEach(key => {
    keys.forEach((tokenKey, index) => {
      const part = parts[index]
      if (tokenKey !== key || !part || length() <= limit) return
      if (custom.includes(key) && /\d/.test(part)) return

      const room = limit - (length() - countChars({ text: part }))
      const least = countChars({ text: firstWord({ text: part }) })
      parts[index] = limitLength({
        filename: part,
        maxChars: Math.max(room, least)
      })
    })
  })
  return parts
}

const buildName = async ({ values, template, maxChars, caseStyle }) => {
  const { pattern, dateFormat } = template
  const keys = getTokens({ pattern })
  const filled = fillValues({ values })

  const parts = await Promise.all(
    keys.map(key =>
      formatValue({
        caseStyle,
        dateFormat,
        value: filled[key],
        kind: getKind({ key })
      })
    )
  )
  const limit = parseInt(maxChars, 10) || 255
  shortenParts({ keys, parts, limit, pattern })

  const name = joinParts({ parts, pattern })
    .trim()
    .replace(/^[\s._-]+|[\s._-]+$/g, '')
  if (name && parts.some(Boolean)) {
    return Array.from(name).slice(0, 250).join('')
  }

  // None of the fields was found, the title or the original name is used
  const title = await formatValue({
    caseStyle,
    kind: 'text',
    value: values.title
  })
  return (
    limitLength({ filename: title, maxChars: limit }) ||
    values.original ||
    'untitled'
  )
}

// One field written like in a name, naming/folder-name.js makes folders of it
const formatField = ({ key, values, caseStyle, dateFormat }) =>
  formatValue({
    caseStyle,
    dateFormat,
    kind: getKind({ key }),
    value: fillValues({ values })[key]
  })

module.exports = buildName
module.exports.formatText = formatText
module.exports.formatField = formatField

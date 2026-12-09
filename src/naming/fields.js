// The fields a name template can use. The AI fills in aiFields from the
// file's content, fileFields are read from the file itself. The kind says how
// a value is written: text in the case style, raw as it is (numbers), the
// amount as a plain number and the currency as its code (parse-amount.js),
// dates in the template's date format and the original name untouched
const aiFields = [
  {
    key: 'title',
    kind: 'text',
    label: 'Title',
    description: 'a short description of what the file is'
  },
  {
    key: 'date',
    kind: 'date',
    label: 'Date',
    description:
      'the main date in the file, like the invoice, letter or photo date'
  },
  {
    kind: 'text',
    key: 'company',
    label: 'Company',
    description: 'the company or organization that issued or sent it'
  },
  {
    kind: 'text',
    key: 'person',
    label: 'Person',
    description:
      'the main person it is for or about, like a client, patient or author'
  },
  // The AI writes the currency too, parse-amount.js takes it apart
  {
    key: 'amount',
    kind: 'amount',
    label: 'Amount',
    description: 'the total amount with its currency code, like 1250.00 EUR'
  },
  {
    key: 'currency',
    kind: 'currency',
    label: 'Currency',
    description: 'the currency code of the total amount, like USD or EUR'
  },
  {
    kind: 'raw',
    key: 'number',
    label: 'Number',
    description: 'the document number, like an invoice, order or case number'
  },
  {
    key: 'type',
    kind: 'text',
    label: 'Type',
    description:
      'the kind of document or file, like Invoice, Receipt, Contract or Photo'
  }
]

const fileFields = [
  { key: 'original', kind: 'original', label: 'Original name' },
  { kind: 'date', key: 'created', label: 'Created' },
  { kind: 'date', key: 'modified', label: 'Modified' },
  { key: 'taken', kind: 'date', label: 'Photo taken' },
  { key: 'today', kind: 'date', label: 'Today' }
]

const builtInKeys = [...aiFields, ...fileFields].map(field => field.key)

// moment formats, the first one is the default
const dateFormats = [
  'YYYY-MM-DD',
  'YYYYMMDD',
  'YYMMDD',
  'YYYY.MM.DD',
  'YYYY_MM_DD',
  'YY-MM-DD',
  'DD.MM.YYYY',
  'DD-MM-YYYY',
  'DD.MM.YY',
  'MM-DD-YYYY',
  'MM-DD-YY',
  'YYYY-MM',
  'YYYYMM',
  'YYYY'
]

// A custom field's key, like policy or invoice-total
const customKeyPattern = /^[a-z][a-z0-9-]*$/

// The keys in a pattern in their order, "{date}_{title}" has date and title.
// Keys are read without case, {Company} is {company}
const getTokens = ({ pattern }) =>
  [...String(pattern || '').matchAll(/\{([^{}]*)\}/g)].map(match =>
    match[1].trim().toLowerCase()
  )

// A key that is a date format, like {YYMMDD} or {DD.MM.YYYY}, meant {date}
const isDateFormat = ({ key }) =>
  /^(yyyy|yy|mm?|dd?)([._ -]?(yyyy|yy|mm?|dd?))+$/.test(key)

module.exports = {
  aiFields,
  getTokens,
  fileFields,
  builtInKeys,
  dateFormats,
  isDateFormat,
  customKeyPattern
}

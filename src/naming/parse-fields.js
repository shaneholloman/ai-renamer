// Reads a template's fields from the model's answer. The prompt asks for JSON,
// small models sometimes answer with "key: value" lines instead, and without
// either the answer's first line is used as the title
const emptyValue =
  /^(null|nil|none|n\/a|na|undefined|unknown|unspecified|not (found|available|specified|provided|mentioned|applicable|visible|shown|given|stated|listed)|-+|\.+|…|\?+)?$/i

// Reasoning models put their thinking first, it can hold braces too
const removeThinking = ({ text }) =>
  text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()

// "invoice_total", "Invoice Total" and "invoice-total" are the same key
const normalizeKey = ({ key }) =>
  String(key)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

const findKey = ({ key, keys }) =>
  keys.find(item => normalizeKey({ key: item }) === normalizeKey({ key }))

// A list is joined, an object like { value: 18.58, currency: 'USD' } too
const toText = ({ value }) => {
  if (Array.isArray(value)) {
    return value
      .map(item => toText({ value: item }))
      .filter(Boolean)
      .join(', ')
  }
  if (value && typeof value === 'object') {
    return Object.values(value)
      .map(item => toText({ value: item }))
      .filter(Boolean)
      .join(' ')
  }
  if (value === null || value === undefined) return ''
  return typeof value === 'boolean' ? '' : String(value)
}

// Without quotes, markdown stars, a "Company:" label in front or the "..."
// of the example
const cleanValue = ({ key, value }) => {
  const label = new RegExp(`^${key.replace(/-/g, '[\\s_-]?')}\\s*[:=]\\s*`, 'i')
  const text = toText({ value })
    .trim()
    .replace(label, '')
    .replace(/^["'`*\s]+|["'`*,;\s]+$/g, '')
    .trim()
  return emptyValue.test(text) ? null : text
}

// Some models add commas at the end or write single quotes
const readJson = ({ text }) => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null

  const json = text.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1')
  for (const attempt of [json, json.replace(/'/g, '"')]) {
    try {
      const object = JSON.parse(attempt)
      if (object && typeof object === 'object' && !Array.isArray(object)) {
        return object
      }
    } catch {}
  }
  return null
}

// "key": "value" pairs of a JSON answer that was cut off or is broken
const readPairs = ({ text, keys }) => {
  const object = {}
  const pairs =
    /["']([a-z][a-z0-9 _-]*)["']\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|null|-?\d[\d.,]*)/gi
  for (const [, name, value] of text.matchAll(pairs)) {
    const key = findKey({ keys, key: name })
    if (key) object[key] = value
  }
  return Object.keys(object).length ? object : null
}

const readLines = ({ text, keys }) => {
  const object = {}
  text.split('\n').forEach(line => {
    const match =
      /^\s*[-*]?\s*\**["']?([a-z][a-z0-9 _-]*?)["']?\**\s*[:=]\s*(.*)$/i.exec(
        line
      )
    const key = match && findKey({ keys, key: match[1] })
    if (key) object[key] = match[2]
  })
  return Object.keys(object).length ? object : null
}

// Some models wrap the fields, like {"fields": {"date": "..."}}
const unwrap = ({ object, keys }) => {
  const hasKeys = item => Object.keys(item).some(key => findKey({ key, keys }))
  if (hasKeys(object)) return object
  return (
    Object.values(object).find(
      value =>
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        hasKeys(value)
    ) || object
  )
}

// Keys are matched without case, a model may answer with "Title"
const pickFields = ({ object, keys }) => {
  const values = {}
  Object.entries(unwrap({ keys, object })).forEach(([name, value]) => {
    const key = findKey({ keys, key: name })
    if (key && values[key] === undefined) values[key] = value
  })
  return Object.fromEntries(
    keys.map(key => [key, cleanValue({ key, value: values[key] })])
  )
}

const parseFields = ({ content, keys }) => {
  const text = removeThinking({ text: String(content || '') })
  const object =
    readJson({ text }) || readPairs({ text, keys }) || readLines({ text, keys })
  if (object) return pickFields({ keys, object })

  const title = cleanValue({ key: 'title', value: text.split('\n')[0] })
  return { ...pickFields({ keys, object: {} }), title }
}

module.exports = parseFields

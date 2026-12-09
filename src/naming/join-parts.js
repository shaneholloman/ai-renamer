/*
  Puts the parts of a name together with the text of the pattern around
  them. The text between two fields belongs to the field after it, so a
  field without a value takes the text in front of it along, or the text
  after it when it is the first field with a value: "{date}_{company}_{amount}"
  without a company is "date_amount"
*/

// Brackets and signs stick to their field: "${amount} ({original})" leaves
// no "$" or ")" behind when the amount or the original name is missing
const opening = /[([{$€£¥₹₺#]+$/u
const closing = /^[)\]}%]+/

// The text of a pattern in pieces: gaps between the fields, and the signs in
// front of (prefixes) and after (suffixes) each field
const splitPattern = ({ pattern }) => {
  const literals = String(pattern).split(/\{[^{}]*\}/)
  const fieldCount = literals.length - 1
  const prefixes = []
  const suffixes = []

  const gaps = literals.map((literal, index) => {
    let text = literal
    if (index > 0) {
      suffixes[index - 1] = text.match(closing)?.[0] || ''
      text = text.slice(suffixes[index - 1].length)
    }
    if (index < fieldCount) {
      prefixes[index] = text.match(opening)?.[0] || ''
      text = text.slice(0, text.length - prefixes[index].length)
    }
    return text
  })
  return { gaps, prefixes, suffixes }
}

// A value that has the sign already, like "$18.58" after "$", gets no second
// one. Brackets are always added, "(copy) receipt" still needs its own
const addSigns = ({ part, prefix, suffix }) => {
  const hasPrefix = !/[([{]/.test(prefix) && part.startsWith(prefix)
  const hasSuffix = !/[)\]}]/.test(suffix) && part.endsWith(suffix)
  return `${hasPrefix ? '' : prefix}${part}${hasSuffix ? '' : suffix}`
}

const joinParts = ({ pattern, parts }) => {
  const { gaps, prefixes, suffixes } = splitPattern({ pattern })
  if (gaps.length === 1) return gaps[0]
  let name = ''
  let kept = 0

  parts.forEach((part, index) => {
    if (!part) return
    name += kept ? gaps[index] : ''
    name += addSigns({
      part,
      prefix: prefixes[index] || '',
      suffix: suffixes[index] || ''
    })
    kept += 1
  })
  return `${gaps[0]}${name}${gaps[gaps.length - 1]}`
}

module.exports = joinParts

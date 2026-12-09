/*
  Brings the templates of an older version up to date. Before
  templateVersion 2, {amount} had the currency in it, now {currency} is its
  own field, so {amount} gets a {currency} after it and the names stay the
  same. settings is the saved config or the settings of an imported file
*/
const templateVersion = 2

const isObject = value =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// The separator in front of {amount}, like "_" in "{company}_{amount}"
const addCurrency = ({ pattern }) => {
  const match = /\{\s*amount\s*\}/i.exec(pattern)
  if (!match || /\{\s*currency\s*\}/i.test(pattern)) return pattern

  const before = pattern.slice(0, match.index).split('}').pop()
  const separator = /^[ ._-]$/.test(before) ? before : ' '
  const end = match.index + match[0].length
  return `${pattern.slice(0, end)}${separator}{currency}${pattern.slice(end)}`
}

// A saved template, or anything else as it is, the import checks it later
const migrateTemplate = ({ saved }) =>
  isObject(saved) && typeof saved.pattern === 'string'
    ? { ...saved, pattern: addCurrency({ pattern: saved.pattern }) }
    : saved

// The same settings when they are up to date
const migrateSettings = ({ settings }) => {
  if (!isObject(settings) || settings.templateVersion >= templateVersion) {
    return settings
  }

  const { template, templates } = settings
  return {
    ...settings,
    templateVersion,
    // The template in use can be a pattern, not the name of a saved one
    ...(typeof template === 'string' && {
      template: addCurrency({ pattern: template })
    }),
    ...(isObject(templates) && {
      templates: Object.fromEntries(
        Object.entries(templates).map(([name, saved]) => [
          name,
          migrateTemplate({ saved })
        ])
      )
    })
  }
}

module.exports = { templateVersion, migrateSettings }

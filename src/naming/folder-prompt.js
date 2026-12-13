// The prompts that sort renamed files into folders with --subfolders ai, and
// the readers of their answers. The AI only sees the new names, which
// already say what each file is. naming/sort-into-folders.js makes the
// calls, in chunks for long lists. The desktop app has the same prompts
const emptyValue = /^(null|none|n\/a|unknown|-+|\.+|\?+)?$/i

// Reasoning models put their thinking first, it can hold braces too
const removeThinking = ({ text }) =>
  text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()

// Without quotes, markdown stars or a null the model wrote as text
const cleanName = ({ value }) => {
  const text = String(value ?? '')
    .replace(/^["'`*\s-]+|["'`*,;.\s]+$/g, '')
    .trim()
  return emptyValue.test(text) ? '' : text
}

const listFiles = ({ names }) =>
  names.map((name, index) => `${index + 1}. ${name}`)

const folderRules = ({ language }) => [
  '- Group them in a useful way, by topic, project or kind, like Invoices, Screenshots or Vacation Photos',
  '- Use as few folders as make sense, a folder should hold more than one file',
  '- Keep the folder names short, 1 to 3 words, without slashes',
  `- Write the folder names in ${language}`
]

// Asks for the folders a long list will be sorted into, from a sample of it
const planPrompt = ({ names, folders, language }) =>
  [
    `These are ${names.length} of the files a user wants sorted into folders. Their names already say what is in them.`,
    '',
    'Make the folders for them:',
    ...folderRules({ language }),
    ...(folders.length
      ? [
          `- These folders are already there, keep the ones that fit: ${folders.join(
            ', '
          )}`
        ]
      : []),
    '',
    'Files:',
    ...listFiles({ names }),
    '',
    'Respond with a JSON object only, like: {"folders": ["Invoices", "Screenshots"]}'
  ].join('\n')

// Asks for the folder of every file, by its number in the list
const assignPrompt = ({ names, folders, language }) =>
  [
    'Sort these files into folders. Their names already say what is in them.',
    '',
    ...folderRules({ language }),
    ...(folders.length
      ? [
          `- Use these folders when a file fits one, make a new folder only for files that fit none: ${folders.join(
            ', '
          )}`
        ]
      : []),
    '',
    'Files:',
    ...listFiles({ names }),
    '',
    'Respond with a JSON object only that gives every file number its folder, like: {"1": "Invoices", "2": "Screenshots"}'
  ].join('\n')

// The JSON object or list in an answer, also with trailing commas or
// single quotes. null when there is none
const readJson = ({ text }) => {
  for (const [open, close] of [
    ['{', '}'],
    ['[', ']']
  ]) {
    const start = text.indexOf(open)
    const end = text.lastIndexOf(close)
    if (start === -1 || end <= start) continue

    const json = text.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1')
    for (const attempt of [json, json.replace(/'/g, '"')]) {
      try {
        return JSON.parse(attempt)
      } catch {}
    }
  }
  return null
}

// The folder list of a plan answer: {"folders": [...]}, a bare list, or one
// folder on each line
const parseFolderList = ({ content }) => {
  const text = removeThinking({ text: String(content || '') })
  const json = readJson({ text })
  const list = Array.isArray(json)
    ? json
    : Object.values(json || {}).find(value => Array.isArray(value)) ||
      text.split('\n').map(line => line.replace(/^\s*(\d+[.)]|[-*•])\s*/, ''))

  const names = list.map(value => cleanName({ value })).filter(Boolean)
  return [...new Set(names)]
}

// A list of folders in the files' order, or of { number, folder } objects
const readList = ({ list, count }) => {
  const folders = Array(count).fill(null)
  list.forEach((item, index) => {
    if (item && typeof item === 'object') {
      const entries = Object.entries(item)
      const isNumber = ([, value]) => /^\d+$/.test(String(value))
      const number = entries.find(isNumber)?.[1]
      const folder = (entries.find(([key]) =>
        /folder|category|group/i.test(key)
      ) || entries.filter(entry => !isNumber(entry)).pop())?.[1]
      if (number > 0 && number <= count) folders[number - 1] = folder
    } else if (index < count) {
      folders[index] = item
    }
  })
  return folders
}

// {"1": "Invoices"}, or the same wrapped like {"files": {"1": "Invoices"}}
const readObject = ({ object, count }) => {
  const isNumbered = item =>
    Object.keys(item).some(key => /^\d+$/.test(key.trim()))
  const wrapped = Object.values(object).find(
    value => value && typeof value === 'object' && isNumbered(value)
  )
  const numbered = isNumbered(object) ? object : wrapped || {}

  const folders = Array(count).fill(null)
  Object.entries(numbered).forEach(([key, value]) => {
    const number = parseInt(key, 10)
    if (number > 0 && number <= count) folders[number - 1] = value
  })
  return folders
}

// "1: Invoices", "2. Screenshots" or "3. beach.jpg -> Vacation Photos"
const readLines = ({ text, count }) => {
  const folders = Array(count).fill(null)
  text.split('\n').forEach(line => {
    const match = /^\s*[-*]?\s*\**(\d+)\**\s*[.:)=-]\s*(.+)$/.exec(line)
    const number = match && parseInt(match[1], 10)
    if (!(number > 0 && number <= count)) return
    folders[number - 1] = match[2].split(/\s*(?:->|=>|:)\s*/).pop()
  })
  return folders
}

/*
  The folder of each file of an assign answer, in the files' order, null for
  a file the AI left out. Small models wrap the answer, write a list or
  answer with numbered lines instead of JSON
*/
const parseAssignments = ({ content, count }) => {
  const text = removeThinking({ text: String(content || '') })
  const json = readJson({ text })

  let folders = readLines({ text, count })
  if (Array.isArray(json)) folders = readList({ list: json, count })
  else if (json && typeof json === 'object') {
    const list = Object.values(json).find(value => Array.isArray(value))
    folders = list
      ? readList({ list, count })
      : readObject({ count, object: json })
  }
  return folders.map(value => cleanName({ value }) || null)
}

module.exports = {
  planPrompt,
  assignPrompt,
  parseFolderList,
  parseAssignments
}

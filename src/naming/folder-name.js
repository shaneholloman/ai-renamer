// The subfolder a renamed file goes into with --subfolders, relative to the
// folder it was given in, like "invoices" or "2026/12". File type, date and
// field folders are known once a file has its name, the folders the AI
// suggests come later from sort-into-folders.js, for all the files together
const { aiFields } = require('./fields')
const parseDate = require('./parse-date')
const { formatText, formatField } = require('./build-name')

// The values of --subfolders that are not a field
const folderModes = ['ai', 'date', 'file-type']

// The folder of each kind of file, files/get-file-type.js has the kinds
const typeFolders = {
  text: 'Text',
  raw: 'Images',
  audio: 'Audio',
  email: 'Emails',
  image: 'Images',
  video: 'Videos',
  pdf: 'Documents',
  document: 'Documents'
}

// Characters a folder name cannot have on Windows or macOS. A slash too, so
// a name in path case like two/words stays one folder
// eslint-disable-next-line no-control-regex
const illegal = /[/\\:*?"<>|\u0000-\u001f]/g
// Names Windows keeps for its devices
const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/i

// One folder's name, without dots or spaces at its ends, which Windows drops
const cleanFolder = ({ name }) => {
  const text = Array.from(String(name || '').replace(illegal, '-'))
    .slice(0, 60)
    .join('')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
  return reserved.test(text) ? `${text}-folder` : text
}

// A folder name the AI or ai-renamer wrote, in the case style of the names
const formatFolder = async ({ name, caseStyle }) => {
  const text = String(name || '').trim()
  return text
    ? cleanFolder({ name: await formatText({ text, caseStyle }) })
    : ''
}

// The year and month, from the date in the file (with a template that asks
// for it), the photo date, or when the file was made or last changed
const dateFolder = ({ values }) => {
  const date = [
    values.date,
    values.taken,
    values.created,
    values.modified,
    values.today
  ]
    .map(value => parseDate({ value }))
    .find(Boolean)
  return date ? `${date.format('YYYY')}/${date.format('MM')}` : ''
}

/*
  The folder of a renamed file by --subfolders: file-type, date, or a field
  like company. Empty without --subfolders or without a value, the file
  stays in its folder then. null with ai, the AI sorts the files once every
  file has a name
*/
const folderFor = async ({
  values,
  fileType,
  caseStyle,
  subfolders,
  dateFormat
}) => {
  if (!subfolders) return ''
  if (subfolders === 'ai') return null
  if (subfolders === 'date') return dateFolder({ values })
  if (subfolders === 'file-type') {
    return formatFolder({ caseStyle, name: typeFolders[fileType] })
  }

  const name = await formatField({
    values,
    caseStyle,
    dateFormat,
    key: subfolders
  })
  return cleanFolder({ name })
}

/*
  Folders by a field the template does not have ask the AI for it too.
  Without a template the AI fills in a title as well, which is the name then
*/
const withFolderField = ({ fields, template, subfolders }) => {
  const key = subfolders
  const byField = key && !folderModes.includes(key)
  if (!byField || fields.some(field => field.key === key)) {
    return { fields, template }
  }

  const known = [...aiFields, ...(template?.fields || [])].find(
    field => field.key === key
  )
  const field = {
    key,
    description: known?.description || `the ${key.replace(/-/g, ' ')}`
  }
  if (template) return { template, fields: [...fields, field] }

  const title = aiFields.find(item => item.key === 'title')
  const titleField = { key: 'title', description: title.description }
  return {
    fields: key === 'title' ? [titleField] : [titleField, field],
    template: { fields: [], pattern: '{title}', dateFormat: 'YYYY-MM-DD' }
  }
}

module.exports = { folderFor, folderModes, formatFolder, withFolderField }

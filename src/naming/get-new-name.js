const { folderFor } = require('./folder-name')
const askModel = require('../models/ask-model')
const generatePrompt = require('./generate-prompt')
const formatFilename = require('./format-filename')
const { nameFromAnswer } = require('./template-name')
const { formatSeconds } = require('../rename/format-time')

const oneLine = ({ text }) =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .trim()

/*
  The new name of a file without its extension, and the subfolder of
  --subfolders it goes into. The model gets the file as text or an image
  (converted) and answers with a name, or with the fields of the template.
  A template of file fields only needs no model
*/
const getNewName = async ({
  file,
  naming,
  verbose,
  settings,
  converted,
  fileValues,
  fileMetadata,
  previousNames
}) => {
  const { fileType } = file
  const { template, fields } = naming
  const { chars, caseStyle, subfolders } = settings
  let answer = ''

  if (!template || fields.length) {
    const prompt = generatePrompt({
      fields,
      caseStyle,
      fileMetadata,
      previousNames,
      maxChars: chars,
      text: converted?.text,
      tags: converted?.tags,
      filePath: file.filePath,
      source: settings.source,
      language: settings.language,
      exifData: converted?.exifData,
      sourceType: converted?.sourceType,
      customPrompt: settings.customPrompt
    })

    const startedAt = Date.now()
    answer = await askModel({
      prompt,
      settings,
      image: converted?.image,
      json: fields.length > 0
    })
    if (verbose) {
      const time = formatSeconds({ ms: Date.now() - startedAt })
      console.log(
        `   ↳ The AI answered in ${time}: ${oneLine({ text: answer })}`
      )
    }
  }

  if (template) {
    return nameFromAnswer({
      answer,
      fields,
      fileType,
      template,
      caseStyle,
      fileValues,
      subfolders,
      maxChars: chars
    })
  }

  const name = await formatFilename({
    caseStyle,
    maxChars: chars,
    content: answer
  })
  if (!name) {
    const reply = oneLine({ text: answer }).slice(0, 80)
    throw new Error(`The AI gave no usable name, it answered "${reply}"`)
  }

  const folder = await folderFor({
    fileType,
    caseStyle,
    subfolders,
    values: { ...fileValues }
  })
  return { name, folder }
}

module.exports = getNewName

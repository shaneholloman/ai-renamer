const path = require('path')
const moment = require('moment')
const fs = require('fs').promises

const { findFolderPath } = require('./free-path')
const getNewName = require('../naming/get-new-name')
const convertFile = require('../convert/convert-file')
const { readFileValues } = require('../naming/template-name')
const { addNumber, checkName, isNumberedName } = require('./rename-file')

// The first answer and two more when the name is taken by another file
const maxAsks = 3

// The file's dates for the prompt, missing where a drive does not keep them
const readFileMetadata = async ({ filePath }) => {
  const stats = await fs.stat(filePath).catch(() => null)
  const format = ({ date }) =>
    date && date.getTime() > 0
      ? moment(date).format('YYYY-MM-DD HH:mm')
      : undefined

  const created = format({ date: stats?.birthtime })
  const modified = format({ date: stats?.mtime })
  return created || modified ? { created, modified } : null
}

/*
  The new name of a file, in its subfolder with --subfolders. When the
  name is taken by another file the model is asked for another one, then a
  number is added like photo-2. Returns status ready with newPath, same
  when the file already has the name, or skipped with a reason. folder is
  the subfolder, null when the AI sorts the files later (--subfolders ai)
*/
const planRename = async ({
  file,
  naming,
  verbose,
  settings,
  transcribe,
  plannedPaths,
  canReadImages
}) => {
  const { filePath, fileType } = file
  const { template, fields } = naming
  const needsAi = !template || fields.length > 0
  const readsContent = needsAi && settings.source !== 'filename'

  const { frames } = settings
  const converted = readsContent
    ? await convertFile({ frames, filePath, fileType, transcribe })
    : null

  if (converted?.fileType === 'image' && canReadImages === false) {
    return {
      status: 'skipped',
      reason: `${settings.model} can't read images, pick a vision model with --model`
    }
  }

  const fileMetadata = readsContent
    ? await readFileMetadata({ filePath })
    : null
  // Without a converted file the photo date is read by readFileValues.
  // Folders by date need the file's dates too
  const exifData = converted ? converted.exifData || null : undefined
  const fileValues =
    template || settings.subfolders === 'date'
      ? await readFileValues({ filePath, fileType, exifData })
      : null

  const ext = path.extname(filePath)
  const ownFolder = path.dirname(filePath)
  const current = path.basename(filePath, ext)
  const { caseStyle } = settings
  const previousNames = []
  let name = ''
  let folder = ''
  let directory = ownFolder

  const toPath = ({ newName }) => path.join(directory, `${newName}${ext}`)
  const check = ({ newName }) =>
    checkName({ filePath, plannedPaths, newPath: toPath({ newName }) })
  const ready = ({ newName }) => ({
    folder,
    status: 'ready',
    newPath: toPath({ newName })
  })

  for (let ask = 0; ask < (needsAi ? maxAsks : 1); ask++) {
    const answer = await getNewName({
      file,
      naming,
      verbose,
      settings,
      converted,
      fileValues,
      fileMetadata,
      previousNames
    })
    name = answer.name
    folder = answer.folder
    // The subfolder is made in the folder the file was given in
    directory = folder
      ? await findFolderPath({ folder, root: file.root })
      : ownFolder

    const state = await check({ newName: name })
    if (state === 'same') return { folder, status: 'same' }
    if (state === 'free') return ready({ newName: name })
    // A file renamed before to photo-2 keeps its name in its folder
    const isNumbered = isNumberedName({ name, current, caseStyle })
    if (directory === ownFolder && isNumbered) return { folder, status: 'same' }
    if (!previousNames.includes(name)) previousNames.push(name)
  }

  for (let number = 2; ; number++) {
    const numbered = addNumber({ name, number, caseStyle })
    const state = await check({ newName: numbered })
    if (state === 'same') return { folder, status: 'same' }
    if (state === 'free') return ready({ newName: numbered })
  }
}

module.exports = planRename
module.exports.readFileMetadata = readFileMetadata

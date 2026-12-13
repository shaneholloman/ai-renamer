// Sorts renamed files into the folders the AI suggests with --subfolders ai.
// A run sorts all its files once they have their names, a watch one file
// at a time (sort-files.js)
const fs = require('fs').promises

const askModel = require('../models/ask-model')
const { formatSeconds } = require('./format-time')
const { providers } = require('../models/providers')
const sortIntoFolders = require('../naming/sort-into-folders')
const { isSkippedName, skippedFolders } = require('../files/collect-files')
const {
  planPrompt,
  assignPrompt,
  parseFolderList,
  parseAssignments
} = require('../naming/folder-prompt')

// A folder with more subfolders than this, like a Downloads folder full of
// old folders, gives none as context, they would only confuse the AI
const maxExisting = 60

// The folders already in the folders the files were given in
const readExisting = async ({ roots }) => {
  const names = new Set()
  for (const root of new Set(roots)) {
    const entries = await fs.readdir(root, { withFileTypes: true })
    entries
      .filter(
        entry =>
          entry.isDirectory() &&
          !isSkippedName({ name: entry.name }) &&
          !skippedFolders.includes(entry.name)
      )
      .forEach(entry => names.add(entry.name))
  }
  return names.size <= maxExisting ? [...names] : []
}

// One call to the model, which answers with JSON like template fields do
const createAsk = ({ verbose, settings }) => {
  const ask = async ({ mode, names, folders }) => {
    const writePrompt = mode === 'plan' ? planPrompt : assignPrompt
    const prompt = writePrompt({ names, folders, language: settings.language })

    const startedAt = Date.now()
    const content = await askModel({ prompt, settings, json: true })
    if (verbose) {
      const time = formatSeconds({ ms: Date.now() - startedAt })
      const answer = content.replace(/\s+/g, ' ').trim().slice(0, 300)
      console.log(`   ↳ The AI answered in ${time}: ${answer}`)
    }

    return mode === 'plan'
      ? parseFolderList({ content })
      : parseAssignments({ content, count: names.length })
  }
  return ask
}

/*
  The folder of each file, '' for a file the AI left out. files are
  { root, name }: the folder the subfolders are made in and the new name.
  Cloud models get bigger chunks of a long list than local ones
*/
const suggestFolders = async ({ files, verbose, settings, onProgress }) => {
  const folders = await readExisting({ roots: files.map(file => file.root) })
  const isCloud = providers[settings.provider].needsKey

  return sortIntoFolders({
    folders,
    onProgress,
    caseStyle: settings.caseStyle,
    names: files.map(file => file.name),
    ask: createAsk({ verbose, settings }),
    processType: isCloud ? 'cloud' : 'local'
  })
}

module.exports = suggestFolders

// Where a renamed file goes with --subfolders: a subfolder of the folder it
// was given in, under a name no other file has there. And the folders the
// files left empty, which are removed after a run, an --apply or an --undo
const path = require('path')
const fs = require('fs').promises

const { addNumber, checkName } = require('./rename-file')

// Files the system puts in folders, a folder with only these is empty
const systemFiles = ['.DS_Store', 'Thumbs.db', 'desktop.ini']

// A folder that is there in another case, like Invoices for invoices, is
// used as it is, so Linux does not get both
const findFolder = async ({ name, directory }) => {
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true })
    const match = entries.find(
      entry =>
        entry.isDirectory() && entry.name.toLowerCase() === name.toLowerCase()
    )
    return match ? match.name : name
  } catch {
    return name
  }
}

/*
  The path of a subfolder like "invoices" or "2026/12" in root. A part like
  .. that would leave root is dropped. It is not made here, a dry run makes
  no folders, rename-file.js makes it with the rename
*/
const findFolderPath = async ({ root, folder }) => {
  const names = String(folder)
    .split('/')
    .map(name => name.trim())
    .filter(name => name && name !== '.' && name !== '..')

  let directory = root
  for (const name of names) {
    directory = path.join(directory, await findFolder({ name, directory }))
  }
  return directory
}

/*
  The path of the file in directory under newName. When another file has
  that name, or will get it in this run (plannedPaths), a number is added
  like photo-2, so no file is ever written over
*/
const getFreePath = async ({
  newName,
  filePath,
  directory,
  caseStyle,
  plannedPaths
}) => {
  const { name, ext } = path.parse(newName)

  for (let number = 1; ; number++) {
    const filename =
      number > 1 ? `${addNumber({ name, number, caseStyle })}${ext}` : newName
    const newPath = path.join(directory, filename)
    const state = await checkName({ filePath, newPath, plannedPaths })
    if (state !== 'taken') return newPath
  }
}

const removeIfEmpty = async ({ directory }) => {
  try {
    const entries = await fs.readdir(directory)
    if (entries.some(entry => !systemFiles.includes(entry))) return
    for (const entry of entries) await fs.rm(path.join(directory, entry))
    await fs.rmdir(directory)
  } catch (err) {
    // Gone already, like a folder the user removed
    if (err.code === 'ENOENT') return
    console.log(
      `🟡 Could not remove the empty folder ${directory}: ${err.message}`
    )
  }
}

/*
  The folders files were moved out of, and their parents up to root, are
  removed when nothing is left in them, deepest first. sources are
  { root, directory }, root is the folder given and always stays
*/
const removeEmptyFolders = async ({ sources }) => {
  const directories = new Set()
  sources.forEach(({ root, directory }) => {
    let current = directory
    while (current.startsWith(`${root}${path.sep}`)) {
      directories.add(current)
      current = path.dirname(current)
    }
  })

  const deepestFirst = [...directories].sort(
    (a, b) => b.split(path.sep).length - a.split(path.sep).length
  )
  for (const directory of deepestFirst) await removeIfEmpty({ directory })
}

// The deepest folder both folders are in. A plan or a log has no folder
// given, a file moved into a subfolder of it has it here
const findCommonFolder = ({ folderA, folderB }) => {
  let folder = folderA
  const isOutside = () => {
    const relative = path.relative(folder, folderB)
    return relative === '..' || relative.startsWith(`..${path.sep}`)
  }
  while (isOutside()) folder = path.dirname(folder)
  return folder
}

module.exports = {
  getFreePath,
  findFolderPath,
  findCommonFolder,
  removeEmptyFolders
}

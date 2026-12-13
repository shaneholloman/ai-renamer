const path = require('path')
const fs = require('fs').promises

const formatCount = require('../cli/format-count')
const { exists, checkName } = require('./rename-file')
const toDisplayPath = require('../files/to-display-path')
const { readLog, markDone, findLatestLog } = require('./rename-log')
const { findCommonFolder, removeEmptyFolders } = require('./free-path')

/*
  Puts back the names of a run, the last one or the one of the log file
  given, in the reverse order. A file is skipped when it is gone or when
  its old name is taken again. A file moved into a subfolder goes back to
  its old folder, made again when the run removed it, and the folders the
  run made are removed when they are empty. The log is marked undone when
  every file got its name back, so the next --undo goes one run further
  back
*/
const undoRenames = async ({ logPath }) => {
  const file = logPath ? path.resolve(logPath) : await findLatestLog()
  if (!file) {
    console.log('🟡 There is no run to undo')
    return
  }

  let entries
  try {
    entries = await readLog({ logPath: file })
  } catch (err) {
    console.log(`🔴 Could not read ${file}: ${err.message}`)
    process.exitCode = 1
    return
  }

  console.log(`⚪ Undoing the renames in ${file}`)
  console.log('--------------------------------------------------')

  const sources = []
  let undone = 0
  let failed = 0

  for (const { oldPath, newPath } of entries.reverse()) {
    const oldName = toDisplayPath({ filePath: oldPath })
    const newName = toDisplayPath({ filePath: newPath })
    const folder = path.dirname(newPath)
    const root = findCommonFolder({
      folderB: folder,
      folderA: path.dirname(oldPath)
    })

    if (!(await exists({ filePath: newPath }))) {
      failed += 1
      console.log(`🟡 Not found: ${newName}`)
      continue
    }

    const state = await checkName({ filePath: newPath, newPath: oldPath })
    if (state === 'taken') {
      failed += 1
      console.log(`🟡 Skipped: ${oldName} exists again`)
      continue
    }

    try {
      await fs.mkdir(path.dirname(oldPath), { recursive: true })
      await fs.rename(newPath, oldPath)
      sources.push({ root, directory: folder })
      undone += 1
      console.log(
        `🟢 Renamed back: ${newName} to ${path.relative(root, oldPath)}`
      )
    } catch (err) {
      failed += 1
      console.log(`🔴 ${err.message} (${newName})`)
    }
  }

  await removeEmptyFolders({ sources })
  console.log('--------------------------------------------------')
  const total = formatCount({ count: entries.length, word: 'file' })
  console.log(`⚪ Renamed back ${undone} of ${total}`)

  if (failed) {
    process.exitCode = 1
    console.log(
      '⚪ The log is kept, so you can try again after fixing the files above'
    )
    return
  }
  await markDone({ logPath: file })
}

module.exports = undoRenames

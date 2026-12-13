const path = require('path')

const { divider } = require('./create-session')
const formatCount = require('../cli/format-count')
const suggestFolders = require('./suggest-folders')
const { toKey, renameFile } = require('./rename-file')
const { getFreePath, findFolderPath } = require('./free-path')

// A path as it is shown, inside the folder the file was given in
const show = ({ root, filePath }) => path.relative(root, filePath)

const showMove = ({ item }) =>
  `${show({ ...item })} to ${show({ root: item.root, filePath: item.newPath })}`

/*
  The new path of each file in the folder the AI picked for it, planned all
  at once, so two files with the same name in one folder get photo and
  photo-2. Files the AI gave no folder stay where they are
*/
const planMoves = async ({ session, folders }) => {
  const { toSort, settings, plannedPaths } = session
  const placed = []

  for (const [index, { root, filePath }] of toSort.entries()) {
    if (!folders[index]) continue
    const directory = await findFolderPath({ root, folder: folders[index] })
    const newPath = await getFreePath({
      filePath,
      directory,
      plannedPaths,
      caseStyle: settings.caseStyle,
      newName: path.basename(filePath)
    })
    plannedPaths.delete(toKey({ filePath }))
    plannedPaths.add(toKey({ filePath: newPath }))
    placed.push({
      root,
      newPath,
      filePath,
      folder: show({ root, filePath: directory })
    })
  }
  return placed
}

/*
  How many files went into how many folders, and the folders with their
  counts, the biggest first. unsorted are the files the AI gave no folder,
  a file that could not be moved has its own line
*/
const printSorted = ({ sorted, dryRun, unsorted }) => {
  const counts = new Map()
  sorted.forEach(({ folder }) =>
    counts.set(folder, (counts.get(folder) || 0) + 1)
  )

  const files = formatCount({ count: sorted.length, word: 'file' })
  const folders = formatCount({ count: counts.size, word: 'folder' })
  console.log(`⚪ ${dryRun ? 'Would sort' : 'Sorted'} ${files} into ${folders}`)
  const biggestFirst = [...counts].sort((a, b) => b[1] - a[1])
  biggestFirst.forEach(([folder, count]) =>
    console.log(`   ${folder}: ${formatCount({ count, word: 'file' })}`)
  )

  if (unsorted === 1) {
    console.log('🟡 1 file stays where it is, the AI gave it no folder')
  } else if (unsorted) {
    console.log(
      `🟡 ${unsorted} files stay where they are, the AI gave them no folder`
    )
  }
}

// Moves the files the run renamed into their folders, each move goes into
// the log. Returns the files that are in their folders now
const moveFiles = async ({ session, placed }) => {
  const sorted = []
  let logged = false

  for (const item of placed) {
    if (item.newPath === item.filePath) {
      sorted.push(item)
      continue
    }
    try {
      await renameFile({ filePath: item.filePath, newPath: item.newPath })
      await session.log.add({ oldPath: item.filePath, newPath: item.newPath })
      logged = true
      sorted.push(item)
      session.sources.push({
        root: item.root,
        directory: path.dirname(item.filePath)
      })
      console.log(`🟢 Moved: ${showMove({ item })}`)
    } catch (err) {
      process.exitCode = 1
      console.log(`🔴 ${err.message} (${show({ ...item })})`)
    }
  }

  if (logged) await session.log.compact()
  return sorted
}

/*
  --subfolders ai: once every file of the run has its new name, the AI
  reads all the names and sorts the files into folders that fit the whole
  list. A dry run shows the folders and saves them in its plan, --confirm
  shows them and asks once before the files are moved
*/
const sortFiles = async ({ session }) => {
  const { run, plan, confirm, toSort } = session
  if (!toSort.length) return

  const count = formatCount({ count: toSort.length, word: 'file' })
  console.log(divider)
  console.log(`⚪ Sorting ${count} into folders`)

  let folders
  try {
    folders = await suggestFolders({
      verbose: run.verbose,
      settings: session.settings,
      onProgress: ({ done, total }) => {
        if (total > 1) console.log(`⚪ Sorted part ${done} of ${total}`)
      },
      files: toSort.map(({ root, filePath }) => ({
        root,
        name: path.basename(filePath)
      }))
    })
  } catch (err) {
    process.exitCode = 1
    console.log(
      `🔴 Could not sort the files into folders, they stay where they are: ${err.message}`
    )
    return
  }

  const placed = await planMoves({ session, folders })
  const moves = placed.filter(item => item.newPath !== item.filePath)
  const unsorted = toSort.length - placed.length

  if (run.dryRun || confirm) {
    moves.forEach(item => console.log(`🔵 Would move: ${showMove({ item })}`))
  }

  if (run.dryRun) {
    for (const item of moves) {
      await plan.add({ oldPath: item.filePath, newPath: item.newPath })
    }
    if (moves.length) await plan.compact()
    printSorted({ unsorted, dryRun: true, sorted: placed })
    return
  }

  if (confirm && moves.length) {
    const files = formatCount({ count: moves.length, word: 'file' })
    const answer = await confirm.ask({
      question: `🟣 Move ${files} into these folders?`
    })
    if (answer === 'no' || answer === 'quit') {
      console.log('⚪ The files stay where they are')
      return
    }
  }

  const sorted = await moveFiles({ session, placed })
  printSorted({ sorted, unsorted })
}

/*
  A watch sorts each new file on its own as it comes, with the folders
  already in the watched folder as context. Gives the plan with the file's
  path in its folder
*/
const sortFile = async ({ file, plan, session }) => {
  const currentPath = plan.newPath || file.filePath
  const newName = path.basename(currentPath)
  const [folder] = await suggestFolders({
    settings: session.settings,
    verbose: session.run.verbose,
    files: [{ root: file.root, name: newName }]
  })
  if (!folder) return { ...plan, folder }

  const newPath = await getFreePath({
    newName,
    filePath: file.filePath,
    plannedPaths: session.plannedPaths,
    caseStyle: session.settings.caseStyle,
    directory: await findFolderPath({ folder, root: file.root })
  })
  return newPath === file.filePath
    ? { folder, status: 'same' }
    : { folder, newPath, status: 'ready' }
}

module.exports = { sortFile, sortFiles }

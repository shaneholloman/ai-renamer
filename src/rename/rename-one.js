const path = require('path')

const planRename = require('./plan-rename')
const { sortFile } = require('./sort-files')
const { formatSeconds } = require('./format-time')
const { toKey, renameFile } = require('./rename-file')

/*
  Names and renames one file of a session and shows it on one line that
  starts with step, like [3/120] or the time in watch mode. With --dry-run
  only the new name is shown, with --confirm the rename is asked first.
  timeLeft adds the time the other files will take. Returns newPath after
  a rename, fatal when the next files would fail the same way, quit when
  the user stopped. With --subfolders the file goes into its subfolder,
  with ai it waits in session.toSort for the other files of the run
*/
const renameOne = async ({ file, step, session, timeLeft }) => {
  const { run, counts, confirm } = session
  const oldName = file.displayPath
  const startedAt = Date.now()
  const timing = () => {
    const time = formatSeconds({ ms: Date.now() - startedAt })
    return ` (${[time, timeLeft?.()].filter(Boolean).join(', ')})`
  }

  let plan
  try {
    plan = await planRename({
      file,
      verbose: run.verbose,
      naming: session.naming,
      settings: session.settings,
      transcribe: session.transcribe,
      plannedPaths: session.plannedPaths,
      canReadImages: session.readsImages
    })
    // A watch has no other files to wait for, the AI sorts this one now
    if (plan.folder === null && !session.toSort) {
      plan = await sortFile({ file, plan, session })
    }
  } catch (err) {
    counts.failed += 1
    console.log(`🔴 ${step} ${err.message} (${oldName})`)
    if (err.noVision) session.readsImages = false
    return { fatal: err.fatal }
  }

  // The AI sorts it into a folder with the other files at the end
  const waitForFolder = ({ filePath }) => {
    if (plan.folder === null) session.toSort.push({ filePath, root: file.root })
  }

  if (plan.status !== 'ready') {
    counts.skipped += 1
    const message =
      plan.status === 'same' ? 'Already named' : `Skipped, ${plan.reason}`
    console.log(`⚪ ${step} ${message}: ${oldName}`)
    // An already named file still goes into a folder
    if (plan.status === 'same') waitForFolder({ filePath: file.filePath })
    return {}
  }

  const newName = path.relative(file.root, plan.newPath)

  if (run.dryRun) {
    session.plannedPaths.add(toKey({ filePath: plan.newPath }))
    await session.plan.add({ oldPath: file.filePath, newPath: plan.newPath })
    waitForFolder({ filePath: plan.newPath })
    counts.renamed += 1
    console.log(`🔵 ${step} Would rename: ${oldName} to ${newName}${timing()}`)
    return {}
  }

  if (session.askEach) {
    session.progress?.pause()
    const answer = await confirm.ask({
      question: `🟣 ${step} Rename ${oldName} to ${newName}?`
    })
    session.progress?.resume()
    if (answer === 'quit') return { quit: true }
    if (answer === 'all') session.askEach = false
    if (answer === 'no') {
      counts.skipped += 1
      return {}
    }
  }

  try {
    await renameFile({ filePath: file.filePath, newPath: plan.newPath })
    await session.log.add({ oldPath: file.filePath, newPath: plan.newPath })
    waitForFolder({ filePath: plan.newPath })
    // The folder it left is removed when nothing is left in it
    const source = path.dirname(file.filePath)
    if (path.dirname(plan.newPath) !== source) {
      session.sources.push({ root: file.root, directory: source })
    }
    counts.renamed += 1
    console.log(`🟢 ${step} Renamed: ${oldName} to ${newName}${timing()}`)
    return { newPath: plan.newPath }
  } catch (err) {
    counts.failed += 1
    console.log(`🔴 ${step} ${err.message} (${oldName})`)
    return {}
  }
}

module.exports = renameOne

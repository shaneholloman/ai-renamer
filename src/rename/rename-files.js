const renameOne = require('./rename-one')
const { sortFiles } = require('./sort-files')
const { readTimeLeft } = require('./format-time')
const { removeEmptyFolders } = require('./free-path')
const { createProgressBar } = require('./progress-bar')
const { printSummary, createSession } = require('./create-session')

/*
  Renames the files one by one and shows each one with its number and the
  time it took. In a terminal a progress bar under them shows how many are
  done and the time left, else each line shows the time left. Every rename
  goes into the log of the run so --undo can put the old names back. With
  --subfolders ai the AI sorts the files into folders at the end, and the
  folders files left empty are removed
*/
const renameFiles = async ({ run, files, naming, settings, canReadImages }) => {
  const session = createSession({ run, naming, settings, canReadImages })
  const total = files.length
  const { startedAt } = session
  session.progress = createProgressBar({ total, startedAt })
  let stopped = false

  try {
    for (const [index, file] of files.entries()) {
      const { quit, fatal } = await renameOne({
        file,
        session,
        step: `[${index + 1}/${total}]`,
        timeLeft: session.progress
          ? null
          : () => readTimeLeft({ total, startedAt, done: index + 1 })
      })
      session.progress?.tick()

      stopped = Boolean(quit || fatal)
      if (fatal) {
        console.log('🔴 Stopped, the other files would fail the same way')
      }
      if (stopped) break
    }
  } finally {
    session.progress?.stop()
  }

  try {
    if (session.toSort && !stopped) await sortFiles({ session })
  } finally {
    session.confirm?.close()
  }

  await removeEmptyFolders({ sources: session.sources })
  printSummary({ session })
  if (session.counts.failed) process.exitCode = 1
}

module.exports = renameFiles

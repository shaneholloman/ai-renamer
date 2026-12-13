// --subfolders ai: the AI sorts the renamed files of a run into folders
const path = require('path')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')

const { readLog } = require('../src/rename/rename-log')
const { runCli, makeTempFolder } = require('./helpers/run-cli')
const {
  startFakeServer,
  readOriginalName,
  createSortingAnswer
} = require('./helpers/fake-server')

// A home folder with a files folder in it, removed with the server after
// the test, also when it fails
const setup = async ({ t, name, server }) => {
  const home = await makeTempFolder({ name })
  const folder = path.join(home, 'files')
  await fs.mkdir(folder)
  t.after(async () => {
    await server?.close()
    await fs.rm(home, { recursive: true, force: true })
  })
  return { home, folder }
}

// Every file and folder inside, like sub and sub/c.txt
const listTree = async ({ folder }) =>
  (await fs.readdir(folder, { recursive: true })).sort()

const writeFiles = async ({ folder, names }) => {
  for (const name of names) {
    await fs.mkdir(path.dirname(path.join(folder, name)), { recursive: true })
    await fs.writeFile(path.join(folder, name), name)
  }
}

// The old and new paths of the only log or plan in a folder, inside root
const readRows = async ({ folder, root }) => {
  const [name] = await fs.readdir(folder)
  const rows = await readLog({ logPath: path.join(folder, name) })
  return rows.map(({ oldPath, newPath }) => [
    path.relative(root, oldPath),
    path.relative(root, newPath)
  ])
}

test('--subfolders ai sorts the renamed files into folders, --undo puts them back', async t => {
  const server = await startFakeServer({
    answer: createSortingAnswer({
      folders: { invoice: 'invoices', beach: 'Vacation Photos' },
      names: {
        beach: 'beach day',
        scan1: 'acme invoice',
        todo: 'shopping list',
        scan2: 'globex invoice',
        'old-invoice': 'old invoice'
      }
    })
  })
  const { home, folder } = await setup({ t, server, name: 'sort-ai' })
  const names = [
    'beach.txt',
    'scan1.txt',
    'todo.txt',
    'sub/scan2.txt',
    'Invoices/old-invoice.txt'
  ]
  await writeFiles({ folder, names })
  const before = await listTree({ folder })

  const result = await runCli({
    home,
    args: [
      folder,
      '-s',
      '-p',
      'openai',
      '-a',
      'test-key',
      '-u',
      server.baseURL,
      '-m',
      'gpt-5-mini',
      '--subfolders',
      'ai'
    ]
  })
  assert.equal(result.code, 0, result.output)
  const { output } = result
  assert.match(output, /Subfolders: ai, the AI picks folders for all the files/)
  assert.match(output, /Already named: Invoices\/old-invoice\.txt/)
  assert.match(output, /Sorting 5 files into folders/)
  // The folder that is there keeps its name, sub is gathered at the top
  assert.match(
    output,
    /Moved: sub\/globex-invoice\.txt to Invoices\/globex-invoice\.txt/
  )
  assert.match(
    output,
    /Moved: beach-day\.txt to vacation-photos\/beach-day\.txt/
  )
  assert.match(
    output,
    /Sorted 4 files into 2 folders\n {3}Invoices: 3 files\n {3}vacation-photos: 1 file\n/
  )
  assert.match(output, /1 file stays where it is, the AI gave it no folder/)
  assert.match(output, /Renamed 4 files, skipped 1 and 0 failed/)
  assert.deepEqual(await listTree({ folder }), [
    'Invoices',
    'Invoices/acme-invoice.txt',
    'Invoices/globex-invoice.txt',
    'Invoices/old-invoice.txt',
    'shopping-list.txt',
    'vacation-photos',
    'vacation-photos/beach-day.txt'
  ])

  // The folders that are there are the context, with JSON asked for
  const sort = server.requests.find(request =>
    request.body?.messages?.[0].content.startsWith('Sort these files')
  )
  assert.match(sort.body.messages[0].content, /fit none: Invoices, sub\n/)
  assert.deepEqual(sort.body.response_format, { type: 'json_object' })

  // The log has each file's first and last path
  const logs = path.join(home, '.ai-renamer', 'logs')
  assert.deepEqual(await readRows({ folder: logs, root: folder }), [
    ['beach.txt', 'vacation-photos/beach-day.txt'],
    ['scan1.txt', 'Invoices/acme-invoice.txt'],
    ['sub/scan2.txt', 'Invoices/globex-invoice.txt'],
    ['todo.txt', 'shopping-list.txt']
  ])

  const undo = await runCli({ home, args: ['--undo'] })
  assert.equal(undo.code, 0, undo.output)
  assert.match(
    undo.output,
    /Renamed back: .*globex-invoice\.txt to sub\/scan2\.txt/
  )
  assert.deepEqual(await listTree({ folder }), before)
})

test('a dry run shows the folders and --apply moves the files there', async t => {
  const server = await startFakeServer({
    answer: createSortingAnswer({
      folders: { invoice: 'Invoices', beach: 'Vacation Photos' },
      names: {
        b: 'beach day',
        a: 'acme invoice',
        c: 'acme invoice',
        'globex-invoice': 'globex invoice'
      }
    })
  })
  const { home, folder } = await setup({ t, server, name: 'sort-dry' })
  const names = ['a.txt', 'b.txt', 'globex-invoice.txt', 'sub/c.txt']
  await writeFiles({ folder, names })
  const before = await listTree({ folder })

  const dry = await runCli({
    home,
    args: [
      folder,
      '-s',
      '-u',
      server.baseURL,
      '-m',
      'gemma3:4b',
      '--subfolders',
      'ai',
      '-n',
      '-v'
    ]
  })
  assert.equal(dry.code, 0, dry.output)
  assert.match(
    dry.output,
    /Would move: acme-invoice\.txt to invoices\/acme-invoice\.txt/
  )
  // Two files with one name in a folder get a number
  assert.match(
    dry.output,
    /Would move: sub\/acme-invoice\.txt to invoices\/acme-invoice-2\.txt/
  )
  // An already named file goes into a folder too
  assert.match(
    dry.output,
    /Would move: globex-invoice\.txt to invoices\/globex-invoice\.txt/
  )
  assert.match(
    dry.output,
    /Would sort 4 files into 2 folders\n {3}invoices: 3 files/
  )
  assert.match(dry.output, /↳ The AI answered in \d+\.\ds: \{"1":"Invoices"/)
  assert.deepEqual(await listTree({ folder }), before)

  const plans = path.join(home, '.ai-renamer', 'plans')
  assert.deepEqual(await readRows({ folder: plans, root: folder }), [
    ['a.txt', 'invoices/acme-invoice.txt'],
    ['b.txt', 'vacation-photos/beach-day.txt'],
    ['sub/c.txt', 'invoices/acme-invoice-2.txt'],
    ['globex-invoice.txt', 'invoices/globex-invoice.txt']
  ])

  // The AI is not running any more, the folders come from the plan
  await server.close()
  const applied = await runCli({ home, args: ['--apply'] })
  assert.equal(applied.code, 0, applied.output)
  assert.match(
    applied.output,
    /Renamed: .*c\.txt to invoices\/acme-invoice-2\.txt/
  )
  assert.match(applied.output, /Renamed 4 of 4 files/)
  assert.deepEqual(await listTree({ folder }), [
    'invoices',
    'invoices/acme-invoice-2.txt',
    'invoices/acme-invoice.txt',
    'invoices/globex-invoice.txt',
    'vacation-photos',
    'vacation-photos/beach-day.txt'
  ])

  const undo = await runCli({ home, args: ['--undo'] })
  assert.equal(undo.code, 0, undo.output)
  assert.deepEqual(await listTree({ folder }), before)
})

test('--confirm shows the folders and asks once before moving', async t => {
  const server = await startFakeServer({
    answer: createSortingAnswer({
      folders: { note: 'Notes' },
      names: {
        a: 'first note',
        b: 'second note',
        'first-note': 'first note',
        'second-note': 'second note'
      }
    })
  })
  const { home, folder } = await setup({ t, server, name: 'sort-confirm' })
  await writeFiles({ folder, names: ['a.txt', 'b.txt'] })

  const result = await runCli({
    home,
    input: 'a\nn\n',
    args: [
      folder,
      '-u',
      server.baseURL,
      '-m',
      'gemma3:4b',
      '--subfolders',
      'ai',
      '--confirm'
    ]
  })
  assert.equal(result.code, 0, result.output)
  assert.match(
    result.output,
    /Would move: first-note\.txt to notes\/first-note\.txt/
  )
  assert.match(result.output, /Move 2 files into these folders\? .*n\n/)
  assert.match(result.output, /The files stay where they are/)
  assert.deepEqual(await listTree({ folder }), [
    'first-note.txt',
    'second-note.txt'
  ])

  // A file has the name of the folder, so it can't be made
  await fs.writeFile(path.join(folder, 'notes'), 'in the way')
  const blocked = await runCli({ home, args: [folder] })
  assert.equal(blocked.code, 1)
  assert.match(blocked.output, /Already named: first-note\.txt/)
  assert.match(blocked.output, /🔴 .*notes.* \(first-note\.txt\)/)
  assert.match(blocked.output, /Sorted 0 files into 0 folders/)
})

test('a long list is sorted in parts, a failed sort leaves the files', async t => {
  const failures = []
  let failSort = false
  const server = await startFakeServer({
    failures,
    answer: ({ prompt }) => {
      if (prompt.startsWith('These are')) return '{"folders": ["Notes"]}'
      if (prompt.startsWith('Sort these files')) {
        const count = prompt.match(/^\d+\. /gm).length
        return JSON.stringify(
          Object.fromEntries(
            Array.from({ length: count }, (_, index) => [index + 1, 'Notes'])
          )
        )
      }
      // The request after this one, which sorts the files, fails
      if (failSort) failures.push(400)
      return `${readOriginalName({ prompt })} note`
    }
  })
  const { home, folder } = await setup({ t, server, name: 'sort-long' })
  await writeFiles({
    folder,
    names: Array.from({ length: 85 }, (_, index) => `file-${index}.txt`)
  })

  const long = await runCli({
    home,
    args: [
      folder,
      '-u',
      server.baseURL,
      '-m',
      'gemma3:4b',
      '-x',
      '40',
      '--subfolders',
      'ai',
      '-n'
    ]
  })
  assert.equal(long.code, 0, long.output)
  assert.match(
    long.output,
    /Sorted part 1 of 3\n.*Sorted part 2 of 3\n.*Sorted part 3 of 3/s
  )
  assert.match(
    long.output,
    /Would sort 85 files into 1 folder\n {3}notes: 85 files/
  )
  const plan = server.requests.find(request =>
    request.body?.prompt?.startsWith('These are')
  )
  assert.match(plan.body.prompt, /^These are 85 of the files/)

  const other = path.join(home, 'other')
  await writeFiles({ folder: other, names: ['last.txt'] })
  failSort = true
  const failed = await runCli({ home, args: [other, '--subfolders', 'ai'] })
  assert.equal(failed.code, 1)
  assert.match(
    failed.output,
    /Could not sort the files into folders, they stay where they are: /
  )
  assert.deepEqual(await listTree({ folder: other }), ['last-note.txt'])
})

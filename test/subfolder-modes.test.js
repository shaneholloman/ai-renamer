// --subfolders by file type, date or a field, the setting, and a watch
// that sorts each new file
const path = require('path')
const moment = require('moment')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')

const { runCli, startCli, makeTempFolder } = require('./helpers/run-cli')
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

const wait = ({ ms }) => new Promise(resolve => setTimeout(resolve, ms))

test('files go into folders by file type, date or a field', async t => {
  const prompts = []
  const server = await startFakeServer({
    answer: ({ prompt }) => {
      prompts.push(prompt)
      const original = readOriginalName({ prompt })
      if (!prompt.includes('JSON')) return `${original} renamed`
      return original === 'acme'
        ? '{"title": "Acme bill", "company": "Acme Corp", "date": "2024-07-16"}'
        : '{"title": "Plain note", "company": null}'
    }
  })
  const { home, folder } = await setup({ t, server, name: 'sort-modes' })
  await writeFiles({ folder, names: ['acme.txt', 'note.txt'] })
  await fs.writeFile(
    path.join(folder, 'mail.eml'),
    'Subject: Hello\nFrom: a@example.com\n\nSee you soon'
  )
  const before = await listTree({ folder })
  const run = ({ args }) =>
    runCli({
      home,
      args: [
        folder,
        '-u',
        server.baseURL,
        '-m',
        'gemma3:4b',
        '-x',
        '40',
        ...args
      ]
    })

  const byType = await run({ args: ['--subfolders', 'file-type'] })
  assert.equal(byType.code, 0, byType.output)
  assert.match(
    byType.output,
    /Subfolders: file-type, like Images, Videos and Documents/
  )
  assert.match(byType.output, /Renamed: acme\.txt to text\/acme-renamed\.txt/)
  assert.deepEqual(await listTree({ folder }), [
    'emails',
    'emails/mail-renamed.eml',
    'text',
    'text/acme-renamed.txt',
    'text/note-renamed.txt'
  ])
  const undo = await runCli({ home, args: ['--undo'] })
  assert.equal(undo.code, 0, undo.output)
  assert.deepEqual(await listTree({ folder }), before)

  // The date the file was made, or the one the AI read with {date}
  const month = moment().format('YYYY/MM')
  const byDate = await run({ args: ['--subfolders', 'date', '-n'] })
  assert.match(
    byDate.output,
    /Subfolders: date, a folder for each year and month/
  )
  assert.ok(
    byDate.output.includes(
      `Would rename: note.txt to ${month}/note-renamed.txt`
    ),
    byDate.output
  )
  const byTemplateDate = await run({
    args: ['--subfolders', 'date', '-t', '{date}_{title}', '-n']
  })
  assert.match(
    byTemplateDate.output,
    /Would rename: acme\.txt to 2024\/07\/2024-07-16_acme-bill\.txt/
  )

  // Without a template the AI reads the field and a title, the name
  await fs.mkdir(path.join(folder, 'acme-corp'))
  await fs.writeFile(path.join(folder, 'acme-corp', 'acme-bill.txt'), 'here')
  const byCompany = await run({
    args: ['--subfolders', 'company', '--template', '']
  })
  assert.equal(byCompany.code, 0, byCompany.output)
  assert.match(
    byCompany.output,
    /Subfolders: company, a folder for each company/
  )
  assert.doesNotMatch(byCompany.output, /Template:/)
  assert.match(prompts.at(-1), /- title: .*\n- company: the company/)
  // A name taken in the folder gets a number, a file without a company
  // stays where it is
  assert.match(
    byCompany.output,
    /Renamed: acme\.txt to acme-corp\/acme-bill-2\.txt/
  )
  assert.match(byCompany.output, /Renamed: note\.txt to plain-note\.txt/)
})

test('the --subfolders setting is saved, shown and turned off', async t => {
  const server = await startFakeServer({
    answer: createSortingAnswer({ names: {}, folders: { renamed: 'Files' } })
  })
  const { home, folder } = await setup({ t, server, name: 'sort-settings' })
  await writeFiles({ folder, names: ['a.txt', 'b.txt'] })
  const configPath = path.join(home, '.ai-renamer', 'config.json')
  const readConfig = async () =>
    JSON.parse(await fs.readFile(configPath, 'utf8'))
  const run = ({ args }) =>
    runCli({ home, args: [folder, '-u', server.baseURL, '-n', ...args] })

  const saved = await run({
    args: ['-m', 'gemma3:4b', '--subfolders', 'Project-Code']
  })
  assert.equal(saved.code, 0, saved.output)
  assert.equal((await readConfig()).subfolders, 'project-code')
  assert.match(
    saved.output,
    /Subfolders: project-code, a folder for each project code/
  )
  assert.match((await run({ args: [] })).output, /Subfolders: project-code/)

  const off = await run({ args: ['--subfolders', 'off'] })
  assert.equal(off.code, 0, off.output)
  assert.equal((await readConfig()).subfolders, undefined)
  assert.doesNotMatch(off.output, /Subfolders:/)

  const fileField = await run({ args: ['--subfolders', 'created'] })
  assert.equal(fileField.code, 1)
  assert.match(
    fileField.output,
    /\{created\} is read from the file, the AI can't sort by it/
  )
  const wrong = await run({ args: ['--subfolders', 'my folder'] })
  assert.equal(wrong.code, 1)
  assert.match(
    wrong.output,
    /"my folder" can't be --subfolders\. Use ai, file-type/
  )

  // A template that needs no AI still needs it to sort the files
  const noAi = await run({ args: ['-t', '{original}', '--subfolders', 'ai'] })
  assert.equal(noAi.code, 0, noAi.output)
  assert.match(noAi.output, /Model: gemma3:4b/)
  assert.match(noAi.output, /Already named: a\.txt/)
  assert.match(noAi.output, /Would sort 0 files into 0 folders/)
  assert.match(noAi.output, /2 files stay where they are, the AI gave them/)
  await run({ args: ['--subfolders', '', '-t', ''] })
  assert.equal((await readConfig()).subfolders, undefined)
})

test('a watch sorts each new file into the folders already there', async t => {
  const prompts = []
  const server = await startFakeServer({
    answer: createSortingAnswer({
      prompts,
      folders: { report: 'reports' },
      names: {
        q3: 'q3 report',
        q4: 'q4 report',
        todo: 'shopping list',
        'q5-report': 'q5 report'
      }
    })
  })
  const { home, folder } = await setup({ t, server, name: 'sort-watch' })
  await writeFiles({ folder, names: ['Reports/old-report.txt'] })

  const cli = startCli({
    home,
    args: [
      folder,
      '-s',
      '--watch',
      '-u',
      server.baseURL,
      '-m',
      'gemma3:4b',
      '--subfolders',
      'ai'
    ]
  })
  t.after(() => cli.stop())
  await cli.waitFor({ pattern: /Watching .* for new files/ })

  await writeFiles({
    folder,
    names: ['q3.txt', 'sub/q4.txt', 'todo.txt', 'Reports/q5-report.txt']
  })
  await cli.waitFor({ pattern: /Renamed: q3\.txt to Reports\/q3-report\.txt/ })
  await cli.waitFor({
    pattern: /Renamed: sub\/q4\.txt to Reports\/q4-report\.txt/
  })
  await cli.waitFor({ pattern: /Renamed: todo\.txt to shopping-list\.txt/ })
  await cli.waitFor({ pattern: /Already named: Reports\/q5-report\.txt/ })
  // The files moved into Reports are not new files
  await wait({ ms: 3000 })

  const { code, output } = await cli.stop()
  assert.equal(code, 0, output)
  assert.match(output, /Renamed 3 files, skipped 1/)
  assert.doesNotMatch(output, /Renamed: Reports\//)
  const sort = prompts.find(prompt => prompt.includes('1. q3-report.txt'))
  assert.match(sort, /fit none: Reports/)
  assert.deepEqual(await listTree({ folder }), [
    'Reports',
    'Reports/old-report.txt',
    'Reports/q3-report.txt',
    'Reports/q4-report.txt',
    'Reports/q5-report.txt',
    'shopping-list.txt'
  ])

  const undo = await runCli({ home, args: ['--undo'] })
  assert.equal(undo.code, 0, undo.output)
  assert.deepEqual(await listTree({ folder }), [
    'Reports',
    'Reports/old-report.txt',
    'Reports/q5-report.txt',
    'q3.txt',
    'sub',
    'sub/q4.txt',
    'todo.txt'
  ])
})

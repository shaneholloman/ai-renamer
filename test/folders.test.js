const os = require('os')
const path = require('path')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')

const { toKey } = require('../src/rename/rename-file')
const { formatField } = require('../src/naming/build-name')
const sortIntoFolders = require('../src/naming/sort-into-folders')
const { readLog, createRenameLog } = require('../src/rename/rename-log')
const {
  getFreePath,
  findFolderPath,
  findCommonFolder,
  removeEmptyFolders
} = require('../src/rename/free-path')
const {
  folderFor,
  formatFolder,
  withFolderField
} = require('../src/naming/folder-name')
const {
  planPrompt,
  assignPrompt,
  parseFolderList,
  parseAssignments
} = require('../src/naming/folder-prompt')

const tempFolder = async ({ t, name }) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), `ai-renamer-${name}-`))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  return folder
}

const exists = filePath =>
  fs.access(filePath).then(
    () => true,
    () => false
  )

test('the folder prompts list the files and the folders already there', () => {
  const names = ['acme-invoice.pdf', 'beach.jpg']
  const plan = planPrompt({ names, folders: ['Invoices'], language: 'Turkish' })
  assert.match(plan, /^These are 2 of the files a user wants sorted/)
  assert.match(plan, /\n1\. acme-invoice\.pdf\n2\. beach\.jpg\n/)
  assert.match(plan, /keep the ones that fit: Invoices/)
  assert.match(plan, /Write the folder names in Turkish/)
  assert.match(plan, /\{"folders": \["Invoices", "Screenshots"\]\}$/)
  assert.doesNotMatch(
    planPrompt({ names, folders: [], language: 'English' }),
    /already there/
  )

  const assign = assignPrompt({
    names,
    language: 'English',
    folders: ['Invoices']
  })
  assert.match(assign, /^Sort these files into folders/)
  assert.match(assign, /fit none: Invoices/)
  assert.match(assign, /\{"1": "Invoices", "2": "Screenshots"\}$/)
  assert.doesNotMatch(
    assignPrompt({ names, folders: [], language: 'English' }),
    /fit none/
  )
})

test('parseFolderList reads JSON, lists and lines', () => {
  const read = content => parseFolderList({ content })
  assert.deepEqual(
    read('{"folders": ["Invoices", "Screenshots", "Invoices"]}'),
    ['Invoices', 'Screenshots']
  )
  // The thinking of a reasoning model can hold braces too
  assert.deepEqual(
    read('<think>{"x": 1}</think>["Invoices", "null", "**Photos**"]'),
    ['Invoices', 'Photos']
  )
  assert.deepEqual(read("{'folders': ['Invoices', 'Receipts',]}"), [
    'Invoices',
    'Receipts'
  ])
  assert.deepEqual(read('1. Invoices\n- Screenshots\n\n* Photos'), [
    'Invoices',
    'Screenshots',
    'Photos'
  ])
  assert.deepEqual(read(null), [])
})

test('parseAssignments reads numbered objects, lists and lines', () => {
  const read = ({ content, count }) => parseAssignments({ content, count })
  assert.deepEqual(
    read({
      count: 3,
      content: '{"1": "Invoices", "2": "Screenshots", "3": null, "9": "Out"}'
    }),
    ['Invoices', 'Screenshots', null]
  )
  assert.deepEqual(
    read({ count: 2, content: '{"files": {"1": "Invoices"}}' }),
    ['Invoices', null]
  )
  assert.deepEqual(read({ count: 1, content: '{"result": "none"}' }), [null])
  assert.deepEqual(
    read({ count: 2, content: '["Invoices", "Photos", "More"]' }),
    ['Invoices', 'Photos']
  )
  assert.deepEqual(
    read({
      count: 3,
      content: JSON.stringify({
        files: [
          { number: 2, folder: 'Photos' },
          { file: 1, category: 'Invoices' },
          { id: '3', name: 'Docs' },
          { n: 7, folder: 'Out' }
        ]
      })
    }),
    ['Invoices', 'Photos', 'Docs']
  )
  assert.deepEqual(
    read({
      count: 4,
      content:
        'Here you go:\n1: Invoices\n**2**. beach.jpg -> Vacation Photos\n3) Screenshots\n- 4 = Misc\n8. Out'
    }),
    ['Invoices', 'Vacation Photos', 'Screenshots', 'Misc']
  )
  assert.deepEqual(
    read({ count: 1, content: '<think>{"1": "x"}</think>{"1": "Invoices"}' }),
    ['Invoices']
  )
  // Braces that are not JSON, the numbered lines are read then
  assert.deepEqual(read({ count: 1, content: 'Here {1: x}\n1: Invoices' }), [
    'Invoices'
  ])
  assert.deepEqual(read({ count: 2, content: null }), [null, null])
})

test('sortIntoFolders asks once for a short list and again for skipped files', async () => {
  const calls = []
  const answers = [
    ['invoices', 'Vacation Photos', null, null],
    ['VACATION PHOTOS', '']
  ]
  const progress = []
  const folders = await sortIntoFolders({
    processType: 'local',
    folders: ['Invoices'],
    caseStyle: 'kebabCase',
    onProgress: value => progress.push(value),
    names: ['acme-invoice.pdf', 'beach.jpg', 'sea.jpg', 'notes.txt'],
    ask: async request => {
      calls.push(request)
      return answers[calls.length - 1]
    }
  })

  // A folder that is there keeps its name, a new one gets the case style
  assert.deepEqual(folders, [
    'Invoices',
    'vacation-photos',
    'vacation-photos',
    ''
  ])
  assert.deepEqual(
    calls.map(({ mode, names }) => [mode, names.length]),
    [
      ['assign', 4],
      ['assign', 2]
    ]
  )
  assert.deepEqual(calls[1].names, ['sea.jpg', 'notes.txt'])
  assert.deepEqual(calls[1].folders, ['Invoices'])
  assert.deepEqual(progress, [{ total: 1, done: 1 }])

  // Every file has a folder, nothing is asked again
  const once = await sortIntoFolders({
    names: ['a.txt'],
    caseStyle: 'noCase',
    ask: async () => ['Notes']
  })
  assert.deepEqual(once, ['Notes'])
})

test('a long list is planned from a sample, then sorted in chunks', async () => {
  const names = Array.from({ length: 250 }, (_, index) => `file-${index}`)
  const calls = []
  const progress = []
  const ask = async request => {
    calls.push(request)
    if (request.mode === 'plan') return ['Invoices', 'Photos', 'invoices']
    return request.names.map((_, index) => (index % 2 ? 'Photos' : 'Invoices'))
  }

  const folders = await sortIntoFolders({
    ask,
    names,
    processType: 'local',
    caseStyle: 'kebabCase',
    onProgress: value => progress.push(value)
  })
  assert.equal(folders.length, 250)
  assert.deepEqual([...new Set(folders)], ['invoices', 'photos'])
  assert.equal(calls[0].mode, 'plan')
  assert.equal(calls[0].names.length, 120)
  // The sample is taken from the whole list
  assert.deepEqual(calls[0].names.slice(0, 3), ['file-0', 'file-2', 'file-4'])
  assert.deepEqual(
    calls.slice(1).map(call => [call.mode, call.names.length]),
    [
      ['assign', 80],
      ['assign', 80],
      ['assign', 80],
      ['assign', 10]
    ]
  )
  assert.deepEqual(calls[1].folders, ['invoices', 'photos'])
  assert.deepEqual(progress.at(-1), { total: 5, done: 5 })

  // Cloud models take bigger chunks, the whole list is the sample
  calls.length = 0
  await sortIntoFolders({ ask, names, caseStyle: 'kebabCase' })
  assert.deepEqual(
    calls.map(call => [call.mode, call.names.length]),
    [
      ['plan', 250],
      ['assign', 200],
      ['assign', 50]
    ]
  )
})

test('folderFor puts files in folders by type, date or a field', async () => {
  const folder = options =>
    folderFor({ values: {}, caseStyle: 'kebabCase', ...options })

  assert.equal(await folder({ subfolders: '' }), '')
  assert.equal(await folder({ subfolders: 'ai' }), null)

  assert.equal(
    await folder({ subfolders: 'file-type', fileType: 'raw' }),
    'images'
  )
  assert.equal(
    await folder({
      fileType: 'pdf',
      subfolders: 'file-type',
      caseStyle: 'pascalCase'
    }),
    'Documents'
  )
  assert.equal(
    await folder({
      fileType: 'email',
      caseStyle: 'noCase',
      subfolders: 'file-type'
    }),
    'Emails'
  )

  // The date in the file first, then the photo, created and modified dates
  const date = values => folder({ values, subfolders: 'date' })
  assert.equal(
    await date({ date: '2024-07-16', taken: new Date(2023, 0, 5) }),
    '2024/07'
  )
  assert.equal(
    await date({ date: 'no date', created: new Date(2025, 2, 2) }),
    '2025/03'
  )
  assert.equal(await date({ modified: new Date(2022, 10, 1) }), '2022/11')
  assert.equal(await date({}), '')

  const field = ({ values, subfolders }) => folder({ values, subfolders })
  assert.equal(
    await field({ subfolders: 'company', values: { company: 'Acme Corp' } }),
    'acme-corp'
  )
  assert.equal(
    await field({ subfolders: 'currency', values: { amount: '$12.50' } }),
    'USD'
  )
  // A file without the field stays where it is
  assert.equal(
    await field({ subfolders: 'company', values: { company: null } }),
    ''
  )
})

test('folder names are cleaned for every system', async () => {
  const format = ({ name, caseStyle = 'noCase' }) =>
    formatFolder({ name, caseStyle })
  // A slash would make two folders
  assert.equal(await format({ name: 'Taxes/2024' }), 'Taxes-2024')
  assert.equal(await format({ name: ' ..Hidden.. ' }), 'Hidden')
  assert.equal(
    await format({ name: 'con', caseStyle: 'kebabCase' }),
    'con-folder'
  )
  assert.equal((await format({ name: 'a'.repeat(80) })).length, 60)
  assert.equal(await format({ name: '   ' }), '')
  assert.equal(await format({ name: undefined }), '')

  assert.equal(
    await formatField({
      key: 'date',
      dateFormat: 'YYYY',
      caseStyle: 'kebabCase',
      values: { taken: new Date(2024, 6, 16) }
    }),
    '2024'
  )
})

test('withFolderField asks the AI for the field of the folders', () => {
  const fields = [{ key: 'title', description: 'a short description' }]
  const template = { fields: [], pattern: '{date}_{title}', dateFormat: 'YYYY' }

  for (const subfolders of ['', 'ai', 'date', 'file-type', 'title']) {
    const result = withFolderField({ fields, template, subfolders })
    assert.equal(result.fields, fields)
    assert.equal(result.template, template)
  }

  const company = withFolderField({ fields, template, subfolders: 'company' })
  assert.equal(company.template, template)
  assert.deepEqual(company.fields[1], {
    key: 'company',
    description: 'the company or organization that issued or sent it'
  })

  const saved = withFolderField({
    fields,
    subfolders: 'policy-number',
    template: {
      ...template,
      fields: [{ key: 'policy-number', description: 'the policy, like P-1' }]
    }
  })
  assert.equal(saved.fields[1].description, 'the policy, like P-1')
  assert.equal(
    withFolderField({ fields, template, subfolders: 'project-code' }).fields[1]
      .description,
    'the project code'
  )

  // Without a template the AI fills in a title too, which is the name
  const noTemplate = withFolderField({
    fields: [],
    template: null,
    subfolders: 'company'
  })
  assert.deepEqual(
    noTemplate.fields.map(field => field.key),
    ['title', 'company']
  )
  assert.equal(noTemplate.template.pattern, '{title}')
  const byTitle = withFolderField({
    fields: [],
    template: null,
    subfolders: 'title'
  })
  assert.deepEqual(
    byTitle.fields.map(field => field.key),
    ['title']
  )
})

test('subfolders are found in any letter case and never leave the folder', async t => {
  const root = await tempFolder({ t, name: 'free-path' })
  await fs.mkdir(path.join(root, 'Invoices'))
  await fs.writeFile(path.join(root, 'Invoices', 'acme.pdf'), 'acme')

  assert.equal(
    await findFolderPath({ root, folder: 'invoices' }),
    path.join(root, 'Invoices')
  )
  assert.equal(
    await findFolderPath({ root, folder: '../../etc/./2026/12' }),
    path.join(root, 'etc', '2026', '12')
  )

  const invoices = path.join(root, 'Invoices')
  const free = options =>
    getFreePath({
      newName: 'acme.pdf',
      directory: invoices,
      caseStyle: 'kebabCase',
      filePath: path.join(root, 'scan.pdf'),
      ...options
    })
  assert.equal(await free(), path.join(invoices, 'acme-2.pdf'))
  assert.equal(
    await free({ caseStyle: 'snakeCase' }),
    path.join(invoices, 'acme_2.pdf')
  )
  // A path another file of the run will get is taken too
  assert.equal(
    await free({
      plannedPaths: new Set([
        toKey({ filePath: path.join(invoices, 'acme-2.pdf') })
      ])
    }),
    path.join(invoices, 'acme-3.pdf')
  )
  // The file is there with that name already
  assert.equal(
    await free({ filePath: path.join(invoices, 'acme.pdf') }),
    path.join(invoices, 'acme.pdf')
  )

  const a = path.join(root, 'a')
  assert.equal(
    findCommonFolder({
      folderB: path.join(a, 'd'),
      folderA: path.join(a, 'b', 'c')
    }),
    a
  )
  assert.equal(findCommonFolder({ folderA: a, folderB: path.join(a, 'b') }), a)
  assert.equal(
    findCommonFolder({ folderA: path.join(a, '..x'), folderB: a }),
    a
  )
})

test('folders left empty are removed, the folder given stays', async t => {
  const root = await tempFolder({ t, name: 'empty' })
  const folder = (...names) => path.join(root, ...names)
  await fs.mkdir(folder('a', 'b'), { recursive: true })
  await fs.writeFile(folder('a', 'b', '.DS_Store'), '')
  await fs.mkdir(folder('c'))
  await fs.writeFile(folder('c', 'kept.txt'), 'kept')

  await removeEmptyFolders({
    sources: [
      { root, directory: folder('a', 'b') },
      { root, directory: folder('c') },
      { root, directory: root },
      { root, directory: folder('gone') }
    ]
  })
  assert.equal(await exists(folder('a')), false)
  assert.equal(await exists(folder('c', 'kept.txt')), true)
  assert.equal(await exists(root), true)

  // A folder that can't be removed is said and left
  await fs.mkdir(folder('locked', 'empty'), { recursive: true })
  await fs.chmod(folder('locked'), 0o555)
  const lines = []
  const log = console.log
  console.log = line => lines.push(line)
  try {
    await removeEmptyFolders({
      sources: [{ root, directory: folder('locked', 'empty') }]
    })
  } finally {
    console.log = log
    await fs.chmod(folder('locked'), 0o755)
  }
  assert.match(
    lines[0],
    /Could not remove the empty folder .*empty: EACCES|EPERM/
  )
  assert.equal(await exists(folder('locked', 'empty')), true)
})

test('a file renamed and moved later gets one row in the log', async t => {
  const folder = await tempFolder({ t, name: 'compact' })
  const log = createRenameLog({ folder })
  await log.add({ oldPath: '/files/a.txt', newPath: '/files/acme.txt' })
  await log.add({ oldPath: '/files/b.txt', newPath: '/files/beach.txt' })
  await log.add({
    oldPath: '/files/acme.txt',
    newPath: '/files/Invoices/acme.txt'
  })
  await log.compact()

  const rows = await readLog({ logPath: log.getPath() })
  assert.deepEqual(
    rows.map(({ oldPath, newPath }) => [oldPath, newPath]),
    [
      ['/files/a.txt', '/files/Invoices/acme.txt'],
      ['/files/b.txt', '/files/beach.txt']
    ]
  )
})

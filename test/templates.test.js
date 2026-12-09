// The patterns have a dollar sign in front of a field, like ${amount}
/* eslint-disable no-template-curly-in-string */
const path = require('path')
const moment = require('moment')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')

const parseDate = require('../src/naming/parse-date')
const joinParts = require('../src/naming/join-parts')
const buildName = require('../src/naming/build-name')
const parseFields = require('../src/naming/parse-fields')
const generatePrompt = require('../src/naming/generate-prompt')
const { readTemplate } = require('../src/naming/template-name')
const { runCli, makeTempFolder } = require('./helpers/run-cli')
const { parseAmount, readCurrency } = require('../src/naming/parse-amount')
const { exportSettings, importSettings } = require('../src/cli/settings-file')
const {
  templateVersion,
  migrateSettings
} = require('../src/naming/migrate-templates')

const readDay = ({ value }) =>
  parseDate({ value })?.format('YYYY-MM-DD') ?? null

test('parseDate reads the dates small models write', () => {
  const cases = [
    ['2025-12-26', '2025-12-26'],
    ['2025-12-26T00:00:00Z', '2025-12-26'],
    ['12/26/2025', '2025-12-26'],
    ['26/12/2025', '2025-12-26'],
    ['05.03.2025', '2025-03-05'],
    ['12/26/25', '2025-12-26'],
    ['2025/03/05', '2025-03-05'],
    ['2025.3.5', '2025-03-05'],
    ['20251226', '2025-12-26'],
    ['Friday, December 26th, 2025', '2025-12-26'],
    ['Dec. 26, 2025', '2025-12-26'],
    ['05 Mar 2025', '2025-03-05'],
    ['2025-12', '2025-12-01'],
    ['18.58', null],
    ['INV-2041', null],
    ['13/13/2025', null],
    ['1250', null],
    ['', null],
    [null, null]
  ]
  for (const [value, expected] of cases) {
    assert.equal(readDay({ value }), expected, String(value))
  }
  assert.equal(readDay({ value: new Date(2025, 11, 26) }), '2025-12-26')
  assert.equal(readDay({ value: moment('2025-12-26') }), '2025-12-26')
})

test('parseAmount takes the number and the currency apart', () => {
  const cases = [
    ['18.58 USD', '18.58', 'USD'],
    ['$18.58', '18.58', 'USD'],
    ['$1,250.00', '1250.00', 'USD'],
    ['1.250,00 €', '1250.00', 'EUR'],
    ["1'250.00 CHF", '1250.00', 'CHF'],
    ['1 250,00 EUR', '1250.00', 'EUR'],
    ['CA$ 12.5', '12.50', 'CAD'],
    [18.5, '18.50', null],
    ['1,250', '1250', null],
    ['18.58 (2 items)', '18.58', null],
    ['-$18.58', '-18.58', 'USD'],
    ['20 euros', '20', 'EUR'],
    ['18.58 all in', '18.58', null],
    ['007', '7', null],
    ['free', null, null],
    ['', null, null]
  ]
  for (const [value, amount, currency] of cases) {
    assert.deepEqual(parseAmount({ value }), { amount, currency }, value)
  }

  assert.equal(readCurrency({ anyCase: true, text: 'usd' }), 'USD')
  assert.equal(readCurrency({ anyCase: true, text: 'US Dollar' }), 'USD')
  assert.equal(readCurrency({ text: '£' }), 'GBP')
  assert.equal(readCurrency({ text: undefined }), null)
})

test('joinParts keeps brackets and signs with their field', () => {
  const pattern = '{date} - ${amount} ({original})'
  const join = ({ parts }) => joinParts({ parts, pattern })
  assert.equal(join({ parts: ['251226', '18.58', 'a'] }), '251226 - $18.58 (a)')
  assert.equal(join({ parts: ['251226', '', 'a'] }), '251226 (a)')
  assert.equal(join({ parts: ['251226', '18.58', ''] }), '251226 - $18.58')
  assert.equal(join({ parts: ['', '$18.58', ''] }), '$18.58')
  // A bracket in the value still gets its own
  assert.equal(join({ parts: ['', '', '(copy) a'] }), '((copy) a)')
  assert.equal(joinParts({ pattern: '{off}%', parts: ['15%'] }), '15%')
  assert.equal(joinParts({ pattern: 'plain', parts: [] }), 'plain')
})

test('buildName makes the name the template asks for', async () => {
  const original = 'Maintenance - Jon Gove - Ewing - Materials'
  const build = ({
    values,
    pattern,
    fields = [],
    maxChars = 255,
    caseStyle = 'noCase',
    dateFormat = 'YYMMDD'
  }) =>
    buildName({
      maxChars,
      caseStyle,
      values: { original, ...values },
      template: { fields, pattern, dateFormat }
    })
  const receipt = '{date} - {company} - ${amount} ({original})'
  const goal = `251226 - Ewing - $18.58 (${original})`
  const ai = { date: '2025-12-26', company: 'Ewing', amount: '18.58 USD' }

  assert.equal(await build({ pattern: receipt, values: ai }), goal)
  // The original name is never cut, the company keeps its first word
  assert.equal(
    await build({ maxChars: 25, pattern: receipt, values: ai }),
    goal
  )
  assert.equal(
    await build({
      values: ai,
      pattern: '{date} - {Company} - ${Amount} ({Original})'
    }),
    goal
  )
  assert.equal(
    await build({
      pattern: receipt,
      values: { date: '12/26/2025', company: 'Ewing', amount: '$18.58' }
    }),
    goal
  )
  assert.equal(
    await build({ values: ai, pattern: receipt, caseStyle: 'kebabCase' }),
    `251226 - ewing - $18.58 (${original})`
  )
  // A custom field keeps its decimals, a custom date gets the date format
  assert.equal(
    await build({
      caseStyle: 'capitalCase',
      pattern: '{due} ${total}',
      values: { due: '2025-12-26', total: '$18.58' }
    }),
    '251226 $18.58'
  )

  // The currency field, a sign or a code the app does not know
  const money = '{amount} {currency}'
  assert.equal(
    await build({ pattern: money, values: { amount: '18.58', currency: '$' } }),
    '18.58 USD'
  )
  assert.equal(
    await build({ pattern: money, values: { amount: '99', currency: 'kr' } }),
    '99 kr'
  )

  // Custom fields with digits are never cut, the title is
  assert.equal(
    await build({
      maxChars: 12,
      caseStyle: 'kebabCase',
      pattern: '{policy}_{title}',
      values: { policy: 'POL 123456', title: 'car insurance renewal' }
    }),
    'pol-123456_car'
  )

  // Without any field the original name is used
  assert.equal(
    await build({ pattern: '{title} (scan)', values: { title: null } }),
    original
  )
})

test('parseFields reads messy answers of small models', () => {
  const keys = ['date', 'company', 'amount']
  const read = ({ content }) => parseFields({ keys, content })
  const ewing = { date: '2025-12-26', company: 'Ewing', amount: '$18.58' }

  assert.deepEqual(
    read({
      content:
        '```json\n{"date": "2025-12-26", "company": "Ewing", "amount": "$18.58",}\n```'
    }),
    ewing
  )
  assert.deepEqual(
    read({
      content: "{'date': '2025-12-26', 'company': 'Ewing', 'amount': '$18.58'}"
    }),
    ewing
  )
  assert.deepEqual(
    read({
      content:
        '{"fields": {"Date": "2025-12-26", "Company": "Ewing", "Amount": {"value": 18.58, "currency": "USD"}}}'
    }),
    { date: '2025-12-26', company: 'Ewing', amount: '18.58 USD' }
  )
  assert.deepEqual(
    read({
      content:
        'Here you go:\n- **Date:** 12/26/2025\n- **Company:** Ewing\n- **Amount:** $18.58'
    }),
    { date: '12/26/2025', company: 'Ewing', amount: '$18.58' }
  )
  assert.deepEqual(
    read({
      content:
        '{"date": "...", "company": "Company: Ewing", "amount": "Not specified"}'
    }),
    { date: null, company: 'Ewing', amount: null }
  )
  assert.deepEqual(
    read({ content: '{"date": true, "company": ["Ewing", "Sons"], "x": 1}' }),
    { date: null, company: 'Ewing, Sons', amount: null }
  )
  assert.deepEqual(
    parseFields({
      keys: ['invoice-total'],
      content: '{"invoice_total": "18.58"}'
    }),
    { 'invoice-total': '18.58' }
  )
})

test('readTemplate reads keys without case and spots date formats', () => {
  const { fields } = readTemplate({ value: '{Date} - {Company}' })
  assert.deepEqual(
    fields.map(field => field.key),
    ['date', 'company']
  )
  assert.match(
    readTemplate({ value: '{YYMMDD} - {company}' }).error,
    /\{YYMMDD\} is a date format, not a field. Use \{date\} with --date-format YYMMDD/
  )
  assert.match(
    readTemplate({ value: '{DD.MM.YYYY}_{title}' }).error,
    /--date-format DD\.MM\.YYYY/
  )
})

test('the prompt of a template ends with the answer format', () => {
  const prompt = generatePrompt({
    maxChars: 60,
    source: 'content',
    language: 'English',
    caseStyle: 'noCase',
    filePath: '/files/a.txt',
    fields: [{ key: 'date', description: 'the date' }]
  })
  assert.match(prompt, /Respond with the JSON object only: \{"date":"..."\}$/)
})

test('templates of an older version get {currency}', () => {
  const old = {
    template: '{date} - ${amount} ({original})',
    templates: {
      bad: 'nope',
      receipts: { pattern: '{date}_{company}_{amount}' },
      invoices: { pattern: '{date}-{amount}-{currency}' }
    }
  }
  assert.deepEqual(migrateSettings({ settings: old }), {
    templateVersion,
    template: '{date} - ${amount} {currency} ({original})',
    templates: {
      bad: 'nope',
      invoices: { pattern: '{date}-{amount}-{currency}' },
      receipts: { pattern: '{date}_{company}_{amount}_{currency}' }
    }
  })

  const upToDate = { templateVersion, template: '{amount}' }
  assert.equal(migrateSettings({ settings: upToDate }), upToDate)
  assert.equal(migrateSettings({ settings: null }), null)
  assert.deepEqual(migrateSettings({ settings: { template: 'receipts' } }), {
    templateVersion,
    template: 'receipts'
  })
})

test('saved and imported templates of an older version are updated', async t => {
  const home = await makeTempFolder({ name: 'migrate' })
  t.after(() => fs.rm(home, { recursive: true, force: true }))
  const configFile = path.join(home, '.ai-renamer', 'config.json')
  await fs.mkdir(path.dirname(configFile))
  await fs.writeFile(
    configFile,
    JSON.stringify({
      template: 'receipts',
      templates: { receipts: { pattern: '{date}_{company}_{amount}' } }
    })
  )

  const list = await runCli({ home, args: ['--templates'] })
  assert.equal(list.code, 0, list.output)
  assert.match(
    list.output,
    /receipts\s+\{date\}_\{company\}_\{amount\}_\{currency\}/
  )
  const config = JSON.parse(await fs.readFile(configFile, 'utf8'))
  assert.equal(config.templateVersion, templateVersion)
  assert.equal(
    config.templates.receipts.pattern,
    '{date}_{company}_{amount}_{currency}'
  )

  // An exported file says its templates are up to date, an old one is not
  const exported = path.join(home, 'new.json')
  await exportSettings({
    filePath: exported,
    config: { templates: { a: { pattern: '{amount}' } } }
  })
  const fresh = await importSettings({ config: {}, filePath: exported })
  assert.equal(fresh.config.templates.a.pattern, '{amount}')

  const oldFile = path.join(home, 'old.json')
  await fs.writeFile(
    oldFile,
    JSON.stringify({ settings: { templates: { a: { pattern: '{amount}' } } } })
  )
  const imported = await importSettings({ config: {}, filePath: oldFile })
  assert.equal(imported.config.templates.a.pattern, '{amount} {currency}')
})

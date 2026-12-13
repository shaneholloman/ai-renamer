const os = require('os')
const path = require('path')
const fs = require('fs').promises

const {
  templateVersion,
  migrateSettings
} = require('../naming/migrate-templates')

const configFolder = path.join(os.homedir(), '.ai-renamer')
const configPath = path.join(configFolder, 'config.json')
// Before 2.0 the settings were saved here, as defaultProvider and so on
const oldConfigPath = path.join(os.homedir(), 'ai-renamer.json')

// The settings saved for the next runs and the type of each value. The
// model, API key and base URL are saved for each provider in providers,
// and the templates by their name in templates
const settingTypes = {
  case: 'string',
  chars: 'number',
  frames: 'number',
  source: 'string',
  language: 'string',
  template: 'string',
  thinking: 'boolean',
  subfolders: 'string',
  dateFormat: 'string',
  customPrompt: 'string',
  transcribeKey: 'string',
  transcribeUrl: 'string',
  transcribeModel: 'string',
  includeSubdirectories: 'boolean'
}
const providerKeys = ['model', 'apiKey', 'baseURL']

const readJsonFile = async ({ filePath }) => {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'))
  } catch {
    return null
  }
}

// Leaves out the keys without a value
const compact = ({ object }) =>
  Object.fromEntries(
    Object.entries(object).filter(
      ([, value]) => value !== undefined && value !== ''
    )
  )

/*
  The old settings in the new shape. The model, API key and base URL
  belonged to the provider saved with them, now each provider keeps its own
*/
const migrateConfig = ({ old }) => {
  const provider = old.defaultProvider || 'ollama'
  const subfolders = old.defaultIncludeSubdirectories

  return compact({
    object: {
      case: old.defaultCase,
      chars: old.defaultChars,
      frames: old.defaultFrames,
      language: old.defaultLanguage,
      provider: old.defaultProvider,
      customPrompt: old.defaultCustomPrompt,
      includeSubdirectories:
        subfolders === undefined ? undefined : String(subfolders) === 'true',
      providers: {
        [provider]: compact({
          object: {
            model: old.defaultModel,
            apiKey: old.defaultApiKey,
            baseURL: old.defaultBaseURL
          }
        })
      }
    }
  })
}

// Only the user can read it, it can hold API keys. templateVersion says
// the templates in it are up to date
const saveConfig = async ({ config }) => {
  await fs.mkdir(configFolder, { recursive: true })
  await fs.writeFile(
    configPath,
    JSON.stringify({ ...config, templateVersion }, null, 2),
    { mode: 0o600 }
  )
}

// The saved settings. The old ~/ai-renamer.json is moved over once, and the
// templates of an older version are brought up to date once
const loadConfig = async () => {
  const config = await readJsonFile({ filePath: configPath })
  if (config) {
    const upToDate = migrateSettings({ settings: config })
    if (upToDate !== config) await saveConfig({ config: upToDate })
    return upToDate
  }

  const old = await readJsonFile({ filePath: oldConfigPath })
  if (!old) return {}

  const migrated = migrateConfig({ old })
  await saveConfig({ config: migrated })
  await fs.rm(oldConfigPath, { force: true })
  console.log(
    `⚪ Moved your saved settings from ${oldConfigPath} to ${configPath}`
  )
  return migrated
}

module.exports = {
  configPath,
  loadConfig,
  saveConfig,
  providerKeys,
  settingTypes,
  configFolder
}

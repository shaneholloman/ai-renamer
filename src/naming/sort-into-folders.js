/*
  Sorts renamed files into folders the AI suggests, with all their new names
  as context, so the folders fit the whole list. A long list goes in chunks:
  the folders are planned from a sample of the names first, then each chunk
  is sorted into them. ask makes one call to the model and gives the folder
  list of a plan or the folder of each file
*/
const { formatFolder } = require('./folder-name')

// How many names go in one call. Local models often have a small context,
// cloud models take more
const sizes = {
  local: { chunk: 80, sample: 120 },
  cloud: { chunk: 200, sample: 400 }
}

// "Vacation Photos" and "vacation-photos" are the same folder
const folderKey = ({ name }) =>
  String(name)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

// Names from across the whole list, not only its start
const pickSample = ({ names, size }) => {
  if (names.length <= size) return names
  const step = names.length / size
  return Array.from(
    { length: size },
    (_, index) => names[Math.floor(index * step)]
  )
}

/*
  The folder of each name, in their order, '' for a file the AI left out.
  folders are the ones already there, a file the AI puts in one of them
  goes into it with its name as it is. processType is local or cloud
*/
const sortIntoFolders = async ({
  ask,
  names,
  caseStyle,
  processType,
  folders = [],
  onProgress = () => {}
}) => {
  const { chunk, sample } = sizes[processType] || sizes.cloud
  const known = new Map(folders.map(name => [folderKey({ name }), name]))
  const knownNames = () => [...new Set(known.values())]

  const toFolder = async ({ name }) => {
    const key = name ? folderKey({ name }) : ''
    if (!key) return ''
    if (!known.has(key)) known.set(key, await formatFolder({ name, caseStyle }))
    return known.get(key)
  }

  const chunks = Math.ceil(names.length / chunk)
  const total = chunks > 1 ? chunks + 1 : chunks
  let done = 0
  const step = () => onProgress({ total, done: ++done })

  if (chunks > 1) {
    const planned = await ask({
      mode: 'plan',
      folders: knownNames(),
      names: pickSample({ names, size: sample })
    })
    for (const name of planned) await toFolder({ name })
    step()
  }

  const result = []
  for (let start = 0; start < names.length; start += chunk) {
    const part = names.slice(start, start + chunk)
    const answers = await ask({
      names: part,
      mode: 'assign',
      folders: knownNames()
    })

    // Small models skip some files, they are asked about once more
    const missing = part.flatMap((_, index) => (answers[index] ? [] : [index]))
    if (missing.length) {
      const retried = await ask({
        mode: 'assign',
        folders: knownNames(),
        names: missing.map(index => part[index])
      })
      missing.forEach((index, order) => {
        answers[index] = retried[order]
      })
    }

    for (const name of part.map((_, index) => answers[index])) {
      result.push(await toFolder({ name }))
    }
    step()
  }
  return result
}

module.exports = sortIntoFolders

// Chess as an app in an Atomic drive. A game is a row of the app's table.
import css from '../src/app.css'
import { start } from '../src/ui.js'

const core = 'https://atomicdata.dev/properties/'
const NAME = core + 'name'
const DESCRIPTION = core + 'description'
const PREFIX = 'chess-game/v1:'
/** Where the opponent opens a link. They need no Atomic for it. */
const WEB_APP = 'https://chess.pondersource.com/'

/** The published property of each column, and what it holds of a game (see game.js). */
const TERMS = 'https://atomicdata.dev/chess/v1/property/'
const COLUMNS = Object.entries({
  'game-white': 'white',
  'game-black': 'black',
  'game-moves': 'moves',
  'game-result': 'result',
  'game-start': 'start',
  'game-side': 'me',
  'game-id': 'id',
  'game-started-at': 'createdAt',
  'game-changed-at': 'updatedAt'
}).map(([name, key]) => [TERMS + name, key])

async function gamesTable(store) {
  const { table, rowClass } = await store.getData()
  if (!table || !rowClass || !store.getRows || !store.getColumns) throw new Error('Chess needs a newer version of Atomic.')
  const columns = new Set(Object.values(await store.getColumns(rowClass)))
  // Without columns, on an Atomic that does not read app.json, a game is JSON
  // in the description of its row.
  const typed = COLUMNS.every(([property]) => columns.has(property))

  function read(row) {
    const empty = { id: row.subject, name: '', white: '', black: '', moves: '', result: '*', start: '', me: null, createdAt: 0, updatedAt: 0 }
    let saved = {}
    const text = row.get(DESCRIPTION)
    if (typeof text === 'string' && text.startsWith(PREFIX)) {
      try {
        saved = JSON.parse(text.slice(PREFIX.length))
      } catch {
        return // Someone edited the text. Leave the row alone.
      }
    } else if (!typed) return
    if (typed) {
      for (const [property, key] of COLUMNS) {
        const value = row.get(property)
        if (value !== undefined) saved[key] = value
      }
    }
    return { ...empty, ...saved, name: row.get(NAME) === fallbackName(saved) ? '' : row.get(NAME) ?? '' }
  }

  // Every row needs a name, also when the person gave the game none.
  const fallbackName = ({ white, black }) => `${white || 'White'} – ${black || 'Black'}`

  function values(game) {
    const { name, ...rest } = game
    if (!typed) return { [NAME]: name || fallbackName(game), [DESCRIPTION]: PREFIX + JSON.stringify(rest) }
    const cells = COLUMNS.map(([property, key]) => [property, rest[key] || undefined])
    return { [NAME]: name || fallbackName(game), ...Object.fromEntries(cells) }
  }

  async function rowOf(id) {
    const rows = await store.getRows({ table, rowClass })
    return rows.find(row => read(row)?.id === id)
  }

  return {
    async list() {
      return (await store.getRows({ table, rowClass })).map(read).filter(Boolean)
    },
    async get(id) {
      const row = await rowOf(id)
      return row && read(row)
    },
    async save(game) {
      const next = values(game)
      const row = await rowOf(game.id)
      if (!row) {
        const propVals = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined))
        await store.newResource({ parent: table, isA: [rowClass], propVals })
        return
      }
      for (const [property, value] of Object.entries(next)) {
        if (value === row.get(property)) continue
        if (value !== undefined) row.set(property, value)
        else if (row.get(property) !== undefined) row.remove(property)
      }
      if (typed && row.get(DESCRIPTION)?.startsWith(PREFIX)) row.remove(DESCRIPTION)
      await row.save()
    },
    async remove(id) {
      await (await rowOf(id))?.destroy()
    },
    onChange: handler => store.subscribe(table, handler)
  }
}

export async function view({ root, store }) {
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  await start({
    root,
    games: await gamesTable(store),
    linkBase: WEB_APP,
    sharedHint: 'Everyone who can edit this drive can move, for both sides.'
  })
}

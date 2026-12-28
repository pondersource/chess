// The Atomic version in a stand-in for the frame that Atomic gives an app.
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const source = readFileSync(`atomic/chess-${version}.js`, 'utf8')
const core = 'https://atomicdata.dev/properties/'
const terms = 'https://atomicdata.dev/chess/v1/property/'
const properties = ['white', 'black', 'moves', 'result', 'start', 'side', 'id', 'started-at', 'changed-at'].map(name => terms + 'game-' + name)

/** Runs in the frame. The rows are kept there; `rows` puts them on the window. */
function host({ source, properties, core }) {
  const table = 'https://example.test/games'
  const rowClass = table + '/game'
  const rows = new Map()
  const handlers = []
  window.rows = rows
  window.changed = () => handlers.forEach(handler => handler())
  const row = subject => {
    const values = { ...rows.get(subject) }
    return {
      subject,
      get: property => values[property],
      set: (property, value) => { values[property] = value },
      remove: property => { delete values[property] },
      save: async () => { rows.set(subject, values) },
      destroy: async () => { rows.delete(subject) }
    }
  }
  const store = {
    getData: async () => ({ table, rowClass }),
    getColumns: async () => Object.fromEntries(properties.map(property => [property.split('/').pop(), property])),
    getRows: async () => [...rows.keys()].map(row),
    newResource: async ({ propVals }) => { rows.set(table + '/' + (rows.size + 1), { ...propVals }) },
    subscribe: (_, handler) => { handlers.push(handler); return () => {} }
  }
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  return import(url).then(({ view }) => view({ root: document.getElementById('root'), store }))
}

async function open(page, columns) {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  const payload = JSON.stringify({ source, core, properties: columns }).replace(/</g, '\\u003c')
  const document = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-demo' blob:; style-src 'unsafe-inline'; img-src data:; connect-src 'none'">
<div id="root"></div><script type="module" nonce="demo">(${host})(${payload})</script>`
  await page.setContent('<iframe id="app" width="1000" height="900" sandbox="allow-scripts allow-modals"></iframe>')
  await page.locator('#app').evaluate((frame, html) => { frame.srcdoc = html }, document)
  const app = page.frameLocator('#app')
  await expect(app.locator('#games')).toHaveText('No games yet.')
  const frame = page.frames().at(-1)
  return { app, errors, frame, rows: () => frame.evaluate(() => [...window.rows.values()]) }
}

const button = (app, name) => app.getByRole('button', { name, exact: true })

async function play(app, move) {
  await app.getByLabel('Type a move').fill(move)
  await button(app, 'Play').click()
  await expect(app.locator('#moves')).toContainText(move)
}

test('a game is saved in the columns of its table', async ({ page }) => {
  const { app, errors, rows } = await open(page, properties)
  await app.getByLabel('Your name').fill('Ann')
  await button(app, 'Start').click()
  await play(app, 'e4')
  const [row] = await rows()
  expect(row).toMatchObject({
    [core + 'name']: 'Ann – Black',
    [terms + 'game-white']: 'Ann',
    [terms + 'game-moves']: 'e4',
    [terms + 'game-result']: '*',
    [terms + 'game-side']: 'white',
    [terms + 'game-changed-at']: expect.any(Number)
  })
  expect(row).not.toHaveProperty(core + 'description')
  await expect(app.getByLabel('Send this link to your opponent')).toHaveValue(/^https:\/\/chess\.pondersource\.com\/#game=/)
  expect(errors).toEqual([])
})

test('without columns a game is text in the description, and moves to columns later', async ({ page }) => {
  const { app, rows } = await open(page, [])
  await app.getByLabel('You play').selectOption({ label: 'Both sides, on this board' })
  await button(app, 'Start').click()
  await play(app, 'e4')
  const [row] = await rows()
  expect(row[core + 'description']).toMatch(/^chess-game\/v1:.*"moves":"e4"/)

  const later = await open(page, properties)
  await later.frame.evaluate(row => { window.rows.set('https://example.test/games/1', row); window.changed() }, row)
  await later.app.locator('#games button').click()
  await play(later.app, 'e5')
  const [moved] = await later.rows()
  expect(moved[terms + 'game-moves']).toBe('e4 e5')
  expect(moved).not.toHaveProperty(core + 'description')
})

test('a move that someone else makes in the drive appears', async ({ page }) => {
  const { app, frame } = await open(page, properties)
  await app.getByLabel('You play').selectOption({ label: 'Both sides, on this board' })
  await button(app, 'Start').click()
  await play(app, 'e4')
  await frame.evaluate(property => {
    for (const [subject, row] of window.rows) window.rows.set(subject, { ...row, [property]: 'e4 c5' })
    window.changed()
  }, terms + 'game-moves')
  await expect(app.locator('#moves')).toContainText('c5')
})

test('rows that are not a game are left alone', async ({ page }) => {
  const { app, errors, frame } = await open(page, properties)
  await frame.evaluate(([name, moves]) => {
    window.rows.set('a', { [name]: 'Typed in the table' })
    window.rows.set('b', { [name]: 'Wrong', [moves]: 'e4 e4' })
    window.changed()
  }, [core + 'name', terms + 'game-moves'])
  await expect(app.locator('#games')).toContainText('Typed in the table')
  await expect(app.locator('#games')).toContainText('This game cannot be read.')
  expect(errors).toEqual([])
})

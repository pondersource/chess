// The app with a stand-in for rs.js, so without a storage server. The stand-in
// cannot share documents, which the page asks about in a game against someone
// else. So these games have one player, and web.spec.js has the other ones.
import { expect, test as base } from '@playwright/test'
import kit from './rs-stub/playwright.cjs'

const test = base.extend(kit.fixtures)
test.use({
  baseURL: 'http://127.0.0.1:8310',
  serviceWorkers: 'block',
  // No request can leave this computer.
  launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] }
})

const button = (page, name) => page.getByRole('button', { name, exact: true })
const statusOf = page => page.getByRole('status')
const gamesOf = page => page.locator('#games').getByRole('button')
const saved = storage => storage.paths('/chess/').map(path => storage.json(path))

async function newGame(page, name) {
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('You play').selectOption({ label: 'Both sides, on this board' })
  await button(page, 'Start').click()
  await expect(statusOf(page)).toHaveText('White to move')
}

async function typeMove(page, move) {
  await page.getByLabel('Type a move').fill(move)
  await button(page, 'Play').click()
  await expect(page.locator('#moves')).toContainText(move)
}

/** A game as this app saves it, for a test that starts with one in the storage. */
const storedGame = values => ({
  id: 'a1b2c3d4e5f6', me: null, name: '', white: 'Ann', black: 'Bob', start: '', moves: 'e4',
  result: '*', createdAt: 1000, updatedAt: 1000, ...values
})
const path = '/chess/games/a1b2c3d4e5f6'

test('a game is saved after every change, until it is deleted', async ({ page, storage }) => {
  await page.goto('/')
  await newGame(page, 'Ann')
  await typeMove(page, 'e4')
  await typeMove(page, 'e5')
  await expect.poll(() => saved(storage)).toEqual([expect.objectContaining({ me: null, white: 'Ann', moves: 'e4 e5', result: '*' })])
  const [{ id }] = saved(storage)
  expect(storage.paths()).toEqual(['/chess/games/' + id])

  await button(page, 'Undo').click()
  await expect.poll(() => saved(storage).map(game => game.moves)).toEqual(['e4'])
  await button(page, 'Resign').click()
  await expect(statusOf(page)).toHaveText('Black resigned, White wins')
  await expect.poll(() => saved(storage).map(game => game.result)).toEqual(['1-0'])

  await button(page, 'Delete game').click()
  await button(page, 'Really delete?').click()
  await expect(page.getByText('No games yet.')).toBeVisible()
  await expect.poll(() => storage.paths()).toEqual([])
})

test('a game continues on another device, and moves there come back', async ({ page, newDevice }) => {
  await page.goto('/')
  await newGame(page, 'Ann')
  await typeMove(page, 'd4')

  const other = await newDevice()
  await other.goto('/')
  await gamesOf(other).click()
  await expect(statusOf(other)).toHaveText('Black to move')
  await typeMove(other, 'd5')
  await expect(page.locator('#moves')).toContainText('d5')
  await expect(statusOf(page)).toHaveText('White to move')

  await button(page, 'Delete game').click()
  await button(page, 'Really delete?').click()
  await expect(gamesOf(other)).toHaveCount(0)
  await expect(statusOf(other)).toHaveText('Start a game, or open a link you got')
})

test('changes by another app appear, also when a game cannot be read', async ({ page, storage }) => {
  await storage.write(path, storedGame())
  await page.goto('/')
  await gamesOf(page).filter({ hasText: 'Ann – Bob' }).click()
  await expect(statusOf(page)).toHaveText('Black to move')

  await storage.write(path, storedGame({ moves: 'f3 e5 g4 Qh4#', result: '0-1', updatedAt: 2000 }))
  await expect(statusOf(page)).toHaveText('Checkmate, Black wins')
  await expect(page.getByLabel('Type a move')).toBeHidden()

  await storage.write(path, storedGame({ moves: 'e4 e4', updatedAt: 3000 }))
  await expect(gamesOf(page)).toContainText('This game cannot be read.')
  await expect(gamesOf(page)).toBeDisabled()
  await newGame(page, 'Cas')
  await expect(gamesOf(page)).toHaveCount(2)
})

test('moves made offline are saved when the connection is back', async ({ page, storage }) => {
  await page.goto('/')
  await newGame(page, 'Ann')
  await expect.poll(() => saved(storage)).toHaveLength(1)
  storage.offline = true
  await typeMove(page, 'Nf3')
  await page.reload()
  await gamesOf(page).click()
  await expect(page.locator('#moves')).toContainText('Nf3')
  expect(saved(storage).map(game => game.moves)).toEqual([''])

  storage.offline = false
  await storage.notify()
  await expect.poll(() => saved(storage).map(game => game.moves)).toEqual(['Nf3'])
})

test.describe('without a connection', () => {
  test.use({ connected: false })

  test('a game started before connecting moves to the storage', async ({ page, storage }) => {
    await storage.write(path, storedGame())
    await page.goto('/')
    await newGame(page, 'Cas')
    await typeMove(page, 'c4')
    await page.reload()
    await expect(gamesOf(page)).toHaveCount(1)
    expect(storage.paths()).toEqual([path])

    await page.locator('.rs-box-initial').click()
    await page.locator('button.rs-choose-rs').click()
    await page.locator('input[name="rs-user-address"]').fill(storage.userAddress)
    await page.locator('button.rs-connect').click()
    await expect(page.locator('.rs-widget')).toHaveClass(/rs-state-connected/)
    await expect(gamesOf(page)).toHaveCount(2)
    await expect.poll(() => saved(storage).map(game => game.moves).sort()).toEqual(['c4', 'e4'])
  })
})

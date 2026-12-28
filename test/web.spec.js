import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

const storage = 'http://127.0.0.1:8112'
const password = 'disposable-test-password'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const statusOf = page => page.locator('#status')

async function newGame(page, side, name = '') {
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('You play').selectOption({ label: side })
  await button(page, 'Start').click()
}

async function typeMove(page, move) {
  await page.getByLabel('Type a move').fill(move)
  await button(page, 'Play').click()
}

/** Drags a piece, as chessground listens to the mouse and not to clicks. */
async function drag(page, from, to, bottom = 'white') {
  const box = await page.locator('cg-board').boundingBox()
  const middle = square => {
    let x = square.charCodeAt(0) - 97
    let y = 8 - Number(square[1])
    if (bottom === 'black') [x, y] = [7 - x, 7 - y]
    return [box.x + (x + 0.5) * box.width / 8, box.y + (y + 0.5) * box.height / 8]
  }
  await page.mouse.move(...middle(from))
  await page.mouse.down()
  await page.mouse.move(...middle(to), { steps: 5 })
  await page.mouse.up()
}

const shareLink = page => page.getByLabel('Send this link to your opponent').inputValue()

test('two people play with links, each in their own browser', async ({ browser }) => {
  const [white, black] = await Promise.all([0, 1].map(async () => (await browser.newContext()).newPage()))
  await white.goto('/')
  await newGame(white, 'White, against someone else', 'Ann')
  await drag(white, 'e2', 'e4')
  await expect(statusOf(white)).toHaveText('Black to move (your opponent)')

  await black.goto(await shareLink(white))
  await expect(statusOf(black)).toHaveText('Black to move (you)')
  expect(new URL(black.url()).hash).toBe('')
  await expect(black.locator('#share-card')).toBeHidden()
  await drag(black, 'e7', 'e5', 'black')
  await expect(black.locator('#moves')).toContainText('e5')

  await white.getByLabel('Open a link you got').fill(await shareLink(black))
  await button(white, 'Open').click()
  await expect(statusOf(white)).toHaveText('White to move (you)')
  await expect(white.locator('#moves')).toContainText('e5')

  // Their own link does nothing, and the games are still there after a reload.
  await typeMove(white, 'Nf3')
  await expect(statusOf(white)).toHaveText('Black to move (your opponent)')
  await white.getByLabel('Open a link you got').fill(await shareLink(white))
  await button(white, 'Open').click()
  await expect(white.getByRole('alert')).toHaveText('This is your own link. Send it to your opponent.')
  await white.reload()
  await white.locator('#games button').click()
  await expect(white.locator('#moves')).toContainText('Nf3')
})

test('one person plays both sides, takes a move back and deletes the game', async ({ page }) => {
  await page.goto('/')
  await newGame(page, 'Both sides, on this board')
  await typeMove(page, 'e4')
  await expect(statusOf(page)).toHaveText('Black to move')
  await typeMove(page, 'e4')
  await expect(page.getByRole('alert')).toHaveText('That move is not possible.')
  await button(page, 'Undo').click()
  await expect(statusOf(page)).toHaveText('White to move')
  await button(page, 'Delete game').click()
  await button(page, 'Really delete?').click()
  await expect(page.locator('#games')).toHaveText('No games yet.')
})

async function connect(page, username) {
  await page.locator('.rs-box-initial').click()
  await page.locator('button.rs-choose-rs').click()
  await page.locator('input[name="rs-user-address"]').fill(username + '@localhost:8112')
  await page.locator('button.rs-connect').click()
  await page.getByLabel(`Enter the ${username} account's password`).fill(password)
  await page.getByRole('button', { name: 'Allow', exact: true }).click()
  await expect(page.locator('.rs-widget')).toHaveClass(/rs-state-connected/)
}

test('a game in connected storage opens on another device', async ({ browser, request }) => {
  const username = 'chess' + randomUUID().replaceAll('-', '')
  const signup = await request.post(storage + '/signup', { form: { username, password, email: 'chess@example.invalid' } })
  expect(signup.ok()).toBeTruthy()

  const [first, second] = await Promise.all([0, 1].map(async () => (await browser.newContext()).newPage()))
  await first.goto('/')
  await newGame(first, 'White, against someone else', 'Ann')
  await typeMove(first, 'd4')
  await connect(first, username)
  await expect(first.locator('#games button')).toHaveCount(1)

  await second.goto('/')
  await connect(second, username)
  await second.locator('#games button').click({ timeout: 30_000 })
  await expect(second.locator('#moves')).toContainText('d4')
  await expect(statusOf(second)).toHaveText('Black to move (your opponent)')
})

// The page: a board, the list of games and the links between players.
// `games` is where they are kept: list(), get(id), save(game), remove(id) and
// onChange(handler). The web app and the Atomic app each pass their own. The web
// app's also has `live`, for moves that arrive by themselves (live.js).
import { Chessground } from 'chessground'
import {
  canMove, connect, gameLink, newGame, play, position, readLink, receive, resign, status, title, turn, undo
} from './game.js'

const page = `
  <main>
    <section class="board-wrap"><div class="board" id="board"></div></section>
    <aside class="panel">
      <p class="message" id="message" role="alert" hidden></p>
      <div class="status-card">
        <div class="status-label" id="title"></div>
        <div class="status" id="status" role="status"></div>
        <div class="hint" id="hint"></div>
      </div>
      <div class="share-card" id="share-card" hidden>
        <label class="status-label" id="share-label" for="share-url">Send this link to your opponent</label>
        <div class="share-row">
          <input id="share-url" type="text" readonly>
          <button id="btn-copy" type="button" class="btn-primary">Copy</button>
        </div>
        <div class="share-hint" id="share-hint">By mail, chat or any other way. You get a link back with their move.</div>
      </div>
      <div class="share-card" id="live-card" hidden>
        <div class="status-label">Moves that arrive by themselves</div>
        <div class="hint" id="live-text"></div>
        <button id="btn-live" type="button" class="btn-ghost"></button>
      </div>
      <div class="moves-card" id="moves-card">
        <div class="status-label">Moves</div>
        <ol class="moves" id="moves"></ol>
        <div class="share-row" id="move-row">
          <input id="move" type="text" placeholder="Type a move, such as Nf3" aria-label="Type a move" autocomplete="off">
          <button id="btn-move" type="button" class="btn-ghost">Play</button>
        </div>
      </div>
      <div class="actions">
        <button id="btn-flip" type="button" class="btn-ghost">Flip board</button>
        <button id="btn-undo" type="button" class="btn-ghost">Undo</button>
        <button id="btn-resign" type="button" class="btn-ghost">Resign</button>
        <button id="btn-remove" type="button" class="btn-ghost">Delete game</button>
      </div>
      <div class="share-card">
        <label class="status-label" for="link">Open a link you got</label>
        <div class="share-row">
          <input id="link" type="text" placeholder="Paste the link here" autocomplete="off">
          <button id="btn-open" type="button" class="btn-ghost">Open</button>
        </div>
      </div>
      <div class="status-card new-game">
        <div class="status-label">New game</div>
        <label>Your name <input id="name" type="text" maxlength="100" autocomplete="name"></label>
        <label>You play
          <select id="side">
            <option value="white">White, against someone else</option>
            <option value="black">Black, against someone else</option>
            <option value="">Both sides, on this board</option>
          </select>
        </label>
        <button id="btn-new" type="button" class="btn-primary">Start</button>
      </div>
      <div class="moves-card">
        <div class="status-label">Your games</div>
        <ul class="games" id="games"></ul>
      </div>
    </aside>
  </main>`

export async function start({ root, games, linkBase, sharedHint = '' }) {
  root.innerHTML = page
  const $ = id => root.querySelector('#' + id)
  let all = []
  let game
  let orientation = 'white'
  let busy = false
  let removing = false

  const board = Chessground($('board'), {
    coordinates: true,
    animation: { enabled: true, duration: 180 },
    draggable: { showGhost: true },
    movable: { free: false, events: { after: (from, to) => act(() => move({ from, to, promotion: 'q' })) } }
  })

  function say(message = '') {
    $('message').textContent = message
    $('message').hidden = !message
  }

  function showGame() {
    const chess = game ? position(game) : undefined
    const mine = Boolean(game) && !busy && canMove(game, chess)
    const history = chess?.history({ verbose: true }) ?? []
    const last = history.at(-1)
    const dests = new Map()
    if (mine) {
      for (const { from, to } of chess.moves({ verbose: true })) dests.set(from, [...(dests.get(from) ?? []), to])
    }
    board.set({
      fen: chess?.fen() ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR',
      orientation,
      turnColor: chess ? turn(chess) : 'white',
      check: chess?.inCheck() ?? false,
      lastMove: last ? [last.from, last.to] : undefined,
      movable: { color: mine ? turn(chess) : undefined, dests }
    })

    $('title').textContent = game ? title(game) : 'Chess'
    $('status').textContent = game ? status(game) : 'Start a game, or open a link you got'
    $('status').classList.toggle('over', Boolean(game) && game.result !== '*')
    $('hint').textContent = !game ? '' : game.me ? `You play ${game.me}.` : sharedHint
    const news = Boolean(game?.me) && hasNews(game, chess)
    $('share-card').hidden = !news
    $('share-url').value = news ? gameLink(game, linkBase, games.live?.addressOf(game)) : ''
    const reaches = news && Boolean(games.live?.reaches(game))
    $('share-label').textContent = reaches ? 'Your opponent gets this by itself' : 'Send this link to your opponent'
    $('share-hint').textContent = reaches
      ? 'Send this link only if it does not arrive.'
      : 'By mail, chat or any other way. You get a link back with their move.'
    showLive()
    $('btn-copy').textContent = 'Copy'

    $('moves-card').hidden = !game
    $('moves').replaceChildren()
    // A start position can have Black to move first.
    const cells = history.map(({ san }) => san)
    if (history[0]?.color === 'b') cells.unshift('…')
    for (let ply = 0; ply < cells.length; ply += 2) {
      const item = document.createElement('li')
      for (const [offset, value] of [ply / 2 + 1 + '.', cells[ply], cells[ply + 1] ?? ''].entries()) {
        const cell = document.createElement('span')
        cell.className = offset ? 'san' : 'ply-num'
        cell.classList.toggle('last', offset > 0 && ply + offset === cells.length)
        cell.textContent = value
        item.append(cell)
      }
      $('moves').append(item)
    }
    $('moves').scrollTop = $('moves').scrollHeight
    $('move-row').hidden = !mine
    $('btn-undo').hidden = !game || Boolean(game.me) || !history.length
    $('btn-resign').hidden = !game || game.result !== '*'
    $('btn-remove').hidden = !game
    $('btn-remove').textContent = removing ? 'Really delete?' : 'Delete game'
  }

  function showLive() {
    const shown = Boolean(games.live && game?.me) && (game.live || game.result === '*')
    $('live-card').hidden = !shown
    if (!shown) return
    const { text, turnsOn } = games.live.describe(game)
    $('live-text').textContent = text
    $('btn-live').hidden = turnsOn === undefined
    $('btn-live').textContent = turnsOn ? 'Turn on' : 'Turn off'
  }

  /** Whether the last thing that happened was ours, so the opponent needs a link. */
  function hasNews({ me, result }, chess) {
    if (result !== '*' && !chess.isGameOver()) return result === (me === 'white' ? '0-1' : '1-0')
    return turn(chess) !== me
  }

  function showList() {
    $('games').replaceChildren()
    for (const entry of all) {
      const item = document.createElement('li')
      const open = document.createElement('button')
      open.type = 'button'
      open.className = 'btn-ghost'
      open.setAttribute('aria-current', String(entry.id === game?.id))
      const state = document.createElement('small')
      open.append(title(entry), state)
      try {
        state.textContent = status(entry)
        open.addEventListener('click', () => { say(); show(entry) })
      } catch {
        state.textContent = 'This game cannot be read.'
        open.disabled = true
      }
      item.append(open)
      $('games').append(item)
    }
    if (!all.length) $('games').append(Object.assign(document.createElement('li'), { className: 'hint', textContent: 'No games yet.' }))
  }

  function show(next) {
    if (next?.id !== game?.id) {
      orientation = next?.me ?? 'white'
      removing = false
      $('move').value = ''
    }
    game = next
    showGame()
    showList()
    watch()
  }

  async function load() {
    all = (await games.list()).sort((a, b) => b.updatedAt - a.updatedAt)
    const current = all.find(entry => entry.id === game?.id)
    show(current && isReadable(current) ? current : undefined)
  }

  function watch() {
    games.live?.watch(all.filter(isReadable), game?.id)
  }

  function isReadable(entry) {
    try {
      return Boolean(position(entry))
    } catch {
      return false
    }
  }

  async function act(action) {
    if (busy) return
    busy = true
    say()
    try {
      await (games.live ? games.live.exclusive(action) : action())
    } catch (error) {
      say(error.message)
    } finally {
      busy = false
      await load().catch(error => { say(error.message); showGame() })
    }
  }

  /** Changes the game as it is now in the storage, not as it was drawn. */
  async function change(operation) {
    const stored = await games.get(game.id)
    if (!stored) throw new Error('This game was deleted.')
    if (stored.moves !== game.moves || stored.result !== game.result) throw new Error('This game changed meanwhile. Look at the board again.')
    const next = operation(stored)
    await games.save(next)
    game = next
  }

  async function move(value) {
    await change(stored => play(stored, value))
    $('move').value = ''
  }

  async function open(link) {
    const message = readLink(link)
    if (!message) throw new Error('This is not a link to a game.')
    const stored = await games.get(message.id)
    let next = receive(stored, message)
    if (games.live) next = connect(next, message)
    if (!stored) next[next.me] = $('name').value.trim() || next[next.me]
    if (next !== stored) await games.save(next)
    say(next.moves === stored?.moves && next.result === stored.result ? 'You already have this move.' : '')
    show(next)
    $('link').value = ''
  }

  $('btn-new').addEventListener('click', () => act(async () => {
    const me = $('side').value || null
    const name = $('name').value
    const next = newGame({ me, white: me === 'black' ? '' : name, black: me === 'black' ? name : '' })
    await games.save(next)
    show(next)
  }))
  $('btn-open').addEventListener('click', () => act(() => open($('link').value)))
  $('btn-move').addEventListener('click', () => act(() => move($('move').value.trim())))
  for (const [field, button] of [['link', 'btn-open'], ['move', 'btn-move'], ['name', 'btn-new']]) {
    $(field).addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) $(button).click()
    })
  }
  $('btn-undo').addEventListener('click', () => act(() => change(undo)))
  $('btn-resign').addEventListener('click', () => act(() => change(resign)))
  $('btn-live').addEventListener('click', () => act(() => games.live.turn(!game.live, game.id)))
  $('btn-flip').addEventListener('click', () => {
    orientation = orientation === 'white' ? 'black' : 'white'
    showGame()
  })
  $('btn-remove').addEventListener('click', () => {
    if (!removing) {
      removing = true
      showGame()
      return
    }
    act(async () => {
      await games.remove(game.id)
      show()
    })
  })
  $('btn-copy').addEventListener('click', async () => {
    $('share-url').select()
    // A sandboxed frame has no navigator.clipboard, but can copy a selection.
    const copied = document.execCommand('copy') ||
      await navigator.clipboard?.writeText($('share-url').value).then(() => true, () => false)
    $('btn-copy').textContent = copied ? 'Copied' : 'Press Ctrl+C'
  })

  games.onChange(() => { if (!busy) load().catch(error => say(error.message)) })
  await act(async () => {})
  return { open: link => act(() => open(link)) }
}

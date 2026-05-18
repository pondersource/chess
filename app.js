// chess — solid-apps/chess
//
// v1: local play only. Drag both colours yourself. Federation comes in v2:
//   game state at <host-pod>/public/chess/games/<id>/game.jsonld
//   moves at    <host-pod>/public/chess/games/<id>/moves/<id>.jsonld
//   live updates via WebSocket notifications (/.notifications)

import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.1.0/dist/chessground.min.js'
import { Chess }       from 'https://cdn.jsdelivr.net/npm/chess.js@1.0.0/dist/esm/chess.js'

const game = new Chess()
let board
let lastMoveSquares = []

// --- chess.js → chessground glue ---

function legalMoveMap() {
  const dests = new Map()
  for (const m of game.moves({ verbose: true })) {
    if (!dests.has(m.from)) dests.set(m.from, [])
    dests.get(m.from).push(m.to)
  }
  return dests
}

function turnColor() {
  return game.turn() === 'w' ? 'white' : 'black'
}

// --- rendering ---

function refreshBoard() {
  board.set({
    fen: game.fen(),
    turnColor: turnColor(),
    check: game.inCheck(),
    lastMove: lastMoveSquares,
    movable: {
      color: turnColor(),
      dests: legalMoveMap()
    }
  })
}

function renderStatus() {
  const el = document.getElementById('status')
  el.classList.remove('check', 'over')
  if (game.isCheckmate()) {
    el.textContent = `Checkmate — ${turnColor() === 'white' ? 'black' : 'white'} wins`
    el.classList.add('over')
  } else if (game.isStalemate()) {
    el.textContent = 'Stalemate — draw'
    el.classList.add('over')
  } else if (game.isInsufficientMaterial()) {
    el.textContent = 'Draw — insufficient material'
    el.classList.add('over')
  } else if (game.isThreefoldRepetition()) {
    el.textContent = 'Draw — repetition'
    el.classList.add('over')
  } else if (game.isDraw()) {
    el.textContent = 'Draw'
    el.classList.add('over')
  } else if (game.inCheck()) {
    el.textContent = `Check — ${turnColor()} to move`
    el.classList.add('check')
  } else {
    el.textContent = `${turnColor() === 'white' ? 'White' : 'Black'} to move`
  }
}

function renderMoves() {
  const list = document.getElementById('moves')
  list.innerHTML = ''
  const hist = game.history()
  const totalPlies = hist.length
  let ply = 0
  while (ply < totalPlies) {
    const moveNum = Math.floor(ply / 2) + 1
    const whiteSan = hist[ply]
    const blackSan = hist[ply + 1] || ''
    const isLastWhite = ply === totalPlies - 1
    const isLastBlack = ply + 1 === totalPlies - 1
    const li = document.createElement('li')
    li.innerHTML = `
      <span class="ply-num">${moveNum}.</span>
      <span class="san ${isLastWhite ? 'last' : ''}">${whiteSan}</span>
      <span class="san ${isLastBlack ? 'last' : ''}">${blackSan}</span>
    `
    list.appendChild(li)
    ply += 2
  }
  list.scrollTop = list.scrollHeight
}

// --- move handling ---

function attemptMove(orig, dest) {
  // chess.js takes a from/to/promotion object
  const move = game.move({ from: orig, to: dest, promotion: 'q' })
  if (!move) {
    // illegal — chessground will revert via the refreshBoard below
    refreshBoard()
    return
  }
  lastMoveSquares = [orig, dest]
  refreshBoard()
  renderStatus()
  renderMoves()
}

// --- xlogin identity pill ---

function renderIdentity() {
  const pill = document.getElementById('topbar-id')
  if (window.xlogin && window.xlogin.id) {
    const id = window.xlogin.id
    let label
    if (id.startsWith('http')) {
      try { label = new URL(id).host } catch { label = id }
    } else if (id.length > 16) {
      label = id.slice(0, 8) + '…' + id.slice(-4)
    } else label = id
    pill.textContent = label
    pill.hidden = false
  } else {
    pill.hidden = true
  }
}

function watchLogin() {
  let last = window.xlogin?.id
  setInterval(() => {
    const now = window.xlogin?.id
    if (now !== last) { last = now; renderIdentity() }
  }, 500)
}

// --- buttons ---

function bindButtons() {
  document.getElementById('btn-new').addEventListener('click', () => {
    game.reset()
    lastMoveSquares = []
    refreshBoard()
    renderStatus()
    renderMoves()
  })
  document.getElementById('btn-flip').addEventListener('click', () => {
    const cur = board.state.orientation
    board.set({ orientation: cur === 'white' ? 'black' : 'white' })
  })
  document.getElementById('btn-undo').addEventListener('click', () => {
    if (game.history().length === 0) return
    game.undo()
    const hist = game.history({ verbose: true })
    const last = hist[hist.length - 1]
    lastMoveSquares = last ? [last.from, last.to] : []
    refreshBoard()
    renderStatus()
    renderMoves()
  })
}

// --- init ---

function init() {
  board = Chessground(document.getElementById('board'), {
    fen: game.fen(),
    turnColor: 'white',
    orientation: 'white',
    coordinates: true,
    movable: {
      free: false,
      color: 'white',
      dests: legalMoveMap(),
      events: {
        after: (orig, dest) => attemptMove(orig, dest)
      }
    },
    animation: { enabled: true, duration: 180 },
    draggable: { showGhost: true },
    highlight: { lastMove: true, check: true },
    drawable: { enabled: true, visible: true }
  })
  renderStatus()
  renderMoves()
  renderIdentity()
  bindButtons()
  watchLogin()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init)
} else {
  init()
}

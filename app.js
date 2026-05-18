// chess — solid-apps/chess
//
// MVP federation:
//   /public/chess/games/<id>/game.jsonld     game metadata (created by host)
//   /public/chess/games/<id>/moves/           LDP container, AuthenticatedAgent Append
//   /public/chess/games/<id>/moves/<NNN-c>.jsonld   one resource per move
//
// Players' clients poll /moves/ every 2s for opponent's moves. WebSocket
// subscribe via /.notifications is a follow-up.
//
// Game URL is passed as ?game=<encoded-container-url>. New games on click.

import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.1.0/dist/chessground.min.js'
import { Chess }       from 'https://cdn.jsdelivr.net/npm/chess.js@1.0.0/dist/esm/chess.js'

const game = new Chess()
let board
let lastMoveSquares = []

// Federation state
let mode = 'local'         // 'local' | 'hosting' | 'playing' | 'spectating'
let gameUrl = null          // base container URL: <pod>/public/chess/games/<id>/
let gameDoc = null          // game.jsonld content
let myColor = null          // 'white' | 'black' | null
let pollTimer = null
let appliedPlies = 0        // how many moves we've applied to local chess.js
let ws = null               // WebSocket to /.notifications
let wsRetryMs = 1000        // backoff for reconnect
let wsClosed = false        // explicit-close flag (don't reconnect after stop)

// --- solid HTTP helpers ---

function authFetch(url, opts) {
  if (window.xlogin && window.xlogin.id && window.xlogin.authFetch) {
    return window.xlogin.authFetch(url, opts)
  }
  return fetch(url, opts)
}

function meWebId() {
  return window.xlogin?.id || null
}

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

function canIMove() {
  if (mode === 'local') return true
  if (mode === 'spectating') return false
  return myColor === turnColor()
}

// --- rendering ---

function refreshBoard() {
  board.set({
    fen: game.fen(),
    turnColor: turnColor(),
    check: game.inCheck(),
    lastMove: lastMoveSquares,
    movable: {
      color: canIMove() ? turnColor() : undefined,
      dests: canIMove() ? legalMoveMap() : new Map()
    }
  })
}

function renderStatus() {
  const el = document.getElementById('status')
  el.classList.remove('check', 'over')
  if (game.isCheckmate()) {
    const winner = turnColor() === 'white' ? 'black' : 'white'
    el.textContent = `Checkmate — ${winner} wins`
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
    let label = `${turnColor() === 'white' ? 'White' : 'Black'} to move`
    if (mode !== 'local' && myColor) {
      label += canIMove() ? ' (your turn)' : ' (opponent)'
    }
    el.textContent = label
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

function renderHint() {
  const el = document.getElementById('hint')
  if (mode === 'local') {
    el.textContent = 'Local mode — drag to play both sides.'
  } else if (mode === 'hosting' || mode === 'playing') {
    el.textContent = `You are ${myColor}.`
  } else if (mode === 'spectating') {
    el.textContent = 'Spectating.'
  }
}

function renderShareLink() {
  const card = document.getElementById('share-card')
  if (!card) return
  if (!gameUrl) { card.hidden = true; return }
  card.hidden = false
  const shareUrl = `${location.origin}${location.pathname}?game=${encodeURIComponent(gameUrl)}`
  document.getElementById('share-url').value = shareUrl
}

function setMode(newMode) {
  mode = newMode
  refreshBoard()
  renderStatus()
  renderHint()
  renderShareLink()
}

// --- federation: HTTP ---

const NS = {
  chess: 'urn:chess:',
  schema: 'https://schema.org/',
  acl: 'http://www.w3.org/ns/auth/acl#',
  foaf: 'http://xmlns.com/foaf/0.1/'
}

function gameJsonUrl()  { return gameUrl + 'game.jsonld' }
function movesUrl()     { return gameUrl + 'moves/' }
function moveResUrl(n)  { return movesUrl() + n }

async function loadGameDoc() {
  const r = await fetch(gameJsonUrl(), { headers: { Accept: 'application/ld+json' }})
  if (!r.ok) throw new Error(`Couldn't load game.jsonld: ${r.status}`)
  return r.json()
}

async function listMoveNames() {
  const r = await fetch(movesUrl(), { headers: { Accept: 'application/ld+json' }})
  if (!r.ok) return []
  const doc = await r.json()
  // JSS containers serialise as `"contains": [...]` (shorthand via @context).
  // Older clients use `ldp:contains`. Check all three forms.
  const contains = doc['ldp:contains'] || doc['http://www.w3.org/ns/ldp#contains'] || doc['contains'] || []
  const arr = Array.isArray(contains) ? contains : [contains]
  return arr
    .map(x => typeof x === 'string' ? x : x['@id'])
    .filter(Boolean)
    .map(u => u.split('/').pop())
    .filter(n => n.endsWith('.jsonld'))
    .sort()
}

async function readMove(name) {
  const r = await fetch(moveResUrl(name), { headers: { Accept: 'application/ld+json' }})
  if (!r.ok) return null
  return r.json()
}

async function postMove(san) {
  if (!meWebId()) throw new Error('login required to post moves')
  const ply = game.history().length // after applying
  const isWhite = ply % 2 === 1
  const filename = `${String(ply).padStart(3, '0')}-${isWhite ? 'w' : 'b'}.jsonld`
  const doc = {
    '@context': { chess: NS.chess, schema: NS.schema },
    '@type': 'chess:Move',
    'chess:ply': ply,
    'chess:san': san,
    'chess:fenAfter': game.fen(),
    'schema:author': meWebId(),
    'schema:datePublished': new Date().toISOString()
  }
  // Use PUT with deterministic filename so duplicates from retries don't accumulate
  const res = await authFetch(moveResUrl(filename), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/ld+json' },
    body: JSON.stringify(doc)
  })
  if (!res.ok) throw new Error(`PUT move → ${res.status}`)
}

// --- federation: sync ---

async function syncMoves() {
  if (!gameUrl) return
  let names
  try {
    names = await listMoveNames()
  } catch { return }
  if (names.length <= appliedPlies) return
  // Apply any new moves in order
  for (let i = appliedPlies; i < names.length; i++) {
    const move = await readMove(names[i])
    if (!move) continue
    const san = move['chess:san']
    if (!san) continue
    // If our local chess.js already has this ply (we just posted it), skip
    if (game.history().length > i) continue
    try {
      const applied = game.move(san)
      if (applied) {
        lastMoveSquares = [applied.from, applied.to]
        appliedPlies = i + 1
      }
    } catch { /* malformed move; skip */ }
  }
  refreshBoard()
  renderStatus()
  renderMoves()
}

function startPolling(intervalMs = 2000) {
  stopPolling()
  pollTimer = setInterval(syncMoves, intervalMs)
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
}

// --- WebSocket subscribe ---
//
// JSS exposes solid-0.1 notifications at <pod>/.notifications. Connect,
// `sub <resource-url>`, receive `pub <resource-url>` text frames on
// changes. We subscribe to the moves container and re-sync on each pub.
// Reconnect with exponential backoff on close. Polling stays on at a
// slow rate as a safety net for missed events.

function connectWebSocket() {
  if (!gameUrl || wsClosed) return
  try {
    const pod = new URL(gameUrl).origin
    const wsBase = pod.replace(/^http/, 'ws')
    ws = new WebSocket(`${wsBase}/.notifications`)
  } catch (e) {
    // bad URL — fall back to polling only
    return
  }
  ws.addEventListener('open', () => {
    wsRetryMs = 1000
    try { ws.send(`sub ${movesUrl()}`) } catch { /* ignore */ }
  })
  ws.addEventListener('message', (e) => {
    if (typeof e.data !== 'string') return
    if (e.data.startsWith('pub ')) {
      // Resource changed — re-sync. The container changed event tells us
      // SOMETHING happened; syncMoves will figure out what.
      syncMoves()
    }
  })
  ws.addEventListener('close', () => {
    ws = null
    if (wsClosed) return
    setTimeout(connectWebSocket, wsRetryMs)
    wsRetryMs = Math.min(wsRetryMs * 2, 30000)
  })
  ws.addEventListener('error', () => {
    // close fires after error — handle reconnect there
  })
}

function disconnectWebSocket() {
  wsClosed = true
  if (ws) {
    try { ws.close() } catch { /* ignore */ }
    ws = null
  }
}

// --- federation: create/join ---

function deriveColor() {
  const me = meWebId()
  if (!me) return null
  if (gameDoc && gameDoc['chess:white'] === me) return 'white'
  return 'black'
}

async function openGameFromUrl(url) {
  gameUrl = url.endsWith('/') ? url : url + '/'
  try {
    gameDoc = await loadGameDoc()
  } catch (e) {
    alert(`Can't open this game: ${e.message}`)
    return
  }
  // Replay all moves to reach current position
  game.reset()
  appliedPlies = 0
  lastMoveSquares = []
  await syncMoves()
  myColor = deriveColor()
  const newMode = !meWebId() ? 'spectating' : (myColor === 'white' ? 'hosting' : 'playing')
  setMode(newMode)
  if (board.state.orientation !== myColor && myColor) {
    board.set({ orientation: myColor })
  }
  wsClosed = false
  connectWebSocket()
  // Polling at a slow rate as a safety net for missed WebSocket events
  // (and so spectators still update if the WS handshake fails for any reason).
  startPolling(10_000)
}

async function createNewGame() {
  if (!meWebId()) {
    alert('Login (bottom-right) before starting an online game.')
    return
  }
  const defaultPod = guessPodFromWebId(meWebId())
  let podUrl = prompt('Your pod URL (e.g. https://you.example.com):', defaultPod || '')
  if (!podUrl) return
  podUrl = podUrl.trim().replace(/\/$/, '')
  const id = randomId()
  const base = `${podUrl}/public/chess/games/${id}/`
  const initialDoc = {
    '@context': { chess: NS.chess, schema: NS.schema },
    '@id': '#game',
    '@type': 'chess:Game',
    'chess:white': meWebId(),
    'chess:initialFen': new Chess().fen(),
    'schema:dateCreated': new Date().toISOString()
  }
  try {
    // PUT game.jsonld
    let r = await authFetch(base + 'game.jsonld', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/ld+json' },
      body: JSON.stringify(initialDoc)
    })
    if (!r.ok) throw new Error(`PUT game.jsonld → ${r.status}`)

    // PUT moves/.acl so the joiner can Append
    const aclDoc = buildMovesAcl(meWebId())
    r = await authFetch(base + 'moves/.acl', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/ld+json' },
      body: JSON.stringify(aclDoc)
    })
    if (!r.ok) throw new Error(`PUT moves/.acl → ${r.status}`)
  } catch (e) {
    alert(`Couldn't create game: ${e.message}`)
    return
  }
  // Update URL and open
  const shareUrl = `${location.origin}${location.pathname}?game=${encodeURIComponent(base)}`
  history.replaceState(null, '', shareUrl)
  await openGameFromUrl(base)
}

function buildMovesAcl(ownerWebId) {
  return {
    '@context': { acl: NS.acl, foaf: NS.foaf },
    '@graph': [
      {
        '@id': '#owner',
        '@type': 'acl:Authorization',
        'acl:agent': { '@id': ownerWebId },
        'acl:accessTo': { '@id': './' },
        'acl:default': { '@id': './' },
        'acl:mode': [
          { '@id': 'acl:Read' }, { '@id': 'acl:Write' }, { '@id': 'acl:Control' }
        ]
      },
      {
        '@id': '#authenticated',
        '@type': 'acl:Authorization',
        'acl:agentClass': { '@id': 'acl:AuthenticatedAgent' },
        'acl:accessTo': { '@id': './' },
        'acl:default': { '@id': './' },
        'acl:mode': [
          { '@id': 'acl:Read' }, { '@id': 'acl:Append' }
        ]
      },
      {
        '@id': '#public',
        '@type': 'acl:Authorization',
        'acl:agentClass': { '@id': 'foaf:Agent' },
        'acl:accessTo': { '@id': './' },
        'acl:default': { '@id': './' },
        'acl:mode': [{ '@id': 'acl:Read' }]
      }
    ]
  }
}

function guessPodFromWebId(webId) {
  if (!webId || !webId.startsWith('http')) return null
  try {
    const u = new URL(webId)
    return `${u.protocol}//${u.host}`
  } catch { return null }
}

function randomId() {
  return crypto.randomUUID().slice(0, 8)
}

// --- move handling ---

async function attemptMove(orig, dest) {
  const move = game.move({ from: orig, to: dest, promotion: 'q' })
  if (!move) {
    refreshBoard()
    return
  }
  lastMoveSquares = [orig, dest]
  refreshBoard()
  renderStatus()
  renderMoves()
  if (mode !== 'local') {
    try {
      await postMove(move.san)
      appliedPlies = game.history().length
    } catch (e) {
      alert(`Couldn't send move: ${e.message}`)
      // Revert local state
      game.undo()
      refreshBoard()
      renderStatus()
      renderMoves()
    }
  }
}

// --- xlogin identity pill ---

function renderIdentity() {
  const pill = document.getElementById('topbar-id')
  const id = meWebId()
  if (id) {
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
  let last = meWebId()
  setInterval(async () => {
    const now = meWebId()
    if (now !== last) {
      last = now
      renderIdentity()
      // If a game is open and we just logged in, re-derive color & mode
      if (gameUrl && gameDoc) {
        myColor = deriveColor()
        const newMode = !now ? 'spectating' : (myColor === 'white' ? 'hosting' : 'playing')
        setMode(newMode)
      }
    }
  }, 500)
}

// --- buttons ---

function bindButtons() {
  document.getElementById('btn-new').addEventListener('click', () => {
    // Federated new-game requires login. Without login, fall back to local reset.
    if (meWebId()) createNewGame()
    else {
      game.reset()
      lastMoveSquares = []
      gameUrl = null
      gameDoc = null
      myColor = null
      appliedPlies = 0
      stopPolling()
      disconnectWebSocket()
      // Strip ?game= from the URL
      history.replaceState(null, '', location.pathname)
      setMode('local')
      renderMoves()
    }
  })
  document.getElementById('btn-flip').addEventListener('click', () => {
    const cur = board.state.orientation
    board.set({ orientation: cur === 'white' ? 'black' : 'white' })
  })
  document.getElementById('btn-undo').addEventListener('click', () => {
    if (mode !== 'local') {
      alert('Undo is local-mode only for now.')
      return
    }
    if (game.history().length === 0) return
    game.undo()
    const hist = game.history({ verbose: true })
    const last = hist[hist.length - 1]
    lastMoveSquares = last ? [last.from, last.to] : []
    refreshBoard()
    renderStatus()
    renderMoves()
  })
  const copyBtn = document.getElementById('btn-copy')
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      const inp = document.getElementById('share-url')
      inp.select()
      document.execCommand('copy')
      copyBtn.textContent = 'Copied'
      setTimeout(() => copyBtn.textContent = 'Copy', 1500)
    })
  }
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

  // If URL has ?game=, try to open it
  const params = new URLSearchParams(location.search)
  const gp = params.get('game')
  if (gp) {
    openGameFromUrl(decodeURIComponent(gp))
  } else {
    setMode('local')
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init)
} else {
  init()
}

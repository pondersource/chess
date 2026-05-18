# chess

A Lichess-style chess board you can play on your own Solid pod. Login via [xlogin](https://npm.im/xlogin) — Solid OIDC or Nostr.

## Install

```bash
jss install chess
```

Open `http://<your-pod>/public/apps/chess/`.

## Status

MVP, in progress.

- [x] **v1 scaffold** — Lichess board (chessground + cburnett), local-only play, drag both sides
- [ ] **v2 federation** — New Game / Join Game persists state on the host's pod; moves write to `/public/chess/games/<id>/moves/`; opponent gets live updates via the Solid WebSocket notification protocol

## Data layout (planned)

```
<host-pod>/public/chess/games/<game-id>/game.jsonld     # players, FEN, status
<host-pod>/public/chess/games/<game-id>/moves/           # LDP container, one resource per move
<host-pod>/public/chess/games/<game-id>/moves/<id>.jsonld
```

## License

[AGPL-3.0-or-later](./LICENSE)

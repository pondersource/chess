# Chess

Chess against someone else, without an account at a chess site. You each keep
the game in your own storage, and send your moves to each other as links.

This is a [Ponder Source](https://github.com/pondersource) fork of
[solid-apps/chess](https://github.com/solid-apps/chess), a Lichess-style board
for Solid pods.

## Playing against someone else

1. Start a game, make a move, and send the link to your opponent in any way.
2. They open it, make their move, and send you a link back.

A link holds the whole game, in the part after the `#` that a browser does not
send to our server. The app checks every move in it, and only accepts one new
move, of your opponent. Whoever has a link can answer it, so send it to your
opponent only.

You can also play both sides on one board.

## Where your games are

In your browser, until you connect a storage: remoteStorage, Solid, Dropbox,
Google Drive, OneDrive, Linked Web Storage, NextGraph or Atomic. Then the games
are on your other devices as well. The app never reads or writes your
opponent's storage, so you can both use another kind.

| | On your own devices | Against someone else |
| --- | --- | --- |
| Any of the storages above | Syncs | With links |
| No storage connected | This browser only | With links |
| Atomic drive that you share on a server | Syncs | On one board: everyone who can edit the drive can move, for both sides. Or with links. |
| Atomic drive without a server | While they are open together | With links. One board should also work while you both have the drive open, but we have not tested that. |

Moves that arrive by themselves need a way to read each other's storage. That is
being designed for remoteStorage.js, not in this app.

## In Atomic

`atomic/` has the version that runs as an app in an
[Atomic](https://atomic.place) drive. Each game is a row in a table.

## Differences from upstream

- The original keeps a game on the pod of the player who starts it, where every
  logged-in Solid user may add moves. This fork does not do that, so it cannot
  open `?game=` links of the original.
- Logging in goes through remoteStorage.js instead of xlogin, so Nostr is gone.

## License

[AGPL-3.0-or-later](./LICENSE). See [REDISTRIBUTION.md](REDISTRIBUTION.md) for
the parts by others.

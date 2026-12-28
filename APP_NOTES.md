# Notes on Chess

What is specific to this app. The rules that all our forks share are in
[AGENTS.md](AGENTS.md).

- **Upstream:** [solid-apps/chess](https://github.com/solid-apps/chess)
- **Live site:** <https://chess.pondersource.com>, published on every push to
  `gh-pages`, the default branch (`.github/workflows/pages.yml`). The Pages
  source of the repository has to be "GitHub Actions".

## Code

| File | |
| --- | --- |
| `src/game.js` | The rules: moves, results, and what a link may change. No page or storage. |
| `src/storage.js` | The remoteStorage.js data module, `/chess/games/<id>`. |
| `src/live.js` | Moves that arrive by themselves, with a copy in `/public/chess/games/<id>`. Not in the Atomic version. |
| `src/ui.js` | The page, for both versions. |
| `app.js`, `index.html` | The web app. |
| `atomic/view.js` | The Atomic app: a game is a row of its table. |

`src/game.js`, `src/storage.js` and `src/live.js` are the same in
[pondersource/solid-chess](https://github.com/pondersource/solid-chess), so that
both apps open the same games and each other's links. Change both.

The vendored `remotestoragejs` is a build of
[pondersource/remotestorage.js#18](https://github.com/pondersource/remotestorage.js/pull/18)
(commit 33370fc, `npm run build:all`): our all-backends build plus reading each
other's shared documents. Replace it with a release once that is merged.

## Checks

Use Node.js 22 and `npm ci`.

- `npm test` for the rules
- `npx playwright install chromium`, then `npm run test:browser` for the web app
  with a local remoteStorage server, and the Atomic version in a stand-in for
  Atomic's app frame. `test/stub.spec.js` replaces rs.js with
  [test/rs-stub](test/rs-stub/README.md); `test/web.spec.js` uses the real one.
  `npx playwright test stub.spec` runs only the first
- `npm run build`

## The Atomic version

`npm run build:atomic` writes `atomic/chess-<version>.js`, with the version in
`package.json`. While a version is not published yet, `-- --force` overwrites
its file.

`atomic/app.json` declares the table, in the format proposed in
[ontola/atomic-server#3362](https://github.com/ontola/atomic-server/issues/3362).
Its types, `https://atomicdata.dev/chess/v1`, are not published yet. Without
their columns a game is JSON in the description of its row, and it moves to the
columns at the next change.

Links from the Atomic version open the web app, so the live site has to exist
before that version is of use against someone else.

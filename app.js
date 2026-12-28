// Chess as a web app. Games are in the storage the person connects, or in this
// browser as long as they connect none.
import RemoteStorage from 'remotestoragejs'
import Widget from 'remotestorage-widget'
import { liveGames } from './src/live.js'
import { chessModule } from './src/storage.js'
import { start } from './src/ui.js'

// The build of our Pages workflow has Atomic's SDK next to the app.
RemoteStorage.Atomic.loadSDK = () => import(new URL('atomic-sdk/index.mjs', document.baseURI).href)

const remoteStorage = new RemoteStorage({ modules: [chessModule] })
remoteStorage.access.claim('chess', 'rw')
remoteStorage.caching.enable('/chess/')
remoteStorage.caching.enable('/public/chess/')
// Public ids of the Ponder Source apps, no secrets. Each provider has to know
// the address of this app before its login works.
remoteStorage.setApiKeys({
  googledrive: '682507954614-erhifm4fj4dt7ft6duto0smcp54fmi6i.apps.googleusercontent.com',
  dropbox: 'gaezgoax9khjilj',
  onedrive: '580dcb92-f05e-4ec9-ac33-48f005b8bd01'
})

// Take a game out of the address before a login redirect copies the address.
const openedWith = location.hash.startsWith('#game=') ? location.hash : ''
if (openedWith) history.replaceState(null, '', location.pathname + location.search)

new Widget(remoteStorage, { solidProviders: { allowAnyProvider: true } }).attach('storage')

remoteStorage.on('ready', async () => {
  const app = await start({
    root: document.getElementById('root'),
    games: liveGames(remoteStorage, RemoteStorage.openShared),
    linkBase: location.origin + location.pathname,
    sharedHint: 'You play both sides.'
  })
  if (openedWith) await app.open(openedWith)
  window.addEventListener('hashchange', () => {
    if (!location.hash.startsWith('#game=')) return
    const link = location.hash
    history.replaceState(null, '', location.pathname + location.search)
    app.open(link)
  })
})

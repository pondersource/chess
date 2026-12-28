// node build.mjs          builds the web app into dist/
// node build.mjs atomic   builds atomic/chess-<version>.js for the Atomic catalog
import { build } from 'esbuild'
import { copyFileSync, existsSync, readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))

if (process.argv[2] === 'atomic') {
  const outfile = `atomic/chess-${version}.js`
  const { outputFiles: [{ text }] } = await build({
    entryPoints: ['atomic/view.js'],
    bundle: true, minify: true, format: 'esm', target: 'es2022', charset: 'utf8',
    legalComments: 'inline',
    plugins: [cssAsText()],
    banner: { js: `/* Chess ${version}, AGPL-3.0-or-later. Source and licenses: https://github.com/pondersource/chess/blob/gh-pages/REDISTRIBUTION.md */` },
    write: false, outfile
  })
  const { writeFileSync } = await import('node:fs')
  if (existsSync(outfile) && readFileSync(outfile, 'utf8') !== text) {
    console.warn(`${outfile} exists with other contents. If it was published, raise the version in package.json instead.`)
    if (!process.argv.includes('--force')) process.exit(1)
  }
  writeFileSync(outfile, text)
} else {
  await build({
    entryPoints: { app: 'app.js' }, outdir: 'dist',
    bundle: true, minify: true, format: 'iife', target: 'es2022', logLevel: 'info',
    // The all-backends build has Node's crypto as an optional fallback.
    external: ['crypto']
  })
  await build({ entryPoints: { app: 'src/app.css' }, outdir: 'dist', bundle: true, minify: true })
  copyFileSync('index.html', 'dist/index.html')
}

function cssAsText() {
  return {
    name: 'css-as-text',
    setup(api) {
      api.onLoad({ filter: /app\.css$/ }, async ({ path }) => {
        const result = await build({ entryPoints: [path], bundle: true, minify: true, write: false })
        return { contents: result.outputFiles[0].text, loader: 'text' }
      })
    }
  }
}

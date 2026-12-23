import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

const root = resolve('.')
const manifest = JSON.parse(readFileSync(resolve(root, 'docs/assets.json'), 'utf8'))
const assetNames = Object.keys(manifest.files).sort()
assert.equal(assetNames.length, 6, 'Expected 6 registered assets in docs/assets.json')

const encodedAssets = assetNames.map((name) => {
  const raw = readFileSync(resolve(root, 'public/assets', name))
  const digest = createHash('sha256').update(raw).digest('hex')
  assert.equal(digest, manifest.files[name], `Asset SHA-256 mismatch: ${name}`)
  return { name, base64: raw.toString('base64') }
})

const buildResult = await build({
  root,
  configFile: false,
  publicDir: false,
  base: './',
  logLevel: 'warn',
  build: {
    write: false,
    target: 'es2022',
    assetsInlineLimit: 100 * 1024,
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve(root, 'src/main.ts'),
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        name: 'BtwWalkthrough',
      },
    },
  },
})

const outputs = (Array.isArray(buildResult) ? buildResult : [buildResult]).flatMap(
  (bundle) => bundle.output,
)
const chunks = outputs.filter((item) => item.type === 'chunk')
const cssAssets = outputs.filter((item) => item.type === 'asset' && item.fileName.endsWith('.css'))
const otherAssets = outputs.filter(
  (item) => item.type === 'asset' && !item.fileName.endsWith('.css'),
)

assert.equal(chunks.length, 1, `Expected 1 JS chunk, got ${chunks.length}`)
assert.ok(chunks[0].isEntry, 'Expected single JS chunk to be an entry chunk')
assert.equal(cssAssets.length, 1, `Expected 1 CSS asset, got ${cssAssets.length}`)
assert.equal(
  otherAssets.length,
  0,
  `Unexpected external assets not inlined: ${otherAssets.map((a) => a.fileName).join(', ')}`,
)

const cssText =
  typeof cssAssets[0].source === 'string'
    ? cssAssets[0].source
    : Buffer.from(cssAssets[0].source).toString('utf8')
assert.doesNotMatch(cssText, /assets\//, 'Found un-inlined ./assets/ reference in CSS')

const safeCss = cssText.replace(/<\/style/gi, '<\\/style')
const safeJs = chunks[0].code.replace(/<\/script/gi, '<\\/script')

const fetchHook = `(() => {
  const baseFetch = window.fetch.bind(window);
  const decode = (b64) => {
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(b64);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };
  window.fetch = async function (input, init) {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input && typeof input.url === 'string'
            ? input.url
            : '';
    const match = rawUrl.match(/(?:^|\\/)assets\\/([a-z0-9-]+\\.(?:glb|bin))(?:[?#].*)?$/);
    if (!match) return baseFetch(input, init);
    const signal = init?.signal ?? (typeof Request !== 'undefined' && input instanceof Request ? input.signal : undefined);
    if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
    const name = match[1];
    const tag = document.querySelector('script[data-btw-asset="' + name + '"]');
    if (!tag) return baseFetch(input, init);
    const bytes = decode(tag.textContent.trim());
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': name.endsWith('.glb') ? 'model/gltf-binary' : 'application/octet-stream',
        'Content-Length': String(bytes.byteLength),
      },
    });
  };
})();`

const template = readFileSync(resolve(root, 'index.html'), 'utf8')
const headClose = '</head>'
const entryTag = '<script type="module" src="/src/main.ts"></script>'
assert.ok(template.includes(headClose), 'index.html missing </head>')
assert.ok(template.includes(entryTag), 'index.html missing entry <script type="module"> tag')

const dataTags = encodedAssets
  .map(
    ({ name, base64 }) =>
      `<script type="application/octet-stream" data-btw-asset="${name}">${base64}</script>`,
  )
  .join('\n    ')

const injectedScripts = [
  dataTags,
  `<script>${fetchHook}</script>`,
  `<script>${safeJs}</script>`,
].join('\n    ')

const html = template
  .replace(headClose, `  <style>${safeCss}</style>\n  ${headClose}`)
  .replace(entryTag, () => injectedScripts)

const outDir = resolve(root, 'artifacts/archive-bundle')
mkdirSync(outDir, { recursive: true })
const outFile = resolve(outDir, 'btw-offline.html')
writeFileSync(outFile, html, 'utf8')

const outputBytes = Buffer.byteLength(html, 'utf8')
const sha256 = createHash('sha256').update(html, 'utf8').digest('hex')
console.log(
  `btw-offline.html: ${outputBytes} bytes (${(outputBytes / 1048576).toFixed(2)} MiB), SHA256=${sha256}`,
)

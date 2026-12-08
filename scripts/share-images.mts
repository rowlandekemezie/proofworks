/**
 * Renders the images search engines and social networks ask for into packages/web/public/:
 * the 1200×630 share card, the Apple touch icon, the 192/512px manifest icons and a 48px PNG
 * served as /favicon.ico. Rasterized once and committed; rerun after changing the mark or copy.
 *
 *   node scripts/share-images.mts      (uses the Playwright that is installed globally)
 */
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")
const out = (f: string) => join(root, "packages/web/public", f)
/** The few Playwright calls used here; Playwright itself is not a dependency of the repo. */
interface Page {
  setViewportSize(size: { width: number; height: number }): Promise<void>
  setContent(html: string): Promise<void>
  screenshot(opts?: { omitBackground?: boolean }): Promise<Buffer>
}
const { chromium } = createRequire(import.meta.url)("playwright") as {
  chromium: { launch(): Promise<{ newPage(): Promise<Page>; close(): Promise<void> }> }
}

const inter = readFileSync(join(root, "node_modules/.pnpm/@fontsource-variable+inter@5.2.8/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")).toString("base64")
const mark = readFileSync(out("favicon.svg"), "utf8")

/** The mark on a dark tile, with room for platforms that crop icons to a circle. */
const tile = (size: number) =>
  `<div style="width:${size}px;height:${size}px;background:#08090a;display:grid;place-items:center">${mark.replace("<svg ", `<svg width="${Math.round(size * 0.78)}" height="${Math.round(size * 0.78)}" `)}</div>`

const card = `<!doctype html><style>
@font-face { font-family: Inter; src: url(data:font/woff2;base64,${inter}) format("woff2"); font-weight: 100 900; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; background: #08090a; color: #f7f8f8; font-family: Inter, sans-serif; padding: 84px 96px; position: relative; overflow: hidden; }
.grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(255,255,255,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.045) 1px, transparent 1px); background-size: 48px 48px; mask-image: radial-gradient(ellipse at 85% 30%, #000 10%, transparent 70%); }
.glow { position: absolute; right: -160px; top: -200px; width: 720px; height: 720px; background: radial-gradient(circle, rgba(94,106,210,.32), transparent 65%); }
.brand { display: flex; align-items: center; gap: 18px; font-size: 34px; font-weight: 650; letter-spacing: -.02em; position: relative; }
h1 { margin-top: 64px; font-size: 68px; line-height: 1.04; font-weight: 700; letter-spacing: -.035em; max-width: 900px; position: relative; }
h1 span { color: #8a93f5; }
.chips { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 44px; position: relative; }
.chips b { font-weight: 550; font-size: 22px; color: #c9ccd3; padding: 10px 18px; border-radius: 999px; background: rgba(255,255,255,.05); box-shadow: inset 0 0 0 1px rgba(255,255,255,.09); }
.foot { position: absolute; left: 96px; bottom: 64px; font-size: 22px; color: #8a8f98; }
</style><div class="grid"></div><div class="glow"></div>
<div class="brand">${mark.replace("<svg ", '<svg width="52" height="52" ')}Proofworks</div>
<h1>Ship features. Don't set production on fire. <span>Prove it.</span></h1>
<div class="chips"><b>Property tests</b><b>Model checking</b><b>TLA+</b><b>Lean 4 proofs</b><b>Little's law</b></div>
<div class="foot">A free browser game · play.swfactory.org</div>`

const browser = await chromium.launch()
const page = await browser.newPage()
await page.setViewportSize({ width: 1200, height: 630 })
await page.setContent(card)
writeFileSync(out("og.png"), await page.screenshot())

const icons: Array<[file: string, size: number]> = [
  ["favicon.ico", 48], // PNG bytes under the name browsers and crawlers ask for by default
  ["apple-touch-icon.png", 180],
  ["icon-192.png", 192],
  ["icon-512.png", 512],
]
for (const [file, size] of icons) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>*{margin:0}</style>${file === "favicon.ico" ? mark.replace("<svg ", `<svg width="${size}" height="${size}" `) : tile(size)}`)
  writeFileSync(out(file), await page.screenshot({ omitBackground: file === "favicon.ico" }))
}
await browser.close()
console.log(`og.png + ${icons.length} icons → packages/web/public/`)

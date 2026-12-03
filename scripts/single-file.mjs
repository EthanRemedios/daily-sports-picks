#!/usr/bin/env node
/**
 * node scripts/single-file.mjs [dist-folder] [output.html]
 *
 * Packs the built site into ONE self-contained HTML file, with every published
 * day embedded. Use it to show the game to someone without hosting it: email
 * the file, open it from disk, or drop it into a previewer.
 *
 * This is a demo copy, not the production build. It differs on purpose:
 *   - all published days and the arcade data travel inside the file (the real
 *     site downloads only the day or the mode being played)
 *   - the typefaces are embedded in the file, with Google Fonts as a second
 *     source for previewers that refuse embedded fonts
 *   - there is no content-security policy tag, because the scripts are inline
 *
 * The game code itself is byte-for-byte the code in dist/. Its requests for
 * `data/...` are answered from the embedded copies.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dist = resolve(process.argv[2] ?? 'dist');
const output = resolve(process.argv[3] ?? 'daily-sports-picks-preview.html');

if (!existsSync(join(dist, 'index.html'))) {
  console.error(`No build found in ${dist}. Run "npm run build" first.`);
  process.exit(1);
}

function mustMatch(text, pattern, what) {
  const match = pattern.exec(text);
  if (!match) throw new Error(`Could not find ${what} in dist/index.html. Did the build output change?`);
  return match;
}

/** Text that is safe to place inside a <script> or <style> element. */
function inlineSafe(text) {
  return text.replace(/<\/(script|style)/gi, '<\\/$1');
}

let html = readFileSync(join(dist, 'index.html'), 'utf8');

// 1. The stylesheet, with every font file embedded. Google Fonts stays as a second source for
//    previewers that refuse embedded fonts; a later @font-face wins when it loads.
const cssTag = mustMatch(html, /<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/, 'the stylesheet link');
let embeddedFonts = 0;
let css = readFileSync(join(dist, cssTag[1]), 'utf8').replace(/@font-face\s*\{[^}]*\}/g, (rule) => {
  const file = /url\(["']?\.?\/?([^)"']+\.woff2)["']?\)/.exec(rule)?.[1];
  if (!file) throw new Error(`Unexpected @font-face rule in the build: ${rule.slice(0, 80)}`);
  const name = file.split('/').pop();
  const data = readFileSync(join(dist, 'assets', name)).toString('base64');
  embeddedFonts += 1;
  return rule.replace(/url\([^)]+\)/, () => `url(data:font/woff2;base64,${data})`);
});
if (embeddedFonts === 0) throw new Error('No fonts were embedded. Did the build output change?');

// Digits are drawn by a digits-only face made from the embedded Jersey 10 file. If a previewer
// refuses embedded fonts, a digits-only copy of its sister face Jersey 15 from Google Fonts steps in,
// so the numbers stay unmistakable either way.
const TEXT_STACK = /(--font-text:\s*["']?DSP Digits["']?\s*,)/;
if (!TEXT_STACK.test(css)) throw new Error('Could not find the text font stack in the build. Did the styles change?');
css = css.replace(TEXT_STACK, (_, start) => `${start}"Jersey 15",`);
const fonts = [
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jersey+10&family=Pixelify+Sans:wght@400;600&display=swap" />',
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jersey+15&text=0123456789&display=swap" />',
].join('\n    ');
// (Function replacers throughout: the inlined text may contain "$", which a string replacement would interpret.)
html = html.replace(cssTag[0], () => `${fonts}\n    <style>${inlineSafe(css)}</style>`);

// 2. Every published day and every arcade data file, answered from memory instead of from the network.
const files = { 'data/index.json': JSON.parse(readFileSync(join(dist, 'data', 'index.json'), 'utf8')) };
for (const name of readdirSync(join(dist, 'data', 'days')).sort()) {
  files[`data/days/${name}`] = JSON.parse(readFileSync(join(dist, 'data', 'days', name), 'utf8'));
}
// The daily games' lists, one per game per pick.
const dailyDir = join(dist, 'data', 'daily');
let dailyFiles = 0;
function embedDaily(dir, prefix) {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) embedDaily(path, `${prefix}${name}/`);
    else if (name.endsWith('.json')) {
      files[`${prefix}${name}`] = JSON.parse(readFileSync(path, 'utf8'));
      dailyFiles += 1;
    }
  }
}
if (existsSync(dailyDir)) embedDaily(dailyDir, 'data/daily/');
const extrasDir = join(dist, 'data', 'extras');
let extrasFiles = 0;
if (existsSync(extrasDir)) {
  for (const version of readdirSync(extrasDir).sort()) {
    for (const name of readdirSync(join(extrasDir, version)).sort()) {
      files[`data/extras/${version}/${name}`] = JSON.parse(readFileSync(join(extrasDir, version, name), 'utf8'));
      extrasFiles += 1;
    }
  }
}
const embedded = JSON.stringify(files).replace(/</g, '\\u003c');
const shim = `<script>
      (() => {
        const files = ${embedded};
        const network = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
        window.fetch = (input, init) => {
          const address = String(typeof input === 'string' ? input : input.url).replace(/^\\.\\//, '');
          if (Object.prototype.hasOwnProperty.call(files, address)) {
            return Promise.resolve(new Response(JSON.stringify(files[address]), { status: 200, headers: { 'Content-Type': 'application/json' } }));
          }
          if (address.startsWith('data/')) return Promise.resolve(new Response('Not found', { status: 404 }));
          return network ? network(input, init) : Promise.reject(new TypeError('No network'));
        };
      })();
    </script>`;

// 3. The game script, inline.
const jsTag = mustMatch(html, /<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/, 'the script tag');
const js = readFileSync(join(dist, jsTag[1]), 'utf8');
html = html.replace(jsTag[0], () => '');
html = html.replace('</body>', () => `${shim}\n    <script type="module">${inlineSafe(js)}</script>\n  </body>`);

// 4. Things that only make sense on a real host.
html = html.replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
html = html.replace(/\s*<link rel="icon"[^>]*>/, '');
html = html.replace('<a href="./licenses.txt">Full notices and licenses</a>.', 'Full notices and licenses ship with the site as licenses.txt.');
html = html.replace('<title>The Daily Tally</title>', '<title>The Daily Tally (preview)</title>');
html = html.replace(
  '<p class="foot__note">',
  '<p class="foot__note">Preview copy: every published lineup is packed into this one file, and result links only work on the hosted site.</p>\n        <p class="foot__note">',
);

for (const leftover of ['./assets/', 'url(./', 'Content-Security-Policy', './licenses.txt', './favicon.svg']) {
  if (html.includes(leftover)) throw new Error(`The single file still refers to ${leftover}`);
}

writeFileSync(output, html);
const days = Object.keys(files).length - 1 - extrasFiles;
console.log(`Wrote ${output} (${Math.round(html.length / 1024)} KB, ${days} days and ${extrasFiles} arcade data files and ${dailyFiles} daily-game lists embedded).`);

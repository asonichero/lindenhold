#!/usr/bin/env node
// Linden Hold: a screenshot of a page, served from the repo, in headless Chromium (Playwright). For checking the debug view by eye.
//   node tools/shot.js "debug.html?adult&auto=balanced&at=3" out.png [width=1460] [height=920] [scale=1]
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.otf': 'font/otf', '.png': 'image/png' };
(async () => {
  const [page = 'debug.html?adult', out = 'shot.png', w = 1460, h = 920, scale = 1] = process.argv.slice(2);
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const port = server.address().port;
  const browser = await chromium.launch();
  const p = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +scale });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(`http://localhost:${port}/${page}`);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: out });
  if (errs.length) console.error('Page errors:\n' + errs.join('\n'));
  await browser.close(); server.close();
})();

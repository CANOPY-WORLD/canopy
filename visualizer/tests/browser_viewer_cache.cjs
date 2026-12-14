// Run against a built Pages directory. Simulate the document already open when
// the download activates a new cache, without loading any Scenario payload.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require(process.env.PUPPETEER_MODULE || 'puppeteer-core');

const read = file => fs.readFileSync(path.join(process.argv[2], 'viewer', file), 'utf8');
const html = read('3d/index.html');
const bootstrap = read('bootstrap.js');
const stale = html.replace(/ data-viewer-shell="[^"]+"/, '').replace('id="lbl-noise"', '');
const target = 'https://example.test/canopy/viewer/3d/?scene=imperial_corridor_8km&shot=whiteCity&lite=1#view';

(async () => {
  assert.match(html, /data-viewer-shell="[0-9a-f]{20}"/);
  const browser = await puppeteer.launch({executablePath: process.env.CHROME_PATH || '/opt/google/chrome/chrome'});
  try {
    for (const mode of ['current', 'upgrade', 'persistent']) {
      const page = await browser.newPage();
      const visits = [];
      let starts = 0;
      await page.setRequestInterception(true);
      page.on('request', request => {
        const url = new URL(request.url());
        if (request.isNavigationRequest()) {
          visits.push(url);
          const old = mode === 'persistent' || (mode === 'upgrade' && visits.length === 1);
          return request.respond({contentType: 'text/html', body: old ? stale : html});
        }
        const script = body => request.respond({contentType: 'text/javascript', body});
        if (url.pathname.endsWith('/pages-bootstrap.js')) return script("await import('./bootstrap.js')");
        if (url.pathname.endsWith('/bootstrap.js')) return script(bootstrap);
        if (url.pathname.endsWith('/3d/main.js')) {
          starts++;
          return script("document.getElementById('lbl-noise').textContent = 'Ready'");
        }
        return request.respond({status: 204});
      });
      await page.goto(target, {waitUntil: 'domcontentloaded'});
      await page.waitForFunction(() => document.querySelector('#lbl-noise')?.textContent === 'Ready'
        || document.querySelector('#viewer-error')?.hidden === false, {timeout: 10000});
      assert.equal(visits.length, mode === 'current' ? 1 : 2);
      if (visits.length === 2) assert.equal(visits[1].searchParams.get('_canopyReload'), '1');
      assert.equal(starts, mode === 'persistent' ? 0 : 1);
      if (mode === 'persistent') {
        assert.match(await page.$eval('#viewer-error-message', el => el.textContent), /Force reload/);
      } else {
        assert.equal(page.url(), target);
      }
      await page.close();
      console.log(mode, 'passed');
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

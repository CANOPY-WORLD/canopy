const puppeteer = require(process.env.PUPPETEER_MODULE || 'puppeteer-core');
const assert = require('node:assert/strict');

(async () => {
  const url = new URL('viewer/3d/?scene=imperial_corridor_8km&review=geometry',process.argv[2]);
  const local = process.argv.includes('--local');
  if (local) url.searchParams.set('geometrySource','local');
  const browser = await puppeteer.launch({executablePath:process.env.CHROME_PATH || '/opt/google/chrome/chrome',
    args:['--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage();
    const errors = [], requests = [];
    page.setDefaultTimeout(90000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', req => requests.push(req.url()));
    if (local) {
      await page.setRequestInterception(true);
      page.on('request', req => {
        const resource = new URL(req.url());
        if (/^https?:$/.test(resource.protocol) && resource.origin !== url.origin) req.abort();
        else req.continue();
      });
    }
    await page.setViewport({width:1280,height:820});
    await page.goto(url.href,{waitUntil:'domcontentloaded'});
    const iframe = await page.waitForSelector('#geometry-review[open] iframe');
    const frame = await iframe.contentFrame();
    await frame.waitForSelector('#cityCanvas[data-state="ready"][data-cells="1735"]');
    assert.equal(await frame.$$eval('#cityGrid .square',nodes => nodes.length),1735);
    console.log('Greater London ready');
    await frame.click('[data-id="b_8_3"]');
    await frame.waitForSelector('#cityCanvas[data-state="ready"][data-mode="district"]');
    assert.ok(frame.url().endsWith('#b_8_3'));
    console.log('Outer district ready');
    await frame.click('[data-spot="tower_bridge"]');
    await frame.waitForFunction(() => document.querySelector('#cityCanvas').dataset.state==='ready' &&
      parseFloat(document.querySelector('#extent').textContent)<1);
    assert.ok(requests.some(r => r.includes('landmarks/tower_bridge/scene.js')));
    assert.ok(!requests.some(r => r.includes('/snapshots/') || r.includes('/preload.js')));
    if (local) assert.ok(!requests.some(r => /^https?:/.test(r) && new URL(r).origin !== url.origin));
    assert.deepEqual(errors,[]);
    if (process.env.REVIEW_SCREENSHOT) await page.screenshot({path:process.env.REVIEW_SCREENSHOT});
    console.log('Tower Bridge ready. No physics downloads.');
    await page.click('#geometry-review button');
    await page.waitForFunction(() => !document.querySelector('#geometry-review') && !location.search.includes('review='));
    console.log('Returned to London case');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

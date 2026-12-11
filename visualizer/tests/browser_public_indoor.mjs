// Run against a built Pages server with the published indoor snapshot reachable.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {default: puppeteer} = await import(process.env.PUPPETEER_MODULE
  ? pathToFileURL(process.env.PUPPETEER_MODULE).href : 'puppeteer-core');
const browser = await puppeteer.launch({executablePath:process.env.CHROME_PATH,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const page = await browser.newPage();
  const requests = [], errors = [];
  page.on('request', request => requests.push(request.url()));
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(process.argv[2] || 'http://127.0.0.1:8772/');
  await page.click('a[href*="white_city_indoor"]');
  const ready = () => page.waitForFunction(() =>
    document.querySelector('#tabs button') && !document.querySelector('#status').textContent &&
    document.querySelector('#error').hidden,{timeout:60000});
  await ready();
  const select = async label => {
    await page.evaluate(text => [...document.querySelectorAll('#tabs button')]
      .find(button=>button.textContent===text).click(),label);
    await ready();
    const card = await page.$eval('#model-card',node=>({visible:node.getClientRects().length>0,text:node.innerText}));
    assert.equal(card.visible,!['Overview','Acoustics','Layout studio','Health'].includes(label));
    if (card.visible) assert.match(card.text,/Neural physics model\s+Produced by Boyang Chen/);
  };
  const seek = async t => {
    await page.$eval('#time',(slider,t)=>{
      slider.value=t; slider.dispatchEvent(new Event('input'));
    },t);
    await ready();
  };
  await page.waitForFunction(()=>document.querySelector('#play').textContent==='Pause' && Number(document.querySelector('#time').value)>0);
  await page.click('#play');
  assert.equal(await page.$eval('#time',slider=>Number(slider.max)),1200);
  const crop = {x:160,y:170,width:480,height:250};
  await seek(0);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const first = await page.screenshot({clip:crop});
  await seek(12);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.notDeepEqual(await page.screenshot({clip:crop}),first);
  await select('Speed (m/s)');
  for (const t of [450,600,750,900,1200]) await seek(t);
  for (const axis of ['ew','ns']) {
    await page.select('[aria-label="Section orientation"]',axis);
    await ready();
  }
  assert.equal(requests.filter(url=>url.endsWith('.bin.zlib')).length,8);
  for (const label of ['Temperature (°C)','Humidity (%)','CO₂ (ppm)','Q (s⁻²)','Vorticity (s⁻¹)']) await select(label);
  await select('Acoustics');
  assert.equal(await page.$eval('#play',button=>button.disabled),true);
  await page.select('[aria-label="Reconstruction height"]','1');
  await page.select('[aria-label="Acoustic view"]','pulses');
  await seek(1200);
  await select('Overview');
  await page.click('#play');
  await seek(0);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const parked = await page.screenshot({clip:crop});
  await page.click('#play');
  await page.waitForFunction(()=>Number(document.querySelector('#time').value)>10);
  await page.click('#play');
  assert.notDeepEqual(await page.screenshot({clip:crop}),parked);
  await seek(1200);
  await page.click('#play');
  await page.waitForFunction(()=>Number(document.querySelector('#time').value)<1200);
  await select('Acoustics');
  assert.equal(await page.$eval('#play',button=>button.disabled),true);
  assert(!requests.some(url=>url.endsWith('/cohort.json')));
  await select('Health');
  await page.waitForFunction(()=>Number(document.querySelector('#time').value)>0);
  await page.click('#play');
  const healthValue = key => page.$eval('#health-card [data-value='+key+']',el=>el.textContent);
  await seek(0);
  await page.click('.cohort-badge[aria-label="Follow Person B"]');
  assert.equal(await page.$eval('.cohort-picker [aria-pressed=true]',el=>el.textContent),'B');
  await seek(600);
  const expected = [["a", "13.7", "22.0"], ["b", "16.1", "20.0"], ["c", "17.8", "33.9"], ["d", "21.0", "21.8"], ["e", "16.8", "20.0"], ["f", "15.4", "33.7"]];
  for (const [id,rate,temp] of expected) {
    await page.click('.cohort-picker [aria-label="Follow Person '+id.toUpperCase()+'"]');
    assert.equal(await healthValue('breathing'),rate);
    assert.equal(await healthValue('temperature'),temp+' °C');
    assert.equal(await page.$eval('#time',el=>el.value),'600');
  }
  await seek(1800);
  assert.equal(await healthValue('sample'),'Prediction at 30:00');
  await select('Layout studio');
  const editor = '#layout-editor';
  const snapshot = async () => {
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    return page.screenshot({clip:{x:360,y:100,width:400,height:440}});
  };
  let before = await snapshot();
  for (const command of ['Replace the table with a round oak table.', 'Make the chairs curved and blue.',
    'Move the table and chairs east by 0.6 m.', 'Scale the table and chairs to 115%.',
    'Could we ask it to re-design the kitchen to make it look spectacular somehow?']) {
    await page.$eval(editor+' textarea',(el,value)=>el.value=value,command);
    await page.click(editor+' .apply');
    assert.match(await page.$eval(editor+' output',el=>el.textContent),/^Applied/);
    const after = await snapshot();
    assert(!after.equals(before),'Expected a visible 3D change: '+command);
    before=after;
  }
  await page.click('[data-undo]');
  assert(!(await snapshot()).equals(before));
  await page.click('[data-reset]');
  await select('Overview');
  assert(!(await page.$eval(editor,el=>el.getClientRects().length)));
  await page.setViewport({width:390,height:844});
  await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);
  assert.deepEqual(errors,[]);
  assert(!requests.some(url=>/imperial_corridor|imperial-corridor|download-manifest/.test(url)));
  console.log('Verified six snapshots, three orientations, acoustic reconstruction and pulses, flight replay and scene isolation.');
} finally {
  await browser.close();
}

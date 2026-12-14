// Keep recovery controls independent of WebGL and scene data initialization.
const root = new URL('../', import.meta.url);
const home = root.pathname.endsWith('/src/visualization/legacy/') ? new URL('../../../', root) : root;
const panel = document.createElement('section');
panel.id = 'viewer-error'; panel.hidden = true; panel.setAttribute('role', 'alert');
panel.style.cssText = 'position:fixed;inset:0;z-index:20;background:#101923ed;display:none;align-items:center;justify-content:center;padding:24px;color:#eef5fa;font:15px/1.6 system-ui';
const box = document.createElement('div'); box.style.maxWidth = '520px';
const title = document.createElement('h2'); title.textContent = 'Unable to display this scene';
const message = document.createElement('p'); message.id = 'viewer-error-message';
const actions = document.createElement('div'); actions.style.cssText='display:flex;gap:12px;flex-wrap:wrap';
function link(text, href, id) {
  const a = document.createElement('a'); a.textContent=text; a.href=href; a.id=id;
  a.style.cssText='background:#264b5b;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none';
  actions.append(a);
}
link('Retry', location.href, 'viewer-retry');
{ const lite = new URL(location.href);lite.searchParams.set('lite','1');link('Use lightweight geometry',lite.href,'viewer-lite'); }
link('London case', home.href, 'viewer-home');
box.append(title,message,actions);panel.append(box);document.body.append(panel);

function fail(error) {
  document.getElementById('loading')?.classList.add('hide');
  message.textContent = error?.message || String(error);
  panel.hidden=false;panel.style.display='flex';
  document.getElementById('viewer-retry').focus();
  console.error('Scene initialization failed:', error);
}
document.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  fail(new Error('The browser lost its graphics context. Reload the scene, or try lightweight geometry on a city scene.'));
}, true);
window.addEventListener('viewer-context-lost', () => fail(new Error('The browser lost its graphics context. Reload the scene to recover.')));
const quality = document.getElementById('geometry-quality');
if (quality) {
  const value = new URLSearchParams(location.search).get('lite');
  quality.value = value==='1'?'lite':value==='0'?'full':'auto';
  quality.addEventListener('change',()=>{
    const url=new URL(location.href);
    if(quality.value==='auto')url.searchParams.delete('lite');
    else url.searchParams.set('lite',quality.value==='lite'?'1':'0');
    location.assign(url.href);
  });
}
// The download may have activated a newer cache after this document opened.
// This module loads after activation, so compare before touching scene controls.
try {
  const url = new URL(location.href);
  const retryKey = '_canopyReload';
  if (document.documentElement.dataset.viewerShell !== '8e1897fdf00f6dce2bef') {
    if (url.searchParams.has(retryKey)) {
      throw new Error('The viewer page is out of date. Force reload this tab or open the scene in a private window.');
    }
    url.searchParams.set(retryKey, '1');
    location.replace(url.href);
  } else {
    if (url.searchParams.has(retryKey)) {
      url.searchParams.delete(retryKey);
      history.replaceState(history.state, '', url.href);
    }
    await import('./3d/main.js');
  }
} catch (error) { fail(error); }

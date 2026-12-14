// The Geometry viewer owns its WebGL context and does not receive simulation data.
export async function installGeometryReview(tabs, scenario) {
  const response = await fetch(new URL('../geometry-review/' + encodeURIComponent(scenario) + '.json', import.meta.url));
  if (!response.ok) throw Error('Geometry review configuration unavailable');
  const config = await response.json();
  const url = new URL(config.viewer);
  if (url.origin !== 'https://canopy-world.github.io' || url.pathname !== '/canopy-geometry-demo/london/')
    throw Error('Unrecognized Geometry viewer');
  const params = new URLSearchParams(location.search);
  const local = ['127.0.0.1','localhost'].includes(location.hostname) && params.get('geometrySource') === 'local';
  const source = local ? new URL('/canopy-geometry-demo/london/#whole',location.origin) : url;
  const trigger = document.createElement('button');
  trigger.className = 'tab';
  trigger.textContent = config.label;
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.setAttribute('aria-controls','geometry-review');
  const dialog = document.createElement('dialog');
  dialog.id = 'geometry-review';
  dialog.setAttribute('aria-label',config.label+' geometry review');
  dialog.innerHTML = `<header><button type="button" autofocus>← Back to London case</button>
    <span>Geometry only · Simulation remains within the 8 km corridor</span>
    <a target="_blank" rel="noopener noreferrer">Open separately ↗</a></header>
    <p role="status">Opening Greater London…</p>`;
  const status = dialog.querySelector('p');
  dialog.querySelector('a').href = source.href;
  document.body.append(dialog);
  const overview = tabs?.querySelector('[data-shot="overview"]');
  if (overview) overview.after(trigger);
  else tabs?.append(trigger);
  let frame, timeout;
  function open() {
    if (dialog.open) return;
    status.textContent = 'Opening Greater London…';
    status.hidden = false;
    frame = document.createElement('iframe');
    frame.title = config.label + ' geometry';
    frame.referrerPolicy = 'no-referrer';
    frame.src = source.href;
    const current = frame;
    frame.addEventListener('load', () => {
      if (frame !== current) return;
      clearTimeout(timeout);
      status.hidden = true;
    }, {once:true});
    timeout = setTimeout(() => {
      status.textContent = 'Still loading. Try opening the map separately.';
    }, 20000);
    dialog.append(frame);
    dialog.showModal();
  }
  trigger.addEventListener('click',open);
  dialog.querySelector('button').addEventListener('click',() => dialog.close());
  dialog.addEventListener('keydown',event => event.stopPropagation());
  dialog.addEventListener('close',() => {
    clearTimeout(timeout);
    frame.remove();
    frame = null;
    trigger.focus();
  });
  if (!tabs) {
    const closed = new Promise(resolve => dialog.addEventListener('close',resolve,{once:true}));
    open();
    await closed;
    dialog.remove();
  }
}

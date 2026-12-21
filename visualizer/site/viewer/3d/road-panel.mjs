import {mountRoadMap} from './road-map.mjs';

export function installRoadPanel(viewer, terrain, focusAt) {
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = new URL('./road-panel.css',import.meta.url).href;
  document.head.append(style);
  const button = document.createElement('button');
  button.id = 'road-toggle';
  button.type = 'button';
  button.className = 'tab';
  button.textContent = 'Road names';
  button.setAttribute('aria-expanded','false');
  button.setAttribute('aria-controls','road-panel');
  const panel = document.createElement('section');
  panel.id = 'road-panel';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby','road-heading');
  panel.innerHTML = `<header><h2 id="road-heading">Road names</h2><button type="button" data-close>Close</button></header>
    <div class="road-query"><input type="search" aria-label="Search London road names" placeholder="Search for a road" autocomplete="off"><button type="button" data-clear>Clear</button></div>
    <div role="status" aria-live="polite"></div><div data-results></div>
    <label><input type="checkbox" checked> Show names on map</label>
    <small>© OpenStreetMap contributors · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">ODbL 1.0</a></small>`;
  const overlay = document.createElement('canvas');
  overlay.id = 'road-overlay';
  overlay.setAttribute('aria-hidden','true');
  overlay.hidden = true;
  document.body.append(overlay,panel);
  const tabs = document.getElementById('tabs');
  tabs.append(button);
  const placePanel = () => { panel.style.top = Math.ceil(tabs.getBoundingClientRect().bottom+6)+'px'; };
  new ResizeObserver(placePanel).observe(tabs);
  placePanel();
  return mountRoadMap(viewer,terrain,focusAt);
}

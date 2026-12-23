const $ = s => document.querySelector(s);
const LOADER = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt', vanilla: 'Vanilla' };
const TYPES = [['mod', 'Mods'], ['modpack', 'Modpacks'], ['resourcepack', 'Texturepacks'], ['datapack', 'Datenpakete'], ['shader', 'Shader']];
const KINDS = TYPES.filter(t => t[0] !== 'modpack');
const SORTS = [['downloads', 'Beliebteste'], ['relevance', 'Relevanz'], ['updated', 'Zuletzt aktualisiert'], ['newest', 'Neueste']];
const HINT = {
  shader: 'Shader benötigen Iris (Fabric/Quilt) oder Oculus (Forge) im Modpack.',
  datapack: 'Datenpakete werden in die gewählte Welt installiert.',
  resourcepack: 'Texturepacks aktivierst du im Spiel unter Optionen › Ressourcenpakete.'
};
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M7.5 5v14L19 12z"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M5 3l14 9-14 9z"/></svg>',
  compass: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path d="M4 6h9M19 6h1M4 12h3M13 12h7M4 18h11M21 18h-1"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
  grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/></svg>',
  players: '<svg viewBox="0 0 24 24"><circle cx="10" cy="8" r="3.5"/><path d="M3 20c0-3.6 3-6 7-6 1.2 0 2.3.2 3.3.6"/><circle cx="17" cy="16.5" r="3"/><path d="M19.2 18.7L21.5 21"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/></svg>'
};
const LIBSORTS = [['recent', 'Zuletzt gespielt'], ['name', 'Name'], ['time', 'Spielzeit']];
let insts = [];
let cur = localStorage.getItem('inst');
let view = 'home';
let dtype = 'mod';
let dsort = 'downloads';
let dcat = '';
let dworld = null;
let ikind = 'mod';
let itab = 'content';
let instQ = '';
let instFilter = 'all';
let instSort = localStorage.getItem('instSort') || 'name';
let instItems = [];
const INSTSORTS = [['name', 'Name'], ['new', 'Zuletzt geändert'], ['size', 'Größe']];
let ids = new Set();
let results = [];
let total = 0;
let updates = [];
let detail = null;
let account = null;
let libQ = '';
let libFilter = localStorage.getItem('libFilter') || 'all';
let libSort = localStorage.getItem('libSort') || 'recent';
let dq = '';
let timer;
let reqId = 0;
const running = new Set();
let autoChecked = null;
/* V2: Einstellungen als Panel von rechts, Startseite als Hero */
let spanel = false;
const isV2 = () => document.documentElement.classList.contains('v2');
const isV3 = () => document.documentElement.classList.contains('v3');
const inSettings = () => view === 'settings' || spanel;
const setRoot = () => (spanel ? $('#setbody') : $('#view'));
const catCache = {};

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' Mio' : n >= 1e3 ? Math.round(n / 1e3) + ' Tsd' : n);
const BUSY = /…$|^(Starte|Bereite|Entpacke|Lade|Installiere|Importiere|Exportiere|Suche|Wende|Verschiebe|Anmeldung|Dupliziere)/;
function status(t) {
  $('#status').textContent = t;
  const p = $('#prog');
  const m = String(t).match(/(\d+)\/(\d+)$/);
  p.className = '';
  p.firstElementChild.style.transform = '';
  if (m && +m[2]) {
    p.className = 'on det';
    p.firstElementChild.style.transform = `scaleX(${Math.min(1, m[1] / m[2])})`;
  } else if (BUSY.test(t)) p.className = 'on busy';
  if (/^Fehler/.test(t)) toast(t, 'error', 5200);
  return t;
}
const err = e => status('Fehler: ' + e.message.replace(/^Error invoking remote method '[\w:]+': (Error: )?/, ''));
const hue = s => 205 + ([...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 50);
const tile = (i, c = 'm') => i.coverUrl
  ? `<div class="tile ${c}"><img src="${esc(i.coverUrl)}"></div>`
  : `<div class="tile ${c}" style="background:linear-gradient(145deg,hsl(${hue(i.name)} 75% 52%),hsl(${hue(i.name) + 15} 70% 24%))"><b>${esc(i.name.trim().charAt(0).toUpperCase())}</b></div>`;
const pic = m => (m.icon ? `<img class="ico" src="${esc(m.icon)}" alt="" loading="lazy" decoding="async">` : tile({ name: m.title }));
const meta = i => `${LOADER[i.loader] || i.loader} ${esc(i.mc)}`;
const label = k => (TYPES.find(t => t[0] === k) || [0, k])[1];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ');
const ago = t => {
  if (!t) return 'Noch nie gespielt';
  const d = Math.floor((Date.now() - t) / 864e5);
  return d < 1 ? 'Heute gespielt' : d === 1 ? 'Gestern gespielt' : `Vor ${d} Tagen gespielt`;
};
const byId = id => insts.find(i => i.id === id);
const isMh3 = i => !!i && (String(i.name || '').toLowerCase().includes('mh3') || String(i.id || '').toLowerCase().includes('mh3'));

let mh3Updating = false;
let mh3Unsub = null;

function openMh3Modal(instId) {
  const m = $('#mh3modal');
  if (!m) return;
  // reset
  const bar = $('#mh3-bar');
  const status = $('#mh3-status');
  const log = $('#mh3-log');
  const prog = $('#mh3-progress');
  if (bar) bar.style.width = '0%';
  if (status) status.textContent = 'Bereit.';
  if (log) log.innerHTML = '';
  if (prog) prog.classList.add('hide');
  // store instId
  m.dataset.inst = instId;
  // variant default highend
  document.querySelectorAll('#mh3-variant button').forEach(b => b.classList.toggle('on', b.dataset.mh3variant === 'highend'));
  const startBtn = $('#mh3-start');
  const cancelBtn = $('#mh3-cancel');
  if (startBtn) startBtn.disabled = false;
  if (cancelBtn) cancelBtn.textContent = 'Abbrechen';
  showEl(m);
}

async function startMh3Update() {
  const m = $('#mh3modal');
  if (!m || mh3Updating) return;
  const instId = m.dataset.inst;
  const variantBtn = document.querySelector('#mh3-variant button.on');
  const variant = variantBtn ? variantBtn.dataset.mh3variant : 'highend';
  const bar = $('#mh3-bar');
  const status = $('#mh3-status');
  const log = $('#mh3-log');
  const prog = $('#mh3-progress');
  if (prog) prog.classList.remove('hide');
  if (status) status.textContent = 'Starte…';
  if (log) log.innerHTML = '';
  mh3Updating = true;
  const startBtn = $('#mh3-start');
  if (startBtn) startBtn.disabled = true;

  // subscribe to events
  if (mh3Unsub) { try { mh3Unsub(); } catch {} mh3Unsub = null; }
  mh3Unsub = api.onMh3UpdateEvent(ev => {
    if (!ev) return;
    if (ev.type === 'status' && ev.text) {
      if (status) status.textContent = ev.text;
    } else if (ev.type === 'log' && ev.text) {
      if (log) {
        const div = document.createElement('div');
        div.textContent = ev.text;
        log.appendChild(div);
        log.scrollTop = log.scrollHeight;
      }
    } else if (ev.type === 'progress' && typeof ev.value === 'number') {
      if (bar) bar.style.width = Math.min(100, Math.max(0, ev.value)) + '%';
    }
  });

  try {
    const res = await api.mh3UpdateStart({ instId, variant });
    if (res && res.ok) {
      if (bar) bar.style.width = '100%';
      if (status) status.textContent = 'Fertig. Minecraft kann gestartet werden.';
      toast('MH3 aktualisiert', 'ok');
    } else if (res && res.cancelled) {
      if (status) status.textContent = 'Abgebrochen.';
      toast('Abgebrochen', 'warn');
    } else {
      const msg = (res && res.error) ? res.error : 'Fehler beim Update';
      if (status) status.textContent = msg;
      toast(msg, 'error');
    }
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    if (status) status.textContent = msg;
    toast(msg, 'error');
  } finally {
    mh3Updating = false;
    if (startBtn) startBtn.disabled = false;
    if (mh3Unsub) { /* keep listener for future, but it's fine */ }
  }
}

function cancelMh3Update() {
  if (mh3Updating) {
    api.mh3UpdateCancel();
    const status = $('#mh3-status');
    if (status) status.textContent = 'Abbrechen…';
  } else {
    hideEl($('#mh3modal'));
  }
}

const fmtTime = ms => {
  const m = Math.round(ms / 6e4);
  return m < 1 ? '< 1 Min' : m < 60 ? m + ' Min' : Math.floor(m / 60) + ' Std' + (m % 60 ? ' ' + (m % 60) + ' Min' : '');
};
const sortedInsts = () => [...insts].sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0));
const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join('');

function syncPlay() {
  document.querySelectorAll('[data-play]').forEach(b => {
    const r = running.has(b.dataset.play);
    b.disabled = r;
    b.classList.toggle('is-running', r);
    if (b.classList.contains('fab')) return;
    (b.querySelector('.lt') || b).textContent = r ? 'Läuft' : 'Spielen';
  });
  document.querySelectorAll('[data-qp]').forEach(b => b.classList.toggle('is-running', running.has(b.dataset.qp)));
  document.querySelectorAll('[data-kill],[data-restart]').forEach(b => {
    b.hidden = !running.has(b.dataset.kill || b.dataset.restart);
  });
  document.querySelectorAll('.card[data-open],.pcard[data-open]').forEach(c => c.classList.toggle('running', running.has(c.dataset.open)));
  document.querySelectorAll('.nav[data-open]').forEach(c => c.classList.toggle('run', running.has(c.dataset.open)));
  if (view === 'library' && libFilter === 'run' && $('#grid')) {
    const vis = document.querySelectorAll('#grid .card').length;
    if (vis !== running.size) $('#grid').innerHTML = gridHtml();
  }
  const n = running.size;
  const chip = $('#runchip');
  chip.classList.toggle('on', n > 0);
  chip.firstElementChild.nextElementSibling.textContent = n ? `${n} läuft` : 'Keine Instanz';
}

function setAccount(name) {
  account = name;
  $('#acct-name').textContent = name || 'Anmelden';
  if (Soc.open) {
    $('#soc-name').textContent = name || 'Nicht angemeldet';
    paintSocAvatar();
  }
  paintAvatar();
  paintDock();
}

async function refresh() {
  insts = await api.instances();
  if (!byId(cur)) cur = insts.length ? insts[0].id : null;
  if (cur) localStorage.setItem('inst', cur);
  renderSide();
  paintDock();
}

function renderSide() {
  const nav = (v, t, ic) => `<button class="nav${view === v ? ' on' : ''}" data-go="${v}" title="${t}">${ic}<span class="nl">${t}</span></button>`;
  $('#navlist').innerHTML = `
    ${nav('home', 'Start', ICON.home)}
    ${nav('library', 'Bibliothek', ICON.grid)}
    ${nav('discover', 'Entdecken', ICON.compass)}
    ${nav('skins', 'Skins', ICON.user)}
    ${nav('players', 'Spielersuche', ICON.players)}
    <hr><span class="nsec">Modpacks</span>
    ${sortedInsts().map(i => `<button class="nav inst${view === 'inst' && cur === i.id ? ' on' : ''}${running.has(i.id) ? ' run' : ''}" data-open="${esc(i.id)}" title="${esc(i.name)}">${tile(i, '')}<span class="nl">${esc(i.name)}</span></button>`).join('')}
    <button class="nav" data-new title="Neues Modpack (Strg + N)">${ICON.plus}<span class="nl"><span class="nl-l">Neues Modpack</span><span class="nl-s">Neu</span></span></button>
    <span class="sp"></span>
    ${nav('settings', 'Einstellungen', ICON.gear)}`;
  const tv = view === 'inst' ? 'library' : view;
  const tn = (v, t, ic) => `<button class="tn${tv === v ? ' on' : ''}" data-go="${v}">${ic}<span>${t}</span></button>`;
  $('#topnav').innerHTML = tn('home', 'Start', ICON.home) + tn('library', 'Bibliothek', ICON.grid) + tn('discover', 'Entdecken', ICON.compass) + tn('skins', 'Skins', ICON.user) + tn('players', 'Spieler', ICON.players);
  $('#setbtn').classList.toggle('on', spanel);
  moveNavInd();
}

let navInit = false;
function moveNavInd() {
  const ind = $('#navind');
  const on = $('#navlist .nav.on');
  if (!on) {
    ind.style.opacity = 0;
    return;
  }
  if (!navInit) {
    ind.style.transition = 'none';
    requestAnimationFrame(() => requestAnimationFrame(() => (ind.style.transition = '')));
    navInit = true;
  }
  ind.style.opacity = 1;
  ind.style.height = on.offsetHeight - 24 + 'px';
  ind.style.transform = `translateY(${on.offsetTop + 12}px)`;
}

const hist = [];
let hi = -1;
function syncNav() {
  $('#hback').disabled = hi <= 0 && !detail;
  $('#hfwd').disabled = hi >= hist.length - 1;
}
function pushHist(v, id) {
  const e = v + '|' + (id || '');
  if (hist[hi] === e) return;
  hist.splice(hi + 1);
  hist.push(e);
  hi = hist.length - 1;
  syncNav();
}
function histGo(d) {
  const n = hi + d;
  if (n < 0 || n >= hist.length) return;
  hi = n;
  const [v, id] = hist[n].split('|');
  go(v, id || undefined, true);
  syncNav();
}

function go(v, id, fromHist, tab) {
  if (v === 'settings' && isV2()) return spanel ? closeSetPanel() : openSetPanel();
  if (spanel) closeSetPanel(true);
  detail = null;
  if (PX.on && !(v === 'skins' && PX.enter)) pxLeave();
  PX.enter = false;
  view = v;
  if (v === 'inst') {
    itab = tab || 'content';
    instQ = '';
    instFilter = 'all';
  }
  if (id) {
    cur = id;
    localStorage.setItem('inst', id);
  }
  if (!fromHist) pushHist(v, v === 'inst' ? cur : '');
  pendingEnter = true;
  renderSide();
  render();
}

function gridHtml() {
  const q = libQ.toLowerCase();
  const by = { name: (a, b) => a.name.localeCompare(b.name), recent: (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0), time: (a, b) => (b.playtime || 0) - (a.playtime || 0) }[libSort];
  const l = insts.filter(i => i.name.toLowerCase().includes(q) && (libFilter === 'fav' ? i.fav : libFilter === 'run' ? running.has(i.id) : true)).sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || by(a, b) || a.name.localeCompare(b.name));
  if (!l.length) return `<div class="empty">${libFilter === 'fav' && !libQ ? 'Noch keine Favoriten. Klicke auf den Stern eines Modpacks.' : libFilter === 'run' && !libQ ? 'Aktuell läuft kein Modpack.' : 'Keine Modpacks gefunden.'}</div>`;
  return l.map(i => `
    <div class="card" data-open="${esc(i.id)}">
      <div class="cw">${tile(i, 'big')}<button class="star${i.fav ? ' on' : ''}" data-fav="${esc(i.id)}" title="Favorit">${ICON.star}</button><button class="fab" data-play="${esc(i.id)}" title="Spielen">${ICON.play}</button></div>
      <h3>${esc(i.name)}</h3><p>${meta(i)}${i.playtime ? ' · ' + fmtTime(i.playtime) : ''}</p>
    </div>`).join('');
}

function launchBarHtml() {
  const i = byId(cur);
  if (!i) {
    return `<div class="welcome"><h2>Los geht's</h2><p>Erstelle dein erstes Modpack oder importiere eine Modpack-Datei (.mrpack oder CurseForge-ZIP).</p></div>
      <div class="ctas"><button class="chip play" data-new>Neues Modpack</button><button class="chip btn" data-imp>Importieren</button><button class="chip btn" data-impcode>Per Code</button><button class="chip btn" data-implau>Aus Launcher</button></div>`;
  }
  const sub = ago(i.lastPlayed) + (i.playtime ? ' · ' + fmtTime(i.playtime) + ' Spielzeit' : '');
  return `<div class="split"><button class="launch" data-play="${esc(i.id)}"><b class="lt">Spielen</b><span class="ls">${esc(i.name)} · ${meta(i)}</span></button>
    <button class="launch-dd" data-ddinst data-menu-anchor="1" title="Modpack wählen"><svg viewBox="0 0 12 8"><path d="M1 1l5 5 5-5"/></svg></button></div>
    <p class="hint2">${sub}</p>
    <div class="killrow"><button class="chip danger sm" data-kill="${esc(i.id)}" hidden>Beenden erzwingen</button><button class="chip btn sm" data-restart="${esc(i.id)}" hidden>Neustart</button></div>`;
}

function paintLaunch() {
  if (view !== 'home') return;
  if ($('#h3launch')) {
    $('#h3launch').innerHTML = launchH3();
    $('#h3qp').innerHTML = quickPlayH3();
  } else if ($('#herobox')) {
    const i = byId(cur);
    $('#herobox').innerHTML = heroHtml(i);
    $('#packrow').innerHTML = packRowHtml();
    setV2Bg(i);
  } else if ($('#launchbar')) $('#launchbar').innerHTML = launchBarHtml();
  syncPlay();
}

/* ───────── V2-Startseite: Hero mit großem Titel, Aktionen und Modpack-Karten ───────── */
const ICON2 = {
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M7 4L3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  modrinth: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 109 9M12 7.5a4.5 4.5 0 104.5 4.5M21 12l-6.5 1.6M12 3c2 0 4 .7 5.5 2"/></svg>',
  cf: '<svg viewBox="0 0 24 24"><path d="M3 8h8.5M5 11.5h8l2-3.5H21c-1 3-3.2 4.6-6 5l1 3H8l1-2.6C6.4 13 5.3 12.4 5 11.5zM9 19h7"/></svg>'
};
const fmtDate = t => (t ? new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : 'Noch nie');
function heroHtml(i) {
  if (!i) {
    return `<div class="tags2"><span class="t2">SaphirMod</span><span class="t2 acc">Neu</span></div>
      <h1 class="htitle">Willkommen${account ? ', ' + esc(account) : ''}</h1>
      <p class="hdesc">Erstelle dein erstes Modpack oder importiere eine Modpack-Datei (.mrpack oder CurseForge-ZIP).</p>
      <div class="hacts"><button class="bigplay" data-new>${ICON.plus}<span>Neues Modpack</span></button>
        <button class="pill2" data-imp><span><small>Datei</small><b>Importieren</b></span></button>
        <button class="pill2" data-impcode><span><small>CurseForge</small><b>Per Code</b></span></button>
        <button class="pill2" data-implau><span><small>Prism, MultiMC …</small><b>Aus Launcher</b></span></button></div>`;
  }
  const desc = i.playtime
    ? `${ago(i.lastPlayed)}. Insgesamt ${fmtTime(i.playtime)} Spielzeit in diesem Modpack.`
    : 'Bereit für dein erstes Abenteuer. Starte das Modpack mit einem Klick.';
  return `<div class="tags2"><span class="t2">${esc(LOADER[i.loader] || i.loader)}</span><span class="t2 acc">${esc(i.mc)}</span>${i.fav ? '<span class="t2 gold">Favorit</span>' : ''}${running.has(i.id) ? '<span class="t2 live">Läuft</span>' : ''}</div>
    <div class="htitle">${tile(i, '')}<h1>${esc(i.name)}</h1></div>
    <p class="hdesc">${desc}</p>
    <div class="hacts">
      <button class="bigplay" data-play="${esc(i.id)}">${ICON.play}<span class="lt">Spielen</span></button>
      <button class="pill2 sq" data-ddinst data-menu-anchor="1" title="Modpack wechseln">${ICON2.swap}</button>
      <div class="pill2">${ICON2.clock}<span><small>Zuletzt gespielt</small><b>${fmtDate(i.lastPlayed)}</b></span></div>
      <button class="pill2 sq" data-open="${esc(i.id)}" title="Modpack öffnen">${ICON2.arrow}</button>
    </div>
    <div class="killrow"><button class="chip danger sm" data-kill="${esc(i.id)}" hidden>Beenden erzwingen</button><button class="chip btn sm" data-restart="${esc(i.id)}" hidden>Neustart</button></div>`;
}
function packRowHtml() {
  const l = [...insts].sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || (b.fav ? 1 : 0) - (a.fav ? 1 : 0)).slice(0, 3);
  const card = i => `<div class="pcard${running.has(i.id) ? ' running' : ''}${i.id === cur ? ' cur' : ''}" data-open="${esc(i.id)}" style="--h:${hue(i.name)}">
      <div class="pbg">${i.coverUrl ? `<img src="${esc(i.coverUrl)}" alt="">` : `<b>${esc(i.name.trim().charAt(0).toUpperCase())}</b>`}</div>
      <div class="pc"><h3>${esc(i.name)}</h3><div class="pm">${tile(i, '')}<span>${meta(i)}</span><em>${fmtDate(i.lastPlayed)}</em></div></div>
      <button class="fab" data-play="${esc(i.id)}" title="Spielen">${ICON.play}</button></div>`;
  const add = `<button class="pcard add" data-new><span>${ICON.plus}</span><b>Neues Modpack</b><small>Erstellen oder importieren</small></button>`;
  return l.map(card).join('') + (l.length < 3 ? add : '');
}
function setV2Bg(i) {
  const el = document.querySelector('#v2bg i');
  if (!el) return;
  const u = i && i.coverUrl;
  el.style.backgroundImage = u ? `url("${u.replace(/"/g, '%22')}")` : '';
  el.parentElement.classList.toggle('img', !!u);
}
function renderHomeV2() {
  $('#view').innerHTML = `<div class="home2">
    <section class="hero2"><div class="hl" id="herobox"></div><div id="stagehost" class="stagehost s2"></div></section>
    <div class="sech"><h2>Deine Modpacks</h2><button class="lnk" data-go="library">Alle anzeigen ${ICON2.arrow}</button></div>
    <div class="prow" id="packrow"></div>
    <div class="hfoot"><p>© ${new Date().getFullYear()} SaphirMod · Nicht offiziell mit Mojang AB oder Microsoft verbunden.</p>
      <div class="socl"><button class="sq2" data-url="https://modrinth.com" title="Modrinth">${ICON2.modrinth}</button><button class="sq2" data-url="https://www.curseforge.com/minecraft" title="CurseForge">${ICON2.cf}</button></div></div></div>`;
  mountStage($('#stagehost'), { dist: 70, auto: CFG.spin, pose: 'idle' });
  refreshHome();
}


/* ───────── V3-Startseite (LabyMod-Look + NoRisk-Mix): Bühne mit Skin, Launch-Button, Quick Play, rechts Freunde + Modpacks ───────── */
const ICON3 = {
  cubes: '<svg viewBox="0 0 24 24"><path d="M12 3l4 2.3v4.4L12 12 8 9.7V5.3zM6.5 12.6l4 2.3v4.4l-4 2.3-4-2.3v-4.4zM17.5 12.6l4 2.3v4.4l-4 2.3-4-2.3v-4.4z"/></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
};
const SKY3 = '<div class="h3sky" aria-hidden="true"><i class="sun"></i><i class="cl c1"></i><i class="cl c2"></i><i class="cl c3"></i><i class="cl c4"></i><i class="bd b1"></i><i class="bd b2"></i><i class="bd b3"></i></div>';
function launchH3() {
  const i = byId(cur);
  if (!i) {
    return `<div class="h3welcome"><b>Los geht's</b><span>Erstelle dein erstes Modpack oder importiere eines.</span>
      <div class="h3wbtns"><button class="h3btn pri" data-new>${ICON3.plus}Neues Modpack</button><button class="h3btn" data-imp>Importieren</button><button class="h3btn" data-impcode>Per Code</button><button class="h3btn" data-implau>Aus Launcher</button></div></div>`;
  }
  return `<div class="h3split">
      <span class="h3tab">${ICON3.cubes}${esc(LOADER[i.loader] || i.loader)}</span>
      <button class="h3play" data-play="${esc(i.id)}"><span class="h3pi">${ICON.play}</span>
        <span class="h3pt"><b><span class="lt">Spielen</span> ${esc(i.mc)}</b><small>${esc(i.name)}</small></span></button>
      <button class="h3swap" data-ddinst data-menu-anchor="1" title="Modpack wählen">${ICON3.swap}</button>
    </div>
    <div class="killrow h3kill"><button class="chip danger sm" data-kill="${esc(i.id)}" hidden>Beenden erzwingen</button><button class="chip btn sm" data-restart="${esc(i.id)}" hidden>Neustart</button></div>`;
}
function quickPlayH3() {
  const l = [...insts].sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || (b.fav ? 1 : 0) - (a.fav ? 1 : 0)).slice(0, 4);
  const chip = i => `<button class="h3q${running.has(i.id) ? ' is-running' : ''}" data-qp="${esc(i.id)}" title="${esc(i.name)} starten">${tile(i, '')}<span>${esc(i.name)}</span></button>`;
  return `<span class="h3ql">Quick Play</span>${l.length ? l.map(chip).join('') : '<span class="h3qe">Noch keine Modpacks</span>'}<button class="h3q add" data-new title="Neues Modpack">${ICON3.plus}</button>`;
}
function friendsH3() {
  const l = Soc.list.filter(f => !f.blocked).sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || a.name.localeCompare(b.name));
  const bl = Soc.list.filter(f => f.blocked).sort((a, b) => a.name.localeCompare(b.name));
  if (!Soc.list.length) return '<div class="h3empty">Noch keine Freunde.<button class="h3btn sm" data-h3fadd>Hinzufügen</button></div>';
  const row = (f, off) => `<button class="h3f${off ? ' off' : ''}" data-h3fopen="${esc(f.name)}">${f.avatar ? `<img src="${f.avatar}" alt="">` : `<i class="sph">${esc(f.name[0])}</i>`}<span><b>${esc(f.name)}</b>${f.fav ? '<small>Favorit</small>' : ''}</span></button>`;
  return l.map(f => row(f, false)).join('') + (bl.length ? `<div class="h3div"><span>blockiert</span></div>` + bl.map(f => row(f, true)).join('') : '');
}
async function paintFriendsH3() {
  const box = $('#h3friends');
  if (!box) return;
  try { Soc.list = await api.friendsList(); } catch { Soc.list = []; }
  if ($('#h3friends')) $('#h3friends').innerHTML = friendsH3();
}
function modpackPanelH3() {
  const i = [...insts].sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0))[0];
  if (!i) return '<div class="h3empty">Hier erscheint dein zuletzt gespieltes Modpack.</div>';
  const bg = i.coverUrl ? `<img src="${esc(i.coverUrl)}" alt="">` : `<b>${esc(i.name.trim().charAt(0).toUpperCase())}</b>`;
  return `<button class="h3news" data-open="${esc(i.id)}" style="--h:${hue(i.name)}"><span class="h3nbg">${bg}</span>
    <span class="h3nt"><small>${ago(i.lastPlayed)}</small><b>${esc(i.name)}</b><em>${meta(i)}${i.playtime ? ' · ' + fmtTime(i.playtime) : ''}</em></span></button>`;
}
function renderHomeV3() {
  $('#view').innerHTML = `<div class="home3" id="h3">
    <section class="h3stage">${SKY3}<div id="stagehost" class="stagehost s3"></div>
      <div class="h3nameplate"><span id="h3name"></span></div>
      <div class="h3bottom"><div id="h3launch"></div><div class="h3qp" id="h3qp"></div></div></section>
    <aside class="h3col">
      <section class="h3panel fr"><header><span>Freunde</span><button class="h3link" data-h3fadd title="Freund hinzufügen">${ICON3.plus}</button></header><div class="h3list" id="h3friends"></div></section>
      <section class="h3panel nw"><header><span>Modpacks</span><button class="h3link" data-go="library">Alle anzeigen</button></header><div class="h3nbox" id="h3nbox">${modpackPanelH3()}</div></section>
    </aside></div>`;
  mountStage($('#stagehost'), { dist: 80, auto: CFG.spin, pose: 'idle' });
  refreshHome();
  $('#h3friends').innerHTML = friendsH3();
  paintFriendsH3();
}

function refreshHome() {
  if (view !== 'home') return;
  if ($('#h3launch')) {
    paintLaunch();
    $('#h3name').textContent = account || 'SaphirMod';
    return loadHomeSkin();
  }
  if ($('#herobox')) {
    paintLaunch();
    return loadHomeSkin();
  }
  if (!$('#plname')) return;
  $('#plname').textContent = account || (insts.length ? 'Willkommen' : 'SaphirMod');
  $('#launchbar').innerHTML = launchBarHtml();
  syncPlay();
  loadHomeSkin();
}

function renderHome() {
  if (isV3()) return renderHomeV3();
  if (isV2()) return renderHomeV2();
  $('#view').innerHTML = `<div class="home">
    <h1 class="plname" id="plname"></h1>
    <div id="stagehost" class="stagehost"></div>
    <div class="launchbar" id="launchbar"></div></div>`;
  mountStage($('#stagehost'), { dist: 74, auto: CFG.spin, pose: 'idle' });
  refreshHome();
}

/* Kleine Statistik über alle Modpacks */
function libStatsHtml() {
  const total = insts.reduce((a, i) => a + (+i.playtime || 0), 0);
  const top = [...insts].sort((a, b) => (b.playtime || 0) - (a.playtime || 0))[0];
  const week = insts.filter(i => i.lastPlayed && Date.now() - i.lastPlayed < 7 * 864e5).length;
  const st = (k, v) => `<div class="lst"><small>${k}</small><b>${v}</b></div>`;
  return `<div class="lstats">${st('Modpacks', insts.length)}${st('Spielzeit gesamt', total ? fmtTime(total) : '–')}${st('Diese Woche gespielt', week)}${top && top.playtime ? st('Meistgespielt', esc(top.name)) : ''}</div>`;
}

function renderLibrary() {
  if (!insts.length) {
    $('#view').innerHTML = `<div class="empty"><h2>Deine Bibliothek ist leer</h2>Erstelle dein erstes Modpack oder importiere eine Modpack-Datei (.mrpack oder CurseForge-ZIP).
      <div class="toolbar"><button class="chip play" data-new>Neues Modpack</button><button class="chip btn" data-imp>Importieren</button><button class="chip btn" data-impcode>Per Code</button><button class="chip btn" data-implau>Aus Launcher</button></div></div>`;
    return;
  }
  $('#view').innerHTML = `
    <div class="libhead"><h2>Bibliothek</h2>${libStatsHtml()}</div>
    <div class="toolbar">
      <input id="libq" class="search" placeholder="Modpacks durchsuchen" value="${esc(libQ)}">
      <div class="seg" id="libf">${[['all', 'Alle'], ['fav', 'Favoriten'], ['run', 'Läuft']].map(([k, n]) => `<button data-lf="${k}" class="${libFilter === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <select id="libsort" class="chip">${opts(LIBSORTS, libSort)}</select>
      <button class="chip btn" data-imp>Importieren</button>
      <button class="chip btn" data-impcode title="CurseForge-Profil-Code">Per Code</button>
      <button class="chip btn" data-implau title="Aus Prism, MultiMC, ATLauncher oder CurseForge">Aus Launcher</button>
      <button class="chip play" data-new>Neues Modpack</button>
    </div>
    <div class="grid stag" id="grid">${gridHtml()}</div>`;
  $('#libq').oninput = e => {
    libQ = e.target.value;
    $('#grid').innerHTML = gridHtml();
    syncPlay();
  };
  $('#libf').onclick = e => {
    const b = e.target.closest('[data-lf]');
    if (!b) return;
    libFilter = b.dataset.lf;
    localStorage.setItem('libFilter', libFilter);
    document.querySelectorAll('#libf button').forEach(x => x.classList.toggle('on', x === b));
    $('#grid').innerHTML = gridHtml();
    syncPlay();
  };
  $('#libsort').onchange = e => {
    libSort = e.target.value;
    localStorage.setItem('libSort', libSort);
    $('#grid').innerHTML = gridHtml();
    syncPlay();
  };
  syncPlay();
}

async function toggleFav(id) {
  const i = byId(id);
  if (!i) return;
  await api.updateInstance({ id, patch: { fav: !i.fav } });
  await refresh();
  if (view === 'library') {
    $('#grid').innerHTML = gridHtml();
    syncPlay();
  } else if (view === 'inst') renderInst();
}


function updatesHtml() {
  if (!updates.length) return '';
  return `<div class="panel pad"><div class="set"><div><h3>${updates.length} Update${updates.length > 1 ? 's' : ''} verfügbar</h3><p>${updates.map(u => esc(u.title)).join(', ')}</p></div>
    <div class="ctl"><button class="chip play sm" data-applyupd>Alle aktualisieren</button></div></div></div>`;
}

async function renderInst() {
  const i = byId(cur);
  if (!i) return go('home');
  const head = `
    <button class="back" data-go="home">‹ Zurück</button>
    <div class="hero">${tile(i, 'xl')}<div><h1>${esc(i.name)}</h1><p>${meta(i)} · ${ago(i.lastPlayed)}${i.playtime ? ' · ' + fmtTime(i.playtime) + ' Spielzeit' : ''}</p>${i.server ? '<div class="srvstat" id="srvstat"></div>' : ''}</div><div class="grow"></div>
      <button class="chip btn${i.fav ? ' fav-on' : ''}" data-fav="${esc(i.id)}" title="Als Favorit markieren">${ICON.star}Favorit</button>
      <button class="chip danger" data-kill="${esc(i.id)}" hidden title="Minecraft sofort beenden">Beenden</button>
      <button class="chip btn" data-restart="${esc(i.id)}" hidden title="Beenden und neu starten">Neustart</button>
      <button class="chip play" data-play="${esc(i.id)}">Spielen</button>
      ${isMh3(i) ? `<button class="chip btn" data-mh3update="${esc(i.id)}" title="Mods und FancyMenu von mods.lachscloud.de synchronisieren">MH3 updaten</button>` : ''}</div>
    <div class="toolbar" style="margin-top:18px"><div class="seg">
      <button class="${itab === 'content' ? 'on' : ''}" data-itab="content">Inhalt</button>
      <button class="${itab === 'worlds' ? 'on' : ''}" data-itab="worlds">Welten</button>
      <button class="${itab === 'shots' ? 'on' : ''}" data-itab="shots">Screenshots</button>
      <button class="${itab === 'logs' ? 'on' : ''}" data-itab="logs">Logs</button>
      <button class="${itab === 'settings' ? 'on' : ''}" data-itab="settings">Einstellungen</button></div></div>`;
  if (itab === 'worlds' || itab === 'shots') {
    const p = itab === 'worlds' ? renderWorldsTab(i, head) : renderShotsTab(i, head);
    return p.then(() => paintServer(i));
  }
  if (itab === 'logs') {
    $('#view').innerHTML = head + logsShellHtml();
    initLogs();
    paintServer(i);
    return syncPlay();
  }
  if (itab === 'settings') {
    const [s, sys] = await Promise.all([api.getSettings(), api.sysInfo()]);
    if (view !== 'inst' || cur !== i.id) return;
    const maxRam = clamp(Math.floor(sys.totalGB), 4, 64);
    const gram = clamp(+s.ram || 4, 1, maxRam);
    const useG = !+i.ram;
    const iram = clamp(+i.ram || gram, 1, maxRam);
    $('#view').innerHTML = head + `
      <div class="panel">
        <div class="set"><div><h3>Name</h3><p>Anzeigename des Modpacks</p></div>
          <div class="ctl"><input class="search" data-iset="name" value="${esc(i.name)}"></div></div>
        <div class="set"><div><h3>Cover</h3><p>Bild für Karte und Seitenleiste</p></div>
          <div class="ctl"><button class="chip btn sm" data-cover>Ändern</button>${i.coverUrl ? '<button class="chip btn sm" data-uncover>Entfernen</button>' : ''}</div></div>
        <div class="set"><div><h3>Arbeitsspeicher</h3><p id="iramtxt">${useG ? `Nutzt die globale Einstellung (${gram} GB)` : 'Eigener Wert für dieses Modpack'} · System: ${Math.round(sys.totalGB)} GB</p></div>
          <div class="ctl"><span class="swl">Global</span><label class="switch"><input type="checkbox" id="iramg"${useG ? ' checked' : ''}><i></i></label>
          <div id="iramw"${useG ? ' class="dis"' : ''}>${rangeHtml(`min="1" max="${maxRam}" step="0.5" value="${iram}" id="iram" data-iset="ram"${useG ? ' disabled' : ''}`, ' GB')}</div></div></div>
        <div class="set"><div><h3>JVM-Argumente</h3><p>Leer lassen für die globalen Argumente</p></div>
          <div class="ctl"><input class="search" data-iset="jvmArgs" placeholder="${esc(s.jvmArgs || '-XX:+UseG1GC')}" value="${esc(i.jvmArgs)}"></div></div>
        <div class="set"><div><h3>Java-Pfad</h3><p>Leer lassen für automatische Auswahl (passende Java-Version wird gefunden bzw. geladen)</p></div>
          <div class="ctl"><input class="search" data-iset="javaPath" placeholder="Automatisch" value="${esc(i.javaPath)}"></div></div>
        <div class="set"><div><h3>Direkt auf Server verbinden</h3><p>Beim Start sofort einem Server beitreten, z. B. play.example.net oder 127.0.0.1:25565</p></div>
          <div class="ctl"><input class="search" data-iset="server" placeholder="Kein Server" value="${esc(i.server)}" spellcheck="false" autocomplete="off"></div></div>
        ${winRowHtml(i, s)}
        <div id="sharebox"></div>
        <div class="set col"><div><h3>Notizen</h3><p>Eigene Notizen zu diesem Modpack, z. B. Seeds, Koordinaten oder Server-Infos</p></div>
          <textarea class="search notes" data-iset="notes" maxlength="4000" placeholder="Notizen…" spellcheck="false">${esc(i.notes || '')}</textarea></div>
        <div class="set"><div><h3>Spielzeit zurücksetzen</h3><p>Aktuell: ${i.playtime ? fmtTime(i.playtime) : 'noch keine'}</p></div>
          <div class="ctl"><button class="chip btn sm" data-statreset>Zurücksetzen</button></div></div>
        <div class="set"><div><h3>Modpack-Ordner</h3><p>Mods, Welten und Einstellungen dieses Modpacks</p></div>
          <div class="ctl"><button class="chip btn sm" data-instfolder>Öffnen</button><button class="chip btn sm" data-dup>Duplizieren</button><button class="chip btn sm" data-export>Exportieren</button></div></div>
        <div class="set"><div><h3>Desktop-Verknüpfung</h3><p>Startet dieses Modpack direkt per Doppelklick vom Desktop (Windows)</p></div>
          <div class="ctl"><button class="chip btn sm" data-wlnk="${esc(i.id)}">Erstellen</button></div></div>
        <div class="set"><div><h3>Modpack löschen</h3><p>Entfernt alle Dateien dieses Modpacks unwiderruflich</p></div>
          <div class="ctl"><button class="chip danger sm" data-del>Löschen</button></div></div>
      </div>
      <div id="snapbox"></div>`;
    paintSnaps();
    bindWin(i);
    paintShare(i);
    document.querySelectorAll('[data-iset]').forEach(el => {
      el.onchange = async () => {
        try {
          await api.updateInstance({ id: cur, patch: { [el.dataset.iset]: el.value } });
          await refresh();
          status('Gespeichert');
          if (el.dataset.iset === 'name') renderInst();
        } catch (e) {
          err(e);
        }
      };
    });
    const g = $('#iramg');
    if (g) g.onchange = async () => {
      const rng = $('#iram');
      try {
        await api.updateInstance({ id: cur, patch: { ram: g.checked ? '' : rng.value } });
        await refresh();
        status('Gespeichert');
      } catch (e) {
        err(e);
      }
      $('#iramw').classList.toggle('dis', g.checked);
      rng.disabled = g.checked;
      if (!$('#iramtxt')) return;
      $('#iramtxt').textContent = (g.checked ? `Nutzt die globale Einstellung (${gram} GB)` : 'Eigener Wert für dieses Modpack') + ` · System: ${Math.round(sys.totalGB)} GB`;
    };
    paintServer(i);
    return syncPlay();
  }
  modToolsReset();
  const r = await api.installed({ instId: cur, kind: ikind });
  if (view !== 'inst' || cur !== i.id) return;
  instItems = r.items;
  $('#view').innerHTML = head + `
    <div class="toolbar kinds"><div class="seg">${KINDS.map(([k, l]) => `<button class="${ikind === k ? 'on' : ''}" data-ikind="${k}">${l}</button>`).join('')}</div>
      <span class="grow"></span>
      ${ikind === 'mod' ? '<button class="chip btn sm" data-check>Updates prüfen</button>' : ''}
      ${modToolbarHtml()}
      <button class="chip play sm" data-add>Hinzufügen</button></div>
    <div class="toolbar">
      <input id="instq" class="search" placeholder="In ${esc(label(ikind))} suchen…" value="${esc(instQ)}" autocomplete="off" spellcheck="false">
      ${ikind === 'mod' ? `<div class="seg">${[['all', 'Alle'], ['on', 'Aktiv'], ['off', 'Deaktiviert']].map(([k, l]) => `<button class="${instFilter === k ? 'on' : ''}" data-ifilter="${k}">${l}</button>`).join('')}</div>` : ''}
      <select id="instsort" class="chip">${opts(INSTSORTS, instSort)}</select>
    </div>
    <div id="upd">${ikind === 'mod' ? updatesHtml() : ''}</div>
    <div id="deps">${ikind === 'mod' ? depsHtml() : ''}</div>
    <div id="selbar"></div>
    <p class="hint" id="instcount"></p>
    <div class="rows stag" id="instrows"></div>`;
  refreshInstRows();
  paintServer(i);
  if (ikind === 'mod' && CFG.autoUpd && !updates.length && autoChecked !== i.id) {
    autoChecked = i.id;
    api.checkUpdates(i.id).then(u => {
      if (view !== 'inst' || cur !== i.id || itab !== 'content' || ikind !== 'mod') return;
      updates = u;
      if ($('#upd')) $('#upd').innerHTML = updatesHtml();
      if (u.length) status(`${u.length} Updates verfügbar`);
    }).catch(() => {});
  }
  $('#instq').oninput = e => {
    instQ = e.target.value;
    refreshInstRows();
  };
  $('#instsort').onchange = e => {
    instSort = e.target.value;
    localStorage.setItem('instSort', instSort);
    refreshInstRows();
  };
  document.querySelectorAll('[data-ifilter]').forEach(b => {
    b.onclick = () => {
      instFilter = b.dataset.ifilter;
      document.querySelectorAll('[data-ifilter]').forEach(x => x.classList.toggle('on', x === b));
      refreshInstRows();
    };
  });
  syncPlay();
}

const fmtSize = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 0 ? Math.max(1, Math.round(n / 1024)) + ' KB' : '');
const INSTSORT = {
  name: (a, b) => a.title.localeCompare(b.title),
  new: (a, b) => (b.mtime || 0) - (a.mtime || 0),
  size: (a, b) => (b.size || 0) - (a.size || 0)
};

function instMatch(m) {
  if (instFilter === 'on' && m.disabled) return false;
  if (instFilter === 'off' && !m.disabled) return false;
  const q = instQ.trim().toLowerCase();
  return !q || `${m.title} ${m.file} ${m.description || ''}`.toLowerCase().includes(q);
}

function refreshInstRows() {
  const box = $('#instrows');
  if (!box) return;
  const l = instItems.filter(instMatch).sort(INSTSORT[instSort] || INSTSORT.name);
  const off = instItems.filter(m => m.disabled).length;
  $('#instcount').textContent = instItems.length ? `${l.length} von ${instItems.length}${off ? ` · ${off} deaktiviert` : ''}` : '';
  if (!instItems.length) {
    box.innerHTML = `<div class="empty">Noch keine Einträge in ${esc(label(ikind))}.</div>`;
    return paintSelBar();
  }
  paintSelBar();
  box.innerHTML = l.length ? l.map(m => `
      <div class="row-i${m.disabled ? ' off' : ''}${selMode ? ' selmode' : ''}${sel.has(itemKey(m)) ? ' picked' : ''}">${rowSelHtml(m)}${pic(m)}
        <div class="info"><h3>${esc(m.title)}${m.disabled ? ' <span class="tag">Deaktiviert</span>' : ''}${rowTagsHtml(m)}${m.size ? ` <span class="tag dim">${fmtSize(m.size)}</span>` : ''}</h3><p>${esc(m.description)}</p></div>
        <div class="btns">${rowPinHtml(m)}
          ${ikind === 'mod' ? `<button class="act sec" data-toggle="${esc(m.file)}" data-dir="${esc(m.dir)}">${m.disabled ? 'Aktivieren' : 'Deaktivieren'}</button>` : ''}
          <button class="act rm" data-rm="${esc(m.file)}" data-dir="${esc(m.dir)}">Entfernen</button>
        </div></div>`).join('') : '<div class="empty">Keine Treffer.</div>';
}

const DF = { cats: new Set(), loaders: new Set(), env: new Set(), vers: new Set(), more: {} };
const resetDF = () => {
  DF.cats.clear();
  DF.loaders.clear();
  DF.env.clear();
  DF.vers.clear();
  DF.more = {};
};
let dvList = null;
const DLOADERS = [['fabric', 'Fabric', '#dbb69b'], ['forge', 'Forge', '#959eef'], ['neoforge', 'NeoForge', '#f99e6b'], ['quilt', 'Quilt', '#c796f9']];
const DICON = {
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  dl: '<svg viewBox="0 0 24 24"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
  inst: '<svg viewBox="0 0 24 24"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg>',
  more: '<svg viewBox="0 0 12 8"><path d="M1 1l5 5 5-5"/></svg>'
};
const fmtDl = n => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n));
const dAgo = iso => {
  if (!iso) return '';
  const m = (Date.now() - new Date(iso).getTime()) / 6e4;
  if (m < 60) return `vor ${Math.max(1, Math.round(m))} Min`;
  const h = m / 60;
  if (h < 24) return h < 1.5 ? 'vor 1 Stunde' : `vor ${Math.round(h)} Stunden`;
  const d = Math.floor(h / 24);
  if (d < 31) return d === 1 ? 'vor 1 Tag' : `vor ${d} Tagen`;
  const mo = Math.floor(d / 30.4);
  if (mo < 12) return mo === 1 ? 'vor 1 Monat' : `vor ${mo} Monaten`;
  const y = Math.floor(d / 365);
  return y <= 1 ? 'vor 1 Jahr' : `vor ${y} Jahren`;
};

function filterHtml() {
  const chips = (key, list) => list.map(([v, l]) => `<button class="fc${DF[key].has(v) ? ' on' : ''}" data-fk="${key}" data-fv="${esc(v)}">${esc(l)}</button>`).join('');
  const more = (key, total, shown, step) => (total > step ? `<button class="fmore${DF.more[key] ? ' open' : ''}" data-fmore="${key}">${DICON.more}<span>${DF.more[key] ? 'Weniger anzeigen' : `${total - shown} weitere anzeigen`}</span></button>` : '');
  const grp = (title, body) => `<div class="fg"><h4>${title}</h4>${body}</div>`;
  const cats = catCache[dtype] || [];
  const catVis = DF.more.cats ? cats : cats.filter((c, i) => i < 6 || DF.cats.has(c));
  const vers = dvList || [];
  const verVis = DF.more.vers ? vers : vers.filter((v, i) => i < 9 || DF.vers.has(v));
  const packLike = dtype === 'mod' || dtype === 'modpack';
  const active = DF.cats.size + DF.loaders.size + DF.env.size + DF.vers.size;
  let h = `<div class="fhead"><span>Filter</span>${active ? '<button class="freset" data-freset>Zurücksetzen</button>' : ''}</div>`;
  if (cats.length) h += grp('Kategorien', `<div class="fgrid g2">${chips('cats', catVis.map(c => [c, cap(c)]))}</div>${more('cats', cats.length, catVis.length, 6)}`);
  if (packLike) {
    h += grp('Loader', `<div class="fgrid g2">${DLOADERS.map(([v, l, c]) => `<button class="fc${DF.loaders.has(v) ? ' on' : ''}" data-fk="loaders" data-fv="${v}"><i style="background:${c}"></i>${l}</button>`).join('')}</div>`);
    h += grp('Umgebung', `<div class="fgrid g2">${chips('env', [['client', 'Client'], ['server', 'Server']])}</div>`);
  }
  if (vers.length) h += grp('Spielversionen', `<div class="fgrid g3">${chips('vers', verVis.map(v => [v, v]))}</div>${more('vers', vers.length, verVis.length, 9)}`);
  if (dtype !== 'modpack') h += '<p class="fnote">Ohne Auswahl wird nach dem gewählten Modpack gefiltert.</p>';
  return h;
}

function paintFilters() {
  const el = $('#dside');
  if (el) el.innerHTML = filterHtml();
}

function dtoolHtml(worlds) {
  return `<div class="seg dseg">${TYPES.map(([k, l]) => `<button class="${dtype === k ? 'on' : ''}" data-dtype="${k}">${l}</button>`).join('')}</div>
          <div class="grow"></div>
          ${dtype !== 'modpack' && insts.length ? `<select id="target" class="chip">${insts.map(i => `<option value="${esc(i.id)}"${i.id === cur ? ' selected' : ''}>${esc(i.name)} (${meta(i)})</option>`).join('')}</select>` : ''}
          ${dtype === 'datapack' && worlds.length ? `<select id="world" class="chip">${opts(worlds.map(w => [w, w]), dworld)}</select>` : ''}`;
}

/* Entdecken: beim Wechsel von Typ/Ziel nur die betroffenen Teile austauschen statt die ganze Seite neu aufzubauen */
async function renderDiscover(soft) {
  const shell = soft && $('#view .dsc');
  if (shell) {
    const r = $('#results');
    if (r) r.classList.add('busy');
    const t = $('#dq');
    if (t) t.placeholder = `${(TYPES.find(x => x[0] === dtype) || [0, ''])[1]} auf Modrinth durchsuchen…`;
  }
  let worlds = [];
  if (dtype === 'datapack' && cur) {
    worlds = await api.worlds(cur);
    if (!worlds.includes(dworld)) dworld = worlds[0] || null;
  }
  await Promise.all([
    catCache[dtype] ? 0 : api.categories(dtype).then(c => { catCache[dtype] = c; }).catch(() => { catCache[dtype] = []; }),
    dvList ? 0 : api.gameVersions().then(v => { dvList = v; }).catch(() => { dvList = []; })
  ]);
  if (view !== 'discover') return;
  if (shell && $('#view .dsc') === shell) {
    if (detail) closeDetail();
    $('#dtool').innerHTML = dtoolHtml(worlds);
    $('#dhint').innerHTML = HINT[dtype] ? `<p class="hint">${HINT[dtype]}</p>` : '';
    paintFilters();
    bindDiscoverTool();
    return loadResults();
  }
  detail = null;
  $('#view').innerHTML = `
    <div class="dsc">
      <div class="dmain">
        <div class="dtool" id="dtool">${dtoolHtml(worlds)}</div>
        <div class="dbar">
          <label class="dsearch">${DICON.search}<input id="dq" placeholder="Auf Modrinth suchen…" value="${esc(dq)}" autocomplete="off" spellcheck="false"><i class="dqspin"></i></label>
          <select id="sort" class="chip">${opts(SORTS, dsort)}</select>
        </div>
        <div id="dhint">${HINT[dtype] ? `<p class="hint">${HINT[dtype]}</p>` : ''}</div>
        <div class="rows dlist stag-live" id="results"></div>
      </div>
      <aside class="dside" id="dside">${filterHtml()}</aside>
    </div>`;
  $('#dq').oninput = e => {
    dq = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(() => loadResults(), 260);
  };
  $('#dq').onkeydown = e => {
    if (e.key === 'Escape' && dq) {
      e.stopPropagation();
      e.target.value = dq = '';
      loadResults();
    } else if (e.key === 'Enter') {
      clearTimeout(timer);
      loadResults();
    }
  };
  $('#sort').onchange = e => {
    dsort = e.target.value;
    loadResults();
  };
  $('#dside').onclick = e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.fk) {
      const set = DF[t.dataset.fk];
      if (set.has(t.dataset.fv)) set.delete(t.dataset.fv);
      else set.add(t.dataset.fv);
      t.classList.toggle('on', set.has(t.dataset.fv));
      const head = $('#dside .fhead');
      const active = DF.cats.size + DF.loaders.size + DF.env.size + DF.vers.size;
      if (head && !!head.querySelector('.freset') !== !!active) paintFilters();
      clearTimeout(timer);
      timer = setTimeout(() => loadResults(), 140);
      return;
    }
    if (t.dataset.fmore) {
      DF.more[t.dataset.fmore] = !DF.more[t.dataset.fmore];
      return paintFilters();
    }
    if (t.dataset.freset !== undefined) {
      resetDF();
      paintFilters();
      loadResults();
    }
  };
  bindDiscoverTool();
  loadResults();
}

function bindDiscoverTool() {
  const t = $('#target');
  if (t) t.onchange = e => {
    cur = e.target.value;
    localStorage.setItem('inst', cur);
    renderDiscover(true);
  };
  const w = $('#world');
  if (w) w.onchange = e => {
    dworld = e.target.value;
    loadResults();
  };
}

function rowHtml(m, i) {
  const has = dtype !== 'modpack' && ids.has(m.id);
  const lds = (m.loaders || []).map(l => {
    const d = DLOADERS.find(x => x[0] === l);
    return d ? `<span class="ld"><i style="background:${d[2]}"></i>${d[1]}</span>` : '';
  }).join('');
  const cts = (m.cats || []).map(c => `<span class="ct">${esc(cap(c))}</span>`).join('');
  return `<div class="row-i dr${has ? ' has' : ''}"><div class="clk" data-detail="${i}">${pic(m)}
      <div class="info"><h3>${esc(m.title)}${has ? ' <span class="tag ok">Installiert</span>' : ''}</h3><p>${esc(m.description)}</p>
        <div class="dmeta">${m.author ? `<span class="au">${esc(m.author)}</span>` : ''}${lds}${cts}</div></div></div>
      <div class="dright">
        <div class="dstat"><span>${DICON.dl}${fmtDl(m.downloads)}</span>${m.updated ? `<span>${ICON2.clock}${dAgo(m.updated)}</span>` : ''}</div>
        <div class="btns"><button class="act sec" data-detail="${i}">${DICON.eye}Ansehen</button>
          <button class="act${has ? ' rm' : ''}" data-act="${i}">${has ? 'Entfernen' : `${DICON.inst}Installieren`}</button></div>
      </div></div>`;
}
const moreHtml = () => (results.length < total ? '<div class="more" id="dmore"><button class="chip btn" data-more>Mehr laden</button></div>' : '');
const skelRows = n => Array.from({ length: n }, () => '<div class="row-i dr skel"><div class="clk"><i class="sk-ico"></i><div class="info"><i class="sk-l" style="width:38%"></i><i class="sk-l"></i><i class="sk-l" style="width:26%"></i></div></div></div>').join('');

function resultsHtml() {
  if (dtype !== 'modpack' && !cur) return '<div class="empty">Erstelle zuerst ein Modpack.<button class="chip play" data-new>Neues Modpack</button></div>';
  if (dtype === 'datapack' && !dworld) return '<div class="empty">Keine Welt gefunden. Starte das Modpack und erstelle zuerst eine Welt.</div>';
  if (!results.length) return '<div class="empty">Nichts gefunden.</div>';
  return results.map(rowHtml).join('') + moreHtml();
}

/* Endlos-Scrollen: kurz vor dem Listenende automatisch nachladen */
let moreObs = null;
function observeMore() {
  if (moreObs) moreObs.disconnect();
  const el = $('#dmore');
  if (!el || !window.IntersectionObserver) return;
  moreObs = new IntersectionObserver(en => {
    if (en.some(x => x.isIntersecting) && !detail && !loadingMore) loadResults(true);
  }, { root: $('#view'), rootMargin: '0px 0px 600px 0px' });
  moreObs.observe(el);
}
let loadingMore = false;

async function loadResults(append) {
  const box = $('#results');
  if (!box) return;
  const my = ++reqId;
  if ((dtype !== 'modpack' && !cur) || (dtype === 'datapack' && !dworld)) {
    results = [];
    box.classList.remove('busy');
    box.innerHTML = resultsHtml();
    return;
  }
  const sb = $('#view .dsearch');
  if (append) {
    if (loadingMore) return;
    loadingMore = true;
    const mb = $('#dmore');
    if (mb) mb.innerHTML = '<i class="spinner"></i>';
  } else {
    /* Alte Treffer bleiben gedimmt stehen, bis die neuen da sind – kein Springen/Flackern */
    if (!box.querySelector('.dr:not(.skel)')) {
      box.classList.add('static');
      box.innerHTML = skelRows(8);
    } else box.classList.add('busy');
    if (sb) sb.classList.add('loading');
  }
  try {
    const inst = dtype === 'modpack' ? { ids: [] } : await api.installed({ instId: cur, kind: dtype, world: dworld });
    const r = await api.search({ query: dq, type: dtype, instId: cur, sort: dsort, categories: [...DF.cats], loaders: [...DF.loaders], env: [...DF.env], versions: [...DF.vers], offset: append ? results.length : 0 });
    if (my !== reqId || !$('#results')) return;
    ids = new Set(inst.ids);
    total = r.total;
    if (append) {
      const from = results.length;
      results = results.concat(r.items);
      const mb = $('#dmore');
      const html = r.items.map((m, k) => rowHtml(m, from + k)).join('') + moreHtml();
      if (mb) mb.remove();
      box.classList.add('static');
      box.insertAdjacentHTML('beforeend', `<div class="dpage">${html}</div>`);
      const pg = box.lastElementChild;
      pg.replaceWith(...pg.childNodes);
      box.querySelectorAll('.dr').forEach((el, k) => k >= from && el.classList.add('fresh'));
    } else {
      results = r.items;
      box.classList.remove('static', 'busy');
      box.innerHTML = resultsHtml();
      const v = $('#view');
      const top = box.getBoundingClientRect().top - v.getBoundingClientRect().top + v.scrollTop - 140;
      if (v.scrollTop > top + 140) v.scrollTo({ top: Math.max(0, top), behavior: CFG.anim ? 'smooth' : 'auto' });
    }
    observeMore();
    const q = $('#dq');
    if (q) q.placeholder = `${total.toLocaleString('de-DE')} ${(TYPES.find(x => x[0] === dtype) || [0, ''])[1]} auf Modrinth durchsuchen…`;
  } catch {
    if (my === reqId && $('#results')) {
      $('#results').classList.remove('busy');
      if (!append) $('#results').innerHTML = '<p class="empty">Modrinth nicht erreichbar.</p>';
      else if ($('#dmore')) $('#dmore').innerHTML = '<button class="chip btn" data-more>Erneut versuchen</button>';
    }
  } finally {
    if (append) loadingMore = false;
    if (my === reqId && sb) sb.classList.remove('loading');
  }
}

async function installResult(m, versionId) {
  if (dtype === 'modpack') {
    status('Installiere Modpack…');
    const inst = await api.installPack({ id: m.id, icon: m.icon, versionId });
    await refresh();
    status(inst.name + ' installiert');
    closeDetail();
    return go('inst', inst.id);
  }
  status('Installiere ' + m.title);
  const deps = await api.install({ mod: m, instId: cur, kind: dtype, world: dworld, versionId });
  ids.add(m.id);
  status(m.title + ' installiert' + (deps ? ` (+${deps} Abhängigkeit${deps > 1 ? 'en' : ''})` : ''));
}

async function act(i, btn) {
  const m = results[i];
  btn.disabled = true;
  try {
    if (dtype !== 'modpack' && ids.has(m.id)) {
      await api.remove({ instId: cur, projectId: m.id, kind: dtype, world: dworld });
      ids.delete(m.id);
      status(m.title + ' entfernt');
    } else await installResult(m);
  } catch (e) {
    err(e);
  }
  const row = btn.closest('.dr');
  if (row && row.isConnected) {
    const tmp = document.createElement('div');
    tmp.innerHTML = rowHtml(m, i);
    const n = tmp.firstElementChild;
    n.classList.add('flash');
    row.replaceWith(n);
  } else reflowResults();
}

function reflowResults() {
  const b = $('#results');
  if (!b) return;
  b.classList.add('static');
  b.innerHTML = resultsHtml();
  observeMore();
}

const FLAG = {it: '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect width="10" height="20" fill="#009246"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#ce2b37"/></svg>',pt: '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#da291c"/><rect width="12" height="20" fill="#046a38"/><circle cx="12" cy="10" r="4" fill="#ffcd00"/></svg>',pl: '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="10" fill="#fff"/><rect y="10" width="30" height="10" fill="#dc143c"/></svg>',tr: '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#e30a17"/><circle cx="11" cy="10" r="5" fill="#fff"/><circle cx="12.3" cy="10" r="4" fill="#e30a17"/><path d="M15.5 10l4.6-1.500-2.800 3.900v-4.800l2.800 3.900z" fill="#fff"/></svg>',en: '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#012169"/><path d="M0 0l30 20M30 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0l30 20M30 0L0 20" stroke="#c8102e" stroke-width="1.5"/><path d="M15 0v20M0 10h30" stroke="#fff" stroke-width="6.5"/><path d="M15 0v20M0 10h30" stroke="#c8102e" stroke-width="4"/></svg>',de: '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect y="0.00" width="30" height="6.7" fill="#000"/><rect y="6.67" width="30" height="6.7" fill="#d00"/><rect y="13.33" width="30" height="6.7" fill="#ffce00"/></svg>',es: '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#aa151b"/><rect y="5" width="30" height="10" fill="#f1bf00"/></svg>',fr: '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect x="0.00" width="10" height="20" fill="#002654"/><rect x="10.00" width="10" height="20" fill="#fff"/><rect x="20.00" width="10" height="20" fill="#ce1126"/></svg>'};
async function renderSettings() {
  const [s, folder, sys, logoUrl] = await Promise.all([api.getSettings(), api.getFolder(), api.sysInfo(), api.getLogo()]);
  if (!inSettings()) return;
  const root = setRoot();
  const keep = root.scrollTop;
  const maxRam = clamp(Math.floor(sys.totalGB), 4, 64);
  const ram = clamp(+s.ram || 4, 1, maxRam);
  const sw = (k, on) => `<label class="switch"><input type="checkbox" data-set="${k}"${on ? ' checked' : ''}><i></i></label>`;
  const uiv = ['v2', 'v3', 'v4', 'v5'].includes(s.ui) ? s.ui : 'v1';
  const uiCard = (v, t, d) => `<button class="uicard${uiv === v ? ' on' : ''}" data-uiset="${v}" aria-pressed="${uiv === v}">
      <span class="uiprev ${v}"><i></i><b></b><em></em><u></u></span><span class="uit"><b>${t}</b><small>${d}</small></span></button>`;
  root.innerHTML = `
    <div class="sethead">${spanel ? `<span class="spico">${ICON.gear}</span>` : ''}<h2>Einstellungen</h2>${spanel ? '<button class="win spx" data-spclose title="Schließen (Esc)"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' : ''}<nav class="setnav" id="setnav"></nav></div>
    <h2 id="set-design">Design</h2>
    <div class="panel">
      <div class="set col"><div><h3>Oberfläche</h3><p>V2 ist ein moderner Launcher-Look mit Hero-Bild und Navigation oben. V3 ist ein dunkler Pixel-Look wie LabyMod/NoRisk mit Seitenleiste, Skin-Bühne, Quick Play und Freundesliste. V4 ist V2 im Liquid-Glass-Stil: lichtbrechendes Glas, Glanzkanten und weiche Federbewegungen</p></div>
        <div class="uicards">${uiCard('v1', 'V1 · Klassisch', 'Leuchtend, verspielt, Saphir-Look')}${uiCard('v2', 'V2 · Modern', 'Hero-Bild, Glas-Panels, Navigation oben')}${uiCard('v3', 'V3 · Laby/NoRisk', 'Pixel-Look, Skin-Bühne, Quick Play, Freunde')}${uiCard('v4', 'V4 · Liquid Glass', 'Lichtbrechendes Glas, Glanzkanten, Federbewegung')}${uiCard('v5', 'V5 · Kristall', 'Ruhig und dunkel, Icon-Leiste, Kontobereich rechts')}</div></div>
        <div class="set col"><div><h3>Schriftart</h3></div><div class="ctl">${FONTS.map(([v, t, f]) => `<button type="button" class="chip btn sm fontbtn${(s.font || 'auto') === v ? ' on' : ''}" data-font="${v}" style='font-family:${f || 'inherit'}'>${t}</button>`).join('')}</div></div>
        <div class="set col"><div><h3>Sprache</h3><p>Sprache der Oberfläche</p></div><div class="ctl">${[['en', 'English'], ['de', 'Deutsch'], ['es', 'Español'], ['fr', 'Français'], ['it', 'Italiano'], ['pt', 'Português'], ['pl', 'Polski'], ['tr', 'Türkçe']].map(([v, t]) => `<button type="button" class="chip btn sm langbtn${(s.lang || 'en') === v ? ' on' : ''}" data-lang="${v}">${FLAG[v]}<span>${t}</span></button>`).join('')}</div></div>
      <div class="set"><div><h3>Soundpaket</h3><p>V2 nutzt kurze, trockene Taps und Marimba-Töne, V3 weiche 8-Bit-Pixel-Blips, V4 gläserne Tinks mit leichtem Hall</p></div>
        <div class="ctl"><select class="chip" data-set="soundPack">${opts([['auto', 'Passend zum Design'], ['v1', 'V1 · Klassisch'], ['v2', 'V2 · Modern'], ['v3', 'V3 · Pixel'], ['v4', 'V4 · Glass']], s.soundPack || 'auto')}</select><button class="chip btn sm" data-sfxtest>Probehören</button></div></div>
      <div class="set"><div><h3>Hover-Sounds</h3><p>Kaum hörbares Glas-Tippen beim Überfahren von Knöpfen und Karten (nur Soundpaket V4)</p></div><div class="ctl">${sw('hoverSound', s.hoverSound !== false)}</div></div>
    </div>
    ${appearanceHtml(s)}
    <h2 id="set-game">Spiel</h2>
    <div class="panel">
      <div class="set"><div><h3>Konto</h3><p>${account ? 'Angemeldet als ' + esc(account) + ' (bleibt gespeichert)' : 'Nicht angemeldet'}</p></div>
        <div class="ctl">${account ? '<button class="chip btn sm" data-logout>Abmelden</button>' : '<button class="chip play sm" data-login>Anmelden</button>'}</div></div>
      <div class="set"><div><h3>Arbeitsspeicher</h3><p>Maximaler RAM für Minecraft · dein System hat ${Math.round(sys.totalGB)} GB</p></div>
        <div class="ctl">${rangeHtml(`min="1" max="${maxRam}" step="0.5" value="${ram}" data-set="ram"`, ' GB')}</div></div>
      <div class="set"><div><h3>Java automatisch verwalten</h3><p>Lädt bei Bedarf die passende Java-Version für jedes Modpack herunter (empfohlen)</p></div><div class="ctl">${sw('javaAuto', s.javaAuto !== false)}</div></div>
      <div class="set"><div><h3>Eigener Java-Pfad</h3><p>Optional: wird genutzt, wenn die Version zum Modpack passt</p></div>
        <div class="ctl"><input class="search" data-set="javaPath" placeholder="java" value="${esc(s.javaPath)}"></div></div>
      <div class="set"><div><h3>Fenstergröße</h3><p>Auflösung beim Start</p></div>
        <div class="ctl"><input class="search num" type="number" data-set="width" value="${esc(s.width)}"><input class="search num" type="number" data-set="height" value="${esc(s.height)}">
        <label class="chk"><input type="checkbox" data-set="fullscreen"${s.fullscreen ? ' checked' : ''}> Vollbild</label></div></div>
      <div class="set"><div><h3>JVM-Argumente</h3><p>Zusätzliche Java-Argumente, durch Leerzeichen getrennt</p></div>
        <div class="ctl"><input class="search" data-set="jvmArgs" placeholder="-XX:+UseG1GC" value="${esc(s.jvmArgs)}"></div></div>
      <div class="set"><div><h3>Spielordner</h3><p class="path">${esc(folder)}</p></div>
        <div class="ctl"><button class="chip btn sm" data-folder>Öffnen</button><button class="chip btn sm" data-move>Verschieben</button></div></div>
    </div>
    <h2 id="set-behave">Verhalten</h2>
    <div class="panel">
      <div class="set"><div><h3>Launcher beim Spielstart minimieren</h3><p>Nach dem Beenden von Minecraft wird das Fenster wieder angezeigt</p></div><div class="ctl">${sw('minimize', !!s.minimize)}</div></div>
      <div class="set"><div><h3>Desktop-Benachrichtigungen</h3><p>Meldung, wenn Minecraft abstürzt oder beendet wird, während der Launcher im Hintergrund ist</p></div><div class="ctl">${sw('notify', s.notify !== false)}</div></div>
      <div class="set"><div><h3>Vor dem Schließen fragen</h3><p>Warnt, wenn du den Launcher schließt, während Minecraft noch läuft</p></div><div class="ctl">${sw('confirmQuit', s.confirmQuit !== false)}</div></div>
      <div class="set"><div><h3>Fenstergröße merken</h3><p>Größe und Position des Launchers beim nächsten Start wiederherstellen</p></div><div class="ctl">${sw('rememberWin', s.rememberWin !== false)}</div></div>
      <div class="set"><div><h3>Pausen-Erinnerung</h3><p>Erinnert dich per Benachrichtigung an eine Pause, wenn du länger am Stück spielst</p></div>
        <div class="ctl"><select class="chip" data-set="breakMin">${opts([['0', 'Aus'], ['30', 'Alle 30 Min'], ['45', 'Alle 45 Min'], ['60', 'Jede Stunde'], ['90', 'Alle 90 Min'], ['120', 'Alle 2 Std']], String(+s.breakMin || 0))}</select></div></div>
      <div class="set"><div><h3>Mod-Updates automatisch suchen</h3><p>Beim Öffnen eines Modpacks im Hintergrund nach neuen Mod-Versionen suchen</p></div><div class="ctl">${sw('autoUpdates', !!s.autoUpdates)}</div></div>
      <div class="set"><div><h3>Spiel-Einstellungen zurücksetzen</h3><p>RAM, Java-Pfad, Fenstergröße und JVM-Argumente auf Standard</p></div><div class="ctl"><button class="chip btn sm" id="resetgame">Zurücksetzen</button></div></div>
    </div>
    <h2 id="set-logs">Logs</h2>
    <div class="panel">
      <div class="set"><div><h3>Log-Fenster beim Spielstart öffnen</h3><p>Öffnet die Live-Logs automatisch in einem eigenen Fenster</p></div><div class="ctl">${sw('logAuto', !!s.logAuto)}</div></div>
      <div class="set"><div><h3>Log-Fenster im Vordergrund</h3><p>Das Log-Fenster bleibt über anderen Fenstern, auch über Minecraft im Fenstermodus</p></div><div class="ctl">${sw('logTop', !!s.logTop)}</div></div>
      <div class="set"><div><h3>Zeilen umbrechen</h3><p>Lange Log-Zeilen im Log-Fenster umbrechen statt horizontal zu scrollen</p></div><div class="ctl">${sw('logWrap', !!s.logWrap)}</div></div>
      <div class="set"><div><h3>Schriftgröße</h3><p>Schriftgröße im Log-Fenster</p></div><div class="ctl">${rangeHtml(`min="10" max="18" step="1" value="${+s.logFont || 12}" data-set="logFont"`, ' px')}</div></div>
    </div>
    <h2 id="set-worlds">Welten &amp; Backups</h2>
    <div class="panel">
      <div class="set"><div><h3>Automatisches Backup</h3><p>Nach jeder Spielsitzung werden alle Welten gesichert, die du gespielt hast</p></div><div class="ctl">${sw('autoBackup', !!s.autoBackup)}</div></div>
      <div class="set"><div><h3>Automatische Backups behalten</h3><p>Pro Welt, ältere automatische Backups werden gelöscht. Manuelle Backups bleiben immer erhalten</p></div><div class="ctl">${rangeHtml(`min="1" max="30" step="1" value="${+s.backupKeep || 5}" data-set="backupKeep"`, '')}</div></div>
      <div class="set"><div><h3>Sicherungspunkt vor Mod-Updates</h3><p>Sichert Mods und Konfiguration automatisch, bevor Updates installiert werden</p></div><div class="ctl">${sw('snapAuto', s.snapAuto !== false)}</div></div>
      <div class="set"><div><h3>Automatische Sicherungspunkte behalten</h3><p>Pro Modpack, ältere automatische Sicherungspunkte werden gelöscht</p></div><div class="ctl">${rangeHtml(`min="1" max="20" step="1" value="${+s.snapKeep || 5}" data-set="snapKeep"`, '')}</div></div>
      <div class="set"><div><h3>Server-Status anzeigen</h3><p>Zeigt bei Modpacks mit eingetragenem Server, ob er online ist, wie viele Spieler da sind und den Ping</p></div><div class="ctl">${sw('srvStatus', s.srvStatus !== false)}</div></div>
    </div>
    <h2 id="set-perf">Leistung &amp; Animationen</h2>
    <div class="panel">
      <div class="set"><div><h3>Animationen</h3><p>Übergänge, Einblendungen und Bewegung in der Oberfläche</p></div><div class="ctl">${sw('anim', s.anim !== false)}</div></div>
      <div class="set"><div><h3>Hintergrund-Effekte</h3><p>Sanft bewegter Leuchtverlauf hinter der Oberfläche</p></div><div class="ctl">${sw('fx', s.fx !== false)}</div></div>
      <div class="set"><div><h3>Hardwarebeschleunigung</h3><p>Grafikkarte für die Oberfläche nutzen. Ausschalten kann bei Grafikfehlern helfen (Neustart nötig)</p></div><div class="ctl">${sw('hwAccel', s.hwAccel !== false)}</div></div>
      <div class="set"><div><h3>Skin automatisch drehen</h3><p>Der 3D-Skin auf dem Startscreen dreht sich langsam</p></div><div class="ctl">${sw('spin', !!s.spin)}</div></div>
    </div>
    <h2 id="set-sound">Sound</h2>
    <div class="panel">
      <div class="set"><div><h3>Klick-Sounds</h3><p>Weiche Töne bei Klicks, Menüs, Schaltern und Benachrichtigungen</p></div><div class="ctl">${sw('sound', s.sound !== false)}</div></div>
      <div class="set"><div><h3>Lautstärke</h3><p>Lautstärke der Oberflächen-Sounds</p></div><div class="ctl">${rangeHtml(`min="0" max="100" step="5" value="${s.soundVol == null ? 50 : +s.soundVol}" data-set="soundVol"`, ' %')}</div></div>
    </div>
    <h2 id="set-logo">App-Logo</h2>
    <div class="panel">
      <div class="set"><div><h3>Eigenes Logo</h3><p>Fenster- und Taskleisten-Symbol sowie Kopfleiste (PNG, JPG, WebP, GIF oder ICO)</p></div>
        <div class="ctl">${logoUrl ? `<img class="logoprev" src="${esc(logoUrl)}" alt="">` : ''}<button class="chip btn sm" data-logopick>Logo wählen</button>${logoUrl ? '<button class="chip btn sm" data-logoclear>Entfernen</button>' : ''}</div></div>
    </div>
    <h2 id="set-discord">Discord</h2>
    <div class="panel">
      <div class="set"><div><h3>Aktivieren</h3><p>Zeigt in Discord, dass du SaphirMod nutzt oder Minecraft spielst</p></div><div class="ctl">${sw('discord', !!s.discord)}</div></div>
      <div class="set"><div><h3>Application-ID</h3><p>Im Discord Developer Portal eine Anwendung anlegen (ihr Name steht später bei „Spielt …“) und die ID hier einfügen</p></div>
        <div class="ctl"><input class="search" data-set="discordId" placeholder="123456789012345678" maxlength="22" value="${esc(s.discordId)}"><button class="chip btn sm" data-url="https://discord.com/developers/applications">Portal</button></div></div>
      <div class="set"><div><h3>Modpack-Name anzeigen</h3><p>Aus: Discord zeigt nur „Spielt Minecraft“</p></div><div class="ctl">${sw('discordPack', s.discordPack !== false)}</div></div>
      <div class="set"><div><h3>Bild-Schlüssel</h3><p>Name des Bildes unter „Rich Presence › Art Assets“ in deiner Discord-Anwendung</p></div>
        <div class="ctl"><input class="search" data-set="discordImage" placeholder="logo" value="${esc(s.discordImage)}"></div></div>
      <div class="set"><div><h3>Status</h3><p id="dstat" class="dstat">Prüfe…</p></div><div class="ctl"><button class="chip btn sm" data-dconnect>Verbinden</button></div></div>
    </div>
    <h2 id="set-hooks">Start-Hooks</h2>
    <div class="panel">
      ${[['preHook', 'Hook vor dem Start', 'Läuft vor Minecraft. Bei einem Fehler wird nicht gestartet'], ['wrapperHook', 'Wrapper-Hook', 'Programm, das Minecraft startet. Es bekommt die Java-Zeile als Argumente'], ['postHook', 'Hook nach dem Beenden', 'Läuft, nachdem Minecraft geschlossen wurde']].map(([k, t, d]) => `<div class="set col"><div><h3>${t}</h3><p>${d}</p></div><input class="search hookin" data-set="${k}" value="${esc(s[k])}" spellcheck="false" autocomplete="off"></div>`).join('')}
      <div class="set col"><div><h3>Variablen</h3><p>Hooks laufen im Arbeitsverzeichnis der Instanz.</p></div><div class="hookvars">${[['NAME', 'Name der Instanz'], ['ID', 'Name des Instanzordners'], ['DIR', 'Absoluter Pfad zum Instanzordner'], ['MC_DIR', 'Alias für $INST_DIR'], ['JAVA', 'Pfad zur Java-Binärdatei'], ['JAVA_ARGS', 'JVM-Argumente des Spiels']].map(([v, d]) => `<code>$INST_${v}</code><span>${d}</span>`).join('')}</div></div>
    </div>
    <h2 id="set-res">Ressourcen</h2>
    <div class="panel">
      <div class="set col"><div><h3>Speicher</h3><p id="res-total">Wird berechnet…</p></div><div class="resbar" id="res-bar"></div><div class="reskey" id="res-key"></div>
        <div><button class="chip btn sm" id="res-clean">Temporäre Dateien löschen</button></div></div>
      <div class="set col"><div><h3>Spielordner</h3><p>${esc(folder)}</p></div><div class="ctl"><button class="chip btn sm" id="res-open">Im Explorer öffnen</button><button class="chip btn sm" id="res-move">Verzeichnis ändern</button></div></div>
      <div class="set"><div><h3>Gleichzeitige Downloads</h3><p>Gilt für Spieldateien beim Start. Bei instabiler Verbindung senken</p></div><div class="ctl"><input type="range" min="1" max="10" data-set="maxDownloads" value="${s.maxDownloads || 2}" oninput="this.nextElementSibling.value=this.value"><output>${s.maxDownloads || 2}</output></div></div>
    </div>
    <h2 id="set-cf">CurseForge</h2>
    <div class="panel">
      <div class="set"><div><h3>API-Key</h3><p>Nötig zum Importieren von CurseForge-Modpacks. Kostenlos im CurseForge-Developer-Portal erstellen.</p></div>
        <div class="ctl"><input class="search" type="password" data-set="cfKey" placeholder="$2a$10$…" value="${esc(s.cfKey)}" autocomplete="off" spellcheck="false"><button class="chip btn sm" data-cftest>Testen</button><button class="chip btn sm" data-url="https://console.curseforge.com/">Portal</button></div></div>
    </div>
    <h2 id="set-mcp">KI (MCP)</h2>
    <div class="panel">
      <div class="set"><div><h3>KI-Programme</h3><p>Verbundene KI-Programme können deine Modpacks ansehen, Mods installieren, Logs lesen und das Spiel starten</p></div></div>
      <div id="mcp-list"><div class="set"><div><p class="dstat">Prüfe…</p></div></div></div>
      <div class="set"><div><h3>Anderes Programm</h3><p>Konfiguration kopieren und im MCP-fähigen Programm einfügen</p></div><div class="ctl"><button class="chip btn sm" id="mcp-copy">Kopieren</button></div></div>
    </div>
`;
  if (spanel) root.scrollTop = keep;
  api.discordStatus().then(showDiscord);
  bindAppearance(s);
  bindSetNav();
  bindResources();
  bindMcp();
  document.querySelectorAll('[data-uiset]').forEach(b => {
    b.onclick = async () => {
      const was = isV2();
      const n = await api.setSettings({ ui: b.dataset.uiset });
      applyUi(n);
      if (was !== isV2()) designSwitched();
      document.querySelectorAll('[data-uiset]').forEach(x => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', x === b);
      });
      sfx('ok');
      status(n.ui === 'v5' ? 'Design V5 · Kristall aktiv' : n.ui === 'v4' ? 'Design V4 · Liquid Glass aktiv' : n.ui === 'v3' ? 'Design V3 aktiv' : n.ui === 'v2' ? 'Design V2 aktiv' : 'Klassisches Design aktiv');
      if (was !== isV2()) return;
    };
  });
  const st = document.querySelector('[data-sfxtest]');
  if (st) st.onclick = () => ['nav', 'tab', 'on', 'ok'].forEach((k, i) => setTimeout(() => sfx(k), 120 + i * 260));
  $('#resetgame').onclick = async () => {
    if (!(await ask('Einstellungen zurücksetzen', 'RAM, Java-Pfad, Fenstergröße und JVM-Argumente werden auf Standard gesetzt.', 'Zurücksetzen'))) return;
    await api.setSettings({ ram: 4, javaPath: '', javaAuto: true, width: 854, height: 480, fullscreen: false, jvmArgs: '' });
    toast('Zurückgesetzt', 'ok');
    renderSettings();
  };
  const cfBtn = document.querySelector('[data-cftest]');
  if (cfBtn) cfBtn.onclick = async () => {
    const inp = document.querySelector('[data-set="cfKey"]');
    try {
      await api.setSettings({ cfKey: inp.value });
      await api.cfTest();
      toast('CurseForge-Key ist gültig', 'ok');
    } catch (e) {
      toast(String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error', 6000);
    }
  };
  document.querySelectorAll('[data-set]').forEach(el => {
    if (el.dataset.set === 'cfKey') el.oninput = () => api.setSettings({ cfKey: el.value });
    el.onchange = async () => {
      const k = el.dataset.set;
      const v = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? +el.value : el.value;
      const n = await api.setSettings({ [k]: v });
      if (['anim', 'fx', 'spin', 'sound', 'soundVol', 'ui', 'soundPack', 'hoverSound', 'autoUpdates', 'autoBackup', 'srvStatus', 'snapAuto'].includes(k)) applyUi(n);
      if (k === 'hwAccel') toast('Wird nach dem Neustart des Launchers wirksam', 'info');
      if (k.startsWith('discord')) setTimeout(() => api.discordStatus().then(showDiscord), 1800);
      status('Gespeichert');
    };
  });
}

async function bindMcp() {
  const list = $('#mcp-list');
  const text = { connected: 'Verbunden', outdated: 'Verbindung veraltet, bitte neu verbinden', none: 'Nicht verbunden', missing: 'Nicht gefunden. Installieren und einmal starten' };
  const show = clients => {
    list.innerHTML = clients.map(c => `<div class="set"><div><h3>${esc(c.name)}</h3><p class="dstat">${text[c.status]}</p></div><div class="ctl">${
      c.status === 'none' || c.status === 'outdated' ? `<button class="chip btn sm" data-mcp="${c.id}" data-on="1">Verbinden</button>` : ''}${
      c.status === 'connected' || c.status === 'outdated' ? `<button class="chip btn sm" data-mcp="${c.id}">Trennen</button>` : ''}</div></div>`).join('');
  };
  list.onclick = async e => {
    const b = e.target.closest('[data-mcp]');
    if (!b) return;
    const on = b.dataset.on === '1';
    list.querySelectorAll('button').forEach(x => { x.disabled = true; });
    try {
      show(await (on ? api.mcpConnect : api.mcpDisconnect)(b.dataset.mcp));
      toast(on ? 'Verbunden. Das KI-Programm jetzt komplett neu starten' : 'Getrennt. Das KI-Programm jetzt komplett neu starten', 'ok', 6000);
    } catch (err) {
      toast(cleanMsg(err), 'error', 6000);
      list.querySelectorAll('button').forEach(x => { x.disabled = false; });
    }
  };
  $('#mcp-copy').onclick = () => api.mcpCopy().then(() => toast('Konfiguration kopiert', 'ok'), e => toast(cleanMsg(e), 'error', 6000));
  show(await api.mcpStatus());
}

async function bindResources() {
  const fail = e => toast(cleanMsg(e), 'error', 6000);
  $('#res-open').onclick = async () => api.openFolder().catch(fail);
  $('#res-move').onclick = async () => {
    try { if (await api.moveFolder()) renderSettings(); } catch (e) { fail(e); }
  };
  const btn = $('#res-clean');
  btn.onclick = async () => {
    if (!(await ask('Temporäre Dateien löschen', 'Logs, Crash-Reports und Zwischenspeicher aller Instanzen werden entfernt.', 'Löschen'))) return;
    try { await api.storageClean(); toast('Aufgeräumt', 'ok'); renderSettings(); } catch (e) { fail(e); }
  };
  const d = await api.storageInfo();
  if (!d || !$('#res-bar')) return;
  const fmt = b => (b / 1073741824).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' GiB';
  const parts = [['Instanzen', d.inst, 'var(--acc)'], ['Spieldateien', d.game, '#b18cff'], ['Backups', d.back, '#8b95ad']];
  const sum = parts.reduce((a, p) => a + p[1], 0);
  $('#res-total').textContent = fmt(sum);
  $('#res-bar').innerHTML = parts.map(p => `<i style="width:${sum ? (p[1] / sum) * 100 : 0}%;background:${p[2]}"></i>`).join('');
  $('#res-key').innerHTML = parts.map(p => `<span><i style="background:${p[2]}"></i><span>${p[0]}</span> <b>${fmt(p[1])}</b></span>`).join('');
}

/* Sprungleiste der Einstellungen: Abschnitte aus den Überschriften, aktiver Abschnitt folgt dem Scrollen */
function bindSetNav() {
  const nav = $('#setnav'), box = setRoot();
  if (!nav) return;
  const heads = [...box.querySelectorAll('h2[id^="set-"]')];
  nav.innerHTML = heads.map(h => `<button data-jump="${h.id}">${h.textContent.replace(/&/g, '&amp;')}</button>`).join('');
  nav.onclick = e => {
    const b = e.target.closest('[data-jump]');
    if (!b) return;
    const h = document.getElementById(b.dataset.jump);
    box.scrollTo({ top: h.offsetTop - nav.parentElement.offsetHeight - 8, behavior: CFG.anim ? 'smooth' : 'auto' });
  };
  let raf = 0;
  const spy = () => {
    raf = 0;
    if (!nav.isConnected) return box.removeEventListener('scroll', onScroll);
    const y = box.scrollTop + nav.parentElement.offsetHeight + 24;
    let on = heads[0];
    for (const h of heads) if (h.offsetTop <= y) on = h;
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - 4) on = heads[heads.length - 1];
    nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.jump === on.id));
  };
  const onScroll = () => { if (!raf) raf = requestAnimationFrame(spy); };
  box.addEventListener('scroll', onScroll, { passive: true });
  spy();
}

/* ───────── V2: Einstellungs-Panel ───────── */
function openSetPanel() {
  if (spanel) return;
  spanel = true;
  showEl($('#setscrim'));
  showEl($('#setpanel'));
  $('#setbody').scrollTop = 0;
  renderSide();
  renderSettings();
}
function closeSetPanel(silent) {
  if (!spanel) return;
  spanel = false;
  if (silent) {
    $('#setpanel').classList.add('hide');
    $('#setscrim').classList.add('hide');
  } else {
    hideEl($('#setpanel'));
    $('#setscrim').classList.add('hide');
  }
  renderSide();
}
/* Beim Umschalten des Designs die Einstellungen an der passenden Stelle weiterzeigen */
function designSwitched() {
  if (isV2()) {
    if (view === 'settings') {
      view = hist.length > 1 && hi > 0 ? hist[hi - 1].split('|')[0] : 'home';
      if (view === 'settings' || view === 'inst') view = 'home';
      pendingEnter = true;
      render();
    } else if (view === 'home') render();
    spanel = false;
    openSetPanel();
  } else {
    if (spanel) closeSetPanel(true);
    go('settings');
  }
}

function render() {
  document.querySelector('.app').classList.toggle('vhome', view === 'home');
  if (view !== 'home') setV2Bg(view === 'inst' ? byId(cur) : null);
  if (view === 'home') renderHome();
  else if (view === 'library') renderLibrary();
  else if (view === 'inst') {
    updates = [];
    renderInst();
  } else if (inSettings()) renderSettings();
  else if (view === 'skins') renderSkins();
  else if (view === 'players') renderPlayers();
  else renderDiscover();
}

async function login() {
  try {
    status('Anmeldung läuft');
    setAccount(await api.login());
    status('Angemeldet als ' + account);
    clearSkin();
    if (inSettings()) renderSettings();
    if (view === 'home') refreshHome();
  } catch {
    status('Anmeldung abgebrochen');
  }
}

async function logout() {
  accountChanged(await api.logout());
  status(account ? 'Angemeldet als ' + account : 'Abgemeldet');
}

function warnSkipped(inst) {
  if (inst && inst.skipped) toast(`${inst.skipped} Mod(s) ließen sich nicht laden – Liste: skipped-mods.txt im Modpack-Ordner`, 'error', 8000);
}

function applyLogoUi(url) {
  const el = $('#applogo');
  if (url) el.src = url;
  el.hidden = !url;
}

function showDiscord(st) {
  const el = $('#dstat');
  if (!el) return;
  el.textContent = st.connected ? 'Verbunden' : st.enabled ? st.error || 'Verbinde…' : st.error || 'Aus';
  el.classList.toggle('ok', !!st.connected);
}

async function importDropped(p) {
  try {
    status('Importiere…');
    const inst = await api.importPath(p);
    await refresh();
    toast(inst.name + ' importiert', 'ok');
    warnSkipped(inst);
    status(inst.name + ' importiert');
    go('inst', inst.id);
  } catch (e) {
    err(e);
  }
}

async function play(id) {
  if (running.has(id)) return;
  if (!account) await login();
  if (!account) return;
  try {
    await api.launch({ instId: id });
    await refresh();
    if (view === 'home') renderHome();
  } catch (e) {
    err(e);
  }
}

async function killInst(id) {
  const i = byId(id);
  if (!(await ask('Minecraft beenden', `${i ? i.name : 'Minecraft'} wird sofort beendet. Nicht gespeicherter Fortschritt geht verloren.`, 'Beenden'))) return false;
  await api.kill(id);
  status('Beende Minecraft…');
  return true;
}

async function restartInst(id) {
  if (!(await killInst(id))) return;
  for (let n = 0; n < 150 && running.has(id); n++) await new Promise(r => setTimeout(r, 100));
  if (running.has(id)) return toast('Minecraft lässt sich nicht beenden', 'error');
  play(id);
}

async function createFromModal() {
  const name = $('#m-name').value.trim();
  if (!name) {
    $('#m-name').focus();
    return status('Bitte einen Namen eingeben');
  }
  try {
    const inst = await api.create({ name, mc: $('#m-ver').value, loader: newLoader, cover: newCover });
    hideEl($('#modal'));
    await refresh();
    status(name + ' erstellt');
    toast(name + ' erstellt', 'ok');
    go('inst', inst.id);
  } catch (e) {
    err(e);
  }
}

function askCode() {
  return new Promise(res => {
    const m = $('#imodal'), inp = $('#i-code');
    inp.value = '';
    showEl(m);
    setTimeout(() => inp.focus(), 30);
    const done = v => {
      hideEl(m);
      $('#i-ok').onclick = $('#i-cancel').onclick = inp.onkeydown = m.onclick = null;
      res(v);
    };
    $('#i-ok').onclick = () => done(inp.value.trim() || null);
    $('#i-cancel').onclick = () => done(null);
    inp.onkeydown = e => { if (e.key === 'Enter') done(inp.value.trim() || null); };
    m.onclick = e => { if (e.target === m) done(null); };
  });
}

async function importByCode() {
  const code = await askCode();
  if (!code) return;
  try {
    status('Importiere CurseForge-Profil…');
    const inst = await api.importCode(code);
    await refresh();
    status(inst.name + ' importiert');
    toast(inst.name + ' importiert', 'ok');
    warnSkipped(inst);
    go('inst', inst.id);
  } catch (e) {
    err(e);
  }
}

async function importPack() {
  try {
    status('Importiere…');
    const inst = await api.importFile();
    if (!inst) return status('Bereit');
    await refresh();
    status(inst.name + ' importiert');
    toast(inst.name + ' importiert', 'ok');
    warnSkipped(inst);
    go('inst', inst.id);
  } catch (e) {
    err(e);
  }
}

const SEL = '[data-play],[data-qp],[data-h3fadd],[data-h3fopen],[data-go],[data-open],[data-new],[data-imp],[data-impcode],[data-implau],[data-add],[data-del],[data-rm],[data-dtype],[data-ikind],[data-act],[data-login],[data-logout],[data-folder],[data-detail],[data-vinst],[data-pclose],[data-url],[data-more],[data-cover],[data-uncover],[data-export],[data-check],[data-applyupd],[data-toggle],[data-move],[data-itab],[data-instfolder],[data-fav],[data-dup],[data-ddinst],[data-logopick],[data-logoclear],[data-dconnect],[data-kill],[data-restart],[data-spclose],[data-logwin],[data-statreset],[data-mh3update],[data-mh3start],[data-mh3cancel],[data-mh3variant]';

document.addEventListener('click', async e => {
  const t = e.target.closest(SEL);
  if (!t) return;
  const d = t.dataset;
  const has = a => t.hasAttribute('data-' + a);
  try {
    if (d.play) {
      e.stopPropagation();
      return play(d.play);
    }
    if (d.qp) {
      e.stopPropagation();
      return play(d.qp);
    }
    if (has('h3fadd')) {
      e.stopPropagation();
      openSocial(true);
      return setTimeout(() => qs('#soc-addrow').classList.remove('hide') || qs('#soc-in').focus(), 60);
    }
    if (d.h3fopen) {
      e.stopPropagation();
      return plOpen(d.h3fopen);
    }
    if (d.kill) {
      e.stopPropagation();
      return killInst(d.kill);
    }
    if (d.restart) {
      e.stopPropagation();
      return restartInst(d.restart);
    }
    if (d.fav) {
      e.stopPropagation();
      return toggleFav(d.fav);
    }
    if (has('mh3update')) {
      e.stopPropagation();
      openMh3Modal(d.mh3update);
      return;
    }
    if (has('mh3variant')) {
      e.stopPropagation();
      document.querySelectorAll('#mh3-variant button').forEach(b => b.classList.toggle('on', b.dataset.mh3variant === d.mh3variant));
      return;
    }
    if (has('mh3start')) {
      e.stopPropagation();
      return startMh3Update();
    }
    if (has('mh3cancel')) {
      e.stopPropagation();
      return cancelMh3Update();
    }
    if (has('dup')) {
      status('Dupliziere…');
      const c = await api.duplicate(cur);
      await refresh();
      toast('Modpack dupliziert', 'ok');
      return go('inst', c.id);
    }
    if (has('ddinst')) {
      return openMenu(t, [
        ...sortedInsts().map(i => ({
          label: i.name,
          sub: meta(i),
          active: i.id === cur,
          act: () => {
            cur = i.id;
            localStorage.setItem('inst', cur);
            paintLaunch();
          }
        })),
        '-',
        { label: 'Neues Modpack…', act: openNewModal }
      ], isV2() ? { align: 'start', minWidth: 300 } : { up: true, align: 'center', minWidth: 300 });
    }
    if (has('logopick')) {
      const u = await api.pickLogo();
      if (u) {
        applyLogoUi(u);
        status('Logo gespeichert');
        renderSettings();
      }
      return;
    }
    if (has('logoclear')) {
      await api.clearLogo();
      applyLogoUi(null);
      status('Logo entfernt (Taskleisten-Symbol ändert sich nach dem Neustart)');
      return renderSettings();
    }
    if (has('dconnect')) {
      status('Verbinde mit Discord…');
      const st = await api.discordApply();
      showDiscord(st);
      return status(st.connected ? 'Discord verbunden' : 'Discord: ' + (st.error || 'nicht verbunden'));
    }
    if (has('spclose')) return closeSetPanel();
    if (has('logwin')) return api.openLogWindow(cur);
    if (has('statreset')) {
      if (!(await ask('Spielzeit zurücksetzen', 'Die erfasste Spielzeit dieses Modpacks wird auf 0 gesetzt.', 'Zurücksetzen'))) return;
      await api.updateInstance({ id: cur, patch: { resetPlaytime: true } });
      await refresh();
      toast('Spielzeit zurückgesetzt', 'ok');
      return renderInst();
    }
    if (d.go) return go(d.go);
    if (d.open) return go('inst', d.open);
    if (has('new')) return openNewModal();
    if (has('imp')) return importPack();
    if (has('impcode')) return importByCode();
    if (has('implau')) return openLauncherImport();
    if (has('add')) {
      dtype = ikind;
      dcat = '';
      resetDF();
      return go('discover');
    }
    if (has('del')) {
      if (!(await ask('Modpack löschen', 'Alle Dateien dieses Modpacks werden unwiderruflich gelöscht.', 'Löschen'))) return;
      await api.deleteInstance(cur);
      sfx('del');
      await refresh();
      return go('home');
    }
    if (has('cover')) {
      if (await api.setCover(cur)) {
        await refresh();
        renderInst();
      }
      return;
    }
    if (has('uncover')) {
      await api.clearCover(cur);
      await refresh();
      return renderInst();
    }
    if (has('export')) {
      status('Exportiere…');
      const p = await api.exportPack(cur);
      return status(p ? 'Exportiert: ' + p : 'Bereit');
    }
    if (has('check')) {
      status('Suche Updates…');
      updates = await api.checkUpdates(cur);
      status(updates.length ? `${updates.length} Updates verfügbar` : 'Alle Mods sind aktuell');
      $('#upd').innerHTML = updatesHtml();
      return;
    }
    if (has('applyupd')) {
      t.disabled = true;
      await api.applyUpdates({ instId: cur, updates });
      updates = [];
      status('Mods aktualisiert');
      return renderInst();
    }
    if (d.toggle) {
      await api.toggle({ instId: cur, dir: d.dir, file: d.toggle });
      return renderInst();
    }
    if (d.rm) {
      t.disabled = true;
      await api.remove({ instId: cur, file: d.rm, dir: d.dir });
      status('Entfernt');
      return renderInst();
    }
    if (d.itab) {
      itab = d.itab;
      return renderInst();
    }
    if (has('instfolder')) return api.openInstFolder(cur);
    if (d.dtype) {
      if (d.dtype === dtype && view === 'discover') return;
      dtype = d.dtype;
      dcat = '';
      resetDF();
      if (view === 'discover') document.querySelectorAll('#view [data-dtype]').forEach(b => b.classList.toggle('on', b === t));
      return renderDiscover(true);
    }
    if (d.ikind) {
      ikind = d.ikind;
      instQ = '';
      instFilter = 'all';
      return renderInst();
    }
    if (d.act) return act(+d.act, t);
    if (has('more')) {
      t.disabled = true;
      return loadResults(true);
    }
    if (d.detail) return openDetail(+d.detail);
        if (d.url) return api.openUrl(d.url);
    if (has('login')) return login();
    if (has('logout')) return logout();
    if (has('move')) {
      status('Zielordner wählen…');
      const dir = await api.moveFolder();
      if (!dir) return status('Bereit');
      await refresh();
      status('Verschoben nach ' + dir);
      return renderSettings();
    }
    if (has('folder')) return api.openFolder();
  } catch (er) {
    err(er);
    if (t.disabled) t.disabled = false;
  }
});

async function init() {
  api.getSettings().then(applyTheme);
  api.sysInfo().then(i => ($('#ver').textContent = $('#ver2').textContent = 'v' + i.version));
  $('#setscrim').onclick = () => closeSetPanel();
  $('#sp-done').onclick = () => closeSetPanel();
  $('#sp-reset').onclick = () => { const b = $('#resetgame'); if (b) b.click(); };
  api.getLogo().then(applyLogoUi);
  initViewFx();
  initPalette();
  initFocusFix();
  initSocial();
  pendingEnter = true;
  await refresh();
  const vs = await api.versions().catch(() => ['1.21.1', '1.20.1']);
  $('#m-ver').innerHTML = vs.map(v => `<option>${v}</option>`).join('');
  enhanceSelects($('#modal'));
  refreshSelect($('#m-ver'));
  $('#acct').onclick = accountMenu;
  $('#close').onclick = () => api.win('close');
  $('#min').onclick = () => api.win('min');
  $('#max').onclick = () => api.win('max');
  $('#hback').onclick = () => (detail && view === 'discover' ? closeDetail() : histGo(-1));
  $('#hfwd').onclick = () => histGo(1);
  $('#runchip').onclick = () => {
    const id = [...running][0];
    if (!id) return status('Aktuell läuft keine Instanz');
    go('inst', id, false, 'logs');
  };
  $('#runchip').oncontextmenu = async e => {
    e.preventDefault();
    if (!running.size) return;
    if (!(await ask('Alle beenden', `${running.size} laufende Instanz${running.size > 1 ? 'en werden' : ' wird'} sofort beendet.`, 'Alle beenden'))) return;
    await api.killAll();
    status('Beende Minecraft…');
  };
  $('#m-cancel').onclick = () => hideEl($('#modal'));
  $('#m-ok').onclick = createFromModal;
  $('#m-name').onkeydown = e => {
    if (e.key === 'Enter') createFromModal();
  };
  $('#m-name').addEventListener('pointerdown', () => {
    if (!document.hasFocus()) api.focus();
  });
  $('#modal').onclick = e => {
    if (e.target.id === 'modal') hideEl($('#modal'));
  };
  $('#r-name').addEventListener('pointerdown', () => {
    if (!document.hasFocus()) api.focus();
  });
  $('#pmodal').onclick = e => {
    if (e.target.id === 'pmodal') hideEl($('#pmodal'));
  };
  $('#mh3modal').onclick = e => {
    if (e.target.id === 'mh3modal' && !mh3Updating) hideEl($('#mh3modal'));
  };
  api.onStatus(status);
  bindLaunchRequests();
  api.onRunning(l => {
    const ended = [...running].filter(x => !l.includes(x));
    running.clear();
    l.forEach(x => running.add(x));
    syncPlay();
    if (ended.length) {
      refresh().then(() => {
        if (view === 'home') paintLaunch();
        if (view === 'library') $('#grid').innerHTML = gridHtml();
        syncPlay();
      });
    }
  });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      const modalOpen = ['#modal', '#pmodal', '#cmodal', '#rmodal', '#imodal', '#mh3modal'].some(q => $(q) && !$(q).classList.contains('hide'));
      if (modalOpen) return;
      if (k === 'n') {
        e.preventDefault();
        return openNewModal();
      }
      if (k === 'i') {
        e.preventDefault();
        return importPack();
      }
      if (k === 'l' && cur) {
        e.preventDefault();
        return api.openLogWindow(cur);
      }
      if (k === 'f' && view === 'library' && $('#libq')) {
        e.preventDefault();
        $('#libq').focus();
        return $('#libq').select();
      }
    }
    if (e.key !== 'Escape') return;
    if (!$('#cmodal').classList.contains('hide')) return $('#c-no').click();
    if (!$('#imodal').classList.contains('hide')) return $('#i-cancel').click();
    if (!$('#pmodal').classList.contains('hide')) hideEl($('#pmodal'));
    if (!$('#mh3modal').classList.contains('hide') && !mh3Updating) hideEl($('#mh3modal'));
    else if (detail && view === 'discover') closeDetail();
    else if (!$('#modal').classList.contains('hide')) hideEl($('#modal'));
    else if (spanel) closeSetPanel();
    else if (view !== 'home') go('home');
  });
  api.onCrashed(({ id, code }) => {
    const i = byId(id);
    toast(`${i ? i.name : 'Minecraft'} ist abgestürzt (Code ${code}). Klicke für Logs mit Fehler-Analyse.`, 'error', 10000, () => {
      if (i) api.openLogWindow(id);
    });
  });
  render();
  syncNav();
  pushHist('home', '');
  api.session().then(n => {
    if (n) {
      setAccount(n);
      status('Angemeldet als ' + n);
      if (view === 'home') refreshHome();
    }
  });
}
init();

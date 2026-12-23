/* SaphirMod · eigenständiges Log-Fenster
   Live-Ausgabe kommt gebündelt vom Hauptprozess, Log-Dateien werden bei Bedarf nachgeladen. */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const ID = new URLSearchParams(location.search).get('id');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clean = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const MAXL = 6000;

const L = {
  file: 'live',
  lines: [], // { t: Text, c: 'e'|'w'|'i'|'d' }
  shown: new Set(['e', 'w', 'i']),
  q: '',
  hit: -1,
  live: true,
  wrap: false,
  nums: false,
  font: 12,
  running: false,
  cleared: 0,
  pollT: 0,
  lastText: '',
  unseen: 0
};

/* ───────── Einstufung ───────── */
let lastLv = 'i';
function level(l) {
  if (/^\s+at |^\s*Caused by|^\s+\.\.\. \d+ more/.test(l)) return lastLv === 'e' ? 'e' : lastLv;
  let v = 'i';
  if (/\b(ERROR|FATAL|SEVERE)\b|Exception\b|^\[Launcher\] Fehler/.test(l)) v = 'e';
  else if (/\bWARN(ING)?\b|^\[Launcher\] Warnung/.test(l)) v = 'w';
  else if (/\b(DEBUG|TRACE)\b|^\[Launcher\] (?!Java|Direkt)/.test(l)) v = 'd';
  lastLv = v;
  return v;
}
const mk = t => ({ t, c: level(t) });

/* ───────── Crash-Analyse: bekannte Ursachen erkennen ───────── */
const RULES = [
  [/java\.lang\.OutOfMemoryError|There is insufficient memory for the Java Runtime/, 'Zu wenig Arbeitsspeicher', 'Erhöhe den RAM für dieses Modpack (Modpack › Einstellungen › Arbeitsspeicher).'],
  [/Could not reserve enough space for .*object heap|Invalid maximum heap size/, 'RAM-Wert zu hoch', 'Java kann den eingestellten Arbeitsspeicher nicht reservieren. Stelle einen kleineren Wert ein oder nutze 64-Bit-Java.'],
  [/UnsupportedClassVersionError|compiled by a more recent version of the Java Runtime|requires Java \d+/, 'Falsche Java-Version', 'Aktiviere „Java automatisch verwalten“ in den Einstellungen oder entferne den eigenen Java-Pfad.'],
  [/Mod '([^']+)' \([^)]*\) [^\n]*?requires [^\n]*?'([^']+)'/, (m) => `${m[1]} benötigt ${m[2]}`, 'Installiere die fehlende Abhängigkeit über „Entdecken“ oder entferne die Mod.'],
  [/Missing or unsupported mandatory dependencies|requires .* which is missing|depends on .* which is missing|Missing dependencies/i, 'Fehlende Abhängigkeit', 'Eine Mod braucht eine andere Mod, die nicht installiert ist. Details stehen in der markierten Zeile.'],
  [/DuplicateModsFoundException|Found duplicate mods|Duplicate mods? (found|detected)/i, 'Doppelte Mods', 'Eine Mod ist mehrfach installiert. Entferne die ältere Version im Modpack.'],
  [/Incompatible mods? (found|set)|Mod resolution (failed|encountered an incompatible mod set)/i, 'Inkompatible Mods', 'Mindestens zwei Mods vertragen sich nicht oder passen nicht zur Minecraft-Version.'],
  [/(?:Mixin apply failed|MixinApplyError|InvalidMixinException)[^\n]*?(?:from mod (\S+))?/, m => 'Mixin-Fehler' + (m[1] ? ` in ${m[1]}` : ''), 'Meist eine Mod, die nicht zur Loader- oder Minecraft-Version passt. Aktualisiere oder entferne sie.'],
  [/GLFW error 65542|driver does not appear to support OpenGL|Pixel format not accelerated|OpenGL 3\.2 .* not supported/i, 'Grafiktreiber-Problem', 'Aktualisiere den Grafiktreiber oder deaktiviere Shader.'],
  [/EXCEPTION_ACCESS_VIOLATION|-1073740791|SIGSEGV/, 'Nativer Absturz', 'Oft durch Grafiktreiber, Shader oder Overlays (z. B. Discord, MSI Afterburner) verursacht.'],
  [/Failed to (verify|login).*(username|session)|Invalid session|401 Unauthorized/i, 'Anmeldung abgelaufen', 'Melde dich im Launcher ab und wieder an.'],
  [/ZipException|invalid (zip|jar) file|zip END header not found/i, 'Beschädigte Datei', 'Eine Mod- oder Bibliotheksdatei ist beschädigt. Installiere die betroffene Mod neu.']
];
function analyze() {
  const found = [];
  const seen = new Set();
  for (let i = 0; i < L.lines.length; i++) {
    const t = L.lines[i].t;
    if (L.lines[i].c !== 'e' && L.lines[i].c !== 'w' && !/requires|Exit|heap|OpenGL|GLFW/.test(t)) continue;
    for (const [re, title, tip] of RULES) {
      const m = t.match(re);
      if (!m) continue;
      const h = typeof title === 'function' ? title(m) : title;
      if (seen.has(h)) continue;
      seen.add(h);
      found.push({ h, tip, line: i });
      break;
    }
    if (found.length >= 4) break;
  }
  const box = $('#ana');
  box.hidden = !found.length;
  box.innerHTML = found.length
    ? `<div class="ah"><svg viewBox="0 0 24 24"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.5"/></svg><b>Mögliche Ursache${found.length > 1 ? 'n' : ''}</b><button class="mini" id="anax" title="Ausblenden">×</button></div>` +
      found.map(f => `<button class="ai" data-line="${f.line}"><b>${esc(f.h)}</b><span>${esc(f.tip)}</span><em>Zeile ${f.line + 1}</em></button>`).join('')
    : '';
  const x = $('#anax');
  if (x) x.onclick = () => (box.hidden = true);
}

/* ───────── Darstellung ───────── */
const qre = () => (L.q ? new RegExp(L.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null);
function lineHtml(o, i, re) {
  let t = esc(o.t) || ' ';
  if (re) t = t.replace(re, m => `<mark>${m}</mark>`);
  return `<span class="${o.c}" data-n="${i + 1}">${t}</span>`;
}
function visible(o) {
  return L.shown.has(o.c) && (!L.q || o.t.toLowerCase().includes(L.q.toLowerCase()));
}
function counts() {
  const c = { e: 0, w: 0, i: 0, d: 0 };
  for (let i = L.cleared; i < L.lines.length; i++) c[L.lines[i].c]++;
  for (const k in c) $('#c' + k).textContent = c[k] > 999 ? Math.round(c[k] / 100) / 10 + 'k' : c[k];
}
function paint(keepScroll) {
  const out = $('#out');
  const atBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
  const re = qre();
  let html = '';
  let n = 0;
  for (let i = L.cleared; i < L.lines.length; i++) {
    const o = L.lines[i];
    if (!visible(o)) continue;
    html += lineHtml(o, i, re);
    n++;
  }
  out.innerHTML = html || `<span class="d">${L.lines.length ? 'Keine Zeilen für diesen Filter.' : L.file === 'live' ? 'Noch keine Ausgabe. Starte das Modpack, dann erscheinen die Logs hier live.' : 'Diese Datei ist leer.'}</span>`;
  counts();
  status(n);
  if (L.q) {
    L.hit = -1;
    const m = out.querySelectorAll('mark');
    $('#hits').textContent = m.length ? `${m.length} Treffer` : 'Keine Treffer';
  } else $('#hits').textContent = '';
  if (!keepScroll && (L.live || atBottom)) out.scrollTop = out.scrollHeight;
  hideJump();
}
function append(newLines) {
  const out = $('#out');
  const atBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
  const start = L.lines.length;
  L.lines.push(...newLines.map(mk));
  let trimmed = 0;
  if (L.lines.length > MAXL) {
    trimmed = L.lines.length - MAXL;
    L.lines.splice(0, trimmed);
    L.cleared = Math.max(0, L.cleared - trimmed);
  }
  if (trimmed || out.querySelector('span.d:only-child')) return paint();
  const re = qre();
  let html = '';
  for (let i = start - trimmed; i < L.lines.length; i++) if (visible(L.lines[i])) html += lineHtml(L.lines[i], i, re);
  if (html) out.insertAdjacentHTML('beforeend', html);
  counts();
  status(out.childElementCount);
  if (L.live && atBottom) out.scrollTop = out.scrollHeight;
  else if (html) showJump();
  if (newLines.some(t => /\b(ERROR|FATAL)\b|Exception|requires|OutOfMemory/.test(t))) analyzeSoon();
}
let anaT = 0;
const analyzeSoon = () => {
  clearTimeout(anaT);
  anaT = setTimeout(analyze, 400);
};
function status(n) {
  $('#stl').textContent = `${n} von ${L.lines.length - L.cleared} Zeilen`;
  $('#str').textContent = L.file === 'live' ? 'Launcher-Ausgabe · live' : L.file;
}
function showJump() {
  L.unseen++;
  $('#jump').hidden = false;
}
function hideJump() {
  L.unseen = 0;
  $('#jump').hidden = true;
}

/* ───────── Laden ───────── */
async function load() {
  let t = '';
  try {
    t = await api.readLog({ instId: ID, file: L.file });
  } catch (e) {
    t = '[Launcher] Fehler: ' + clean(e);
  }
  if (t === L.lastText) return;
  L.lastText = t;
  lastLv = 'i';
  L.lines = t.split(/\r?\n/).filter((x, i, a) => x || i < a.length - 1).slice(-MAXL).map(mk);
  L.cleared = 0;
  paint();
  analyze();
}
async function loadFiles(keep) {
  const files = await api.logFiles(ID).catch(() => [{ id: 'live', label: 'Launcher-Ausgabe (live)' }]);
  if (!keep) L.file = L.running ? 'live' : files.find(f => f.id === 'logs/latest.log') ? 'logs/latest.log' : 'live';
  $('#file').innerHTML = files.map(f => `<option value="${esc(f.id)}"${f.id === L.file ? ' selected' : ''}>${esc(f.label)}</option>`).join('');
}
function poll() {
  clearInterval(L.pollT);
  if (L.file === 'live') return;
  L.pollT = setInterval(() => {
    if (!document.hidden && L.running && L.file === 'logs/latest.log') load();
  }, 2000);
}

/* ───────── Steuerung ───────── */
function setTg(id, on) {
  $('#' + id).classList.toggle('on', on);
}
function applyView() {
  const out = $('#out');
  out.classList.toggle('wrap', L.wrap);
  out.classList.toggle('nums', L.nums);
  out.style.fontSize = L.font + 'px';
  $('#fsv').textContent = L.font;
  setTg('live', L.live);
  setTg('wrap', L.wrap);
  setTg('ts', L.nums);
}
function save(patch) {
  api.setSettings(patch).catch(() => {});
}
function gotoHit(d) {
  const m = [...$('#out').querySelectorAll('mark')];
  if (!m.length) return;
  m.forEach(x => x.classList.remove('cur'));
  L.hit = (L.hit + d + m.length) % m.length;
  const el = m[L.hit];
  el.classList.add('cur');
  el.scrollIntoView({ block: 'center' });
  $('#hits').textContent = `${L.hit + 1} / ${m.length}`;
  L.live = false;
  applyView();
}
function jumpLine(i) {
  if (!L.shown.has(L.lines[i].c)) {
    L.shown.add(L.lines[i].c);
    syncLv();
  }
  if (L.q) {
    L.q = '';
    $('#q').value = '';
  }
  if (i < L.cleared) L.cleared = 0;
  paint(true);
  const el = $('#out').querySelector(`[data-n="${i + 1}"]`);
  if (!el) return;
  L.live = false;
  applyView();
  el.scrollIntoView({ block: 'center' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1600);
}
function syncLv() {
  $$('#lv button').forEach(b => b.classList.toggle('on', L.shown.has(b.dataset.lv)));
}
function copy(onlyErr) {
  const l = L.lines.slice(L.cleared).filter(o => (onlyErr ? o.c === 'e' : visible(o))).map(o => o.t);
  api.copyText(l.join('\n'));
  toast(l.length ? `${l.length} Zeilen kopiert` : 'Nichts zu kopieren');
}
let toastT = 0;
function toast(t) {
  const el = $('#stl');
  el.textContent = t;
  el.classList.add('ok');
  clearTimeout(toastT);
  toastT = setTimeout(() => {
    el.classList.remove('ok');
    status($('#out').querySelectorAll('span[data-n]').length);
  }, 1800);
}
function setRunning(on) {
  L.running = on;
  $('#dot').classList.toggle('on', on);
  $('#meta').dataset.run = on ? 'Läuft' : 'Beendet';
  $('#meta').textContent = $('#meta').dataset.base + ' · ' + (on ? 'Läuft' : 'Nicht gestartet');
}

/* ───────── Design an den Launcher anpassen ───────── */
function hex2rgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
  if (!m) return [47, 95, 224];
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
function theme(s) {
  const r = document.documentElement;
  const [a, b, c] = hex2rgb(s.accent);
  r.style.setProperty('--acc', s.accent || '#2f5fe0');
  r.style.setProperty('--acc-rgb', `${a},${b},${c}`);
  r.style.setProperty('--bg1', s.c1 || '#243e75');
  r.style.setProperty('--bg2', s.c2 || '#0b1630');
  r.classList.toggle('v2', s.ui === 'v2' || s.ui === 'v4');
  r.classList.toggle('v4', s.ui === 'v4');
  r.classList.toggle('no-anim', s.anim === false);
}

async function init() {
  const s = await api.getSettings();
  theme(s);
  L.wrap = !!s.logWrap;
  L.font = +s.logFont || 12;
  applyView();
  setTg('pin', !!s.logTop);
  let info;
  try {
    info = await api.logInfo(ID);
  } catch (e) {
    $('#out').innerHTML = `<span class="e">${esc(clean(e))}</span>`;
    return;
  }
  document.title = 'Logs · ' + info.name;
  $('#name').textContent = info.name;
  $('#meta').dataset.base = `${{ fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt', vanilla: 'Vanilla' }[info.loader] || info.loader} ${info.mc}`;
  setRunning(info.running);
  await loadFiles();
  await load();
  poll();

  api.onLogLines(({ id, lines }) => {
    if (id !== ID || L.file !== 'live') return;
    L.lastText = '';
    append(lines);
  });
  api.onRunning(list => {
    const was = L.running;
    setRunning(list.includes(ID));
    if (!was && L.running && L.file !== 'live') {
      L.file = 'live';
      L.lines = [];
      L.cleared = 0;
      loadFiles(true);
      paint();
      poll();
    }
    if (was && !L.running) loadFiles(true);
  });
  api.onCrashed(({ id, code }) => {
    if (id !== ID) return;
    L.lines.push(mk(`[Launcher] Fehler: Minecraft ist abgestürzt (Exit-Code ${code})`));
    paint();
    analyze();
  });

  $('#file').onchange = () => {
    L.file = $('#file').value;
    L.lastText = '';
    load();
    poll();
  };
  let qt = 0;
  $('#q').oninput = () => {
    clearTimeout(qt);
    qt = setTimeout(() => {
      L.q = $('#q').value.trim();
      paint(true);
    }, 120);
  };
  $('#q').onkeydown = e => {
    if (e.key === 'Enter') gotoHit(e.shiftKey ? -1 : 1);
    if (e.key === 'Escape') {
      $('#q').value = '';
      L.q = '';
      paint();
    }
  };
  $('#next').onclick = () => gotoHit(1);
  $('#prev').onclick = () => gotoHit(-1);
  $('#lv').onclick = e => {
    const b = e.target.closest('[data-lv]');
    if (!b) return;
    const k = b.dataset.lv;
    if (e.altKey || e.ctrlKey) {
      L.shown = new Set([k]);
    } else if (L.shown.has(k)) L.shown.delete(k);
    else L.shown.add(k);
    syncLv();
    paint(true);
  };
  $('#live').onclick = () => {
    L.live = !L.live;
    applyView();
    if (L.live) {
      $('#out').scrollTop = $('#out').scrollHeight;
      hideJump();
    }
  };
  $('#wrap').onclick = () => {
    L.wrap = !L.wrap;
    applyView();
    save({ logWrap: L.wrap });
  };
  $('#ts').onclick = () => {
    L.nums = !L.nums;
    applyView();
  };
  const font = d => {
    L.font = Math.min(18, Math.max(10, L.font + d));
    applyView();
    save({ logFont: L.font });
  };
  $('#fsm').onclick = () => font(-1);
  $('#fsp').onclick = () => font(1);
  $('#clear').onclick = () => {
    L.cleared = L.lines.length;
    paint();
    $('#ana').hidden = true;
  };
  $('#copy').onclick = () => copy(false);
  $('#copyerr').onclick = () => copy(true);
  $('#folder').onclick = () => api.openLogs(ID);
  $('#crash').onclick = () => api.logsDir(ID);
  $('#pin').onclick = async () => {
    const on = await api.win('top');
    setTg('pin', !!on);
    save({ logTop: !!on });
  };
  $$('[data-w]').forEach(b => (b.onclick = () => api.win(b.dataset.w)));
  $('#ana').onclick = e => {
    const b = e.target.closest('[data-line]');
    if (b) jumpLine(+b.dataset.line);
  };
  $('#jump').onclick = () => {
    L.live = true;
    applyView();
    $('#out').scrollTop = $('#out').scrollHeight;
    hideJump();
  };
  $('#out').addEventListener('scroll', () => {
    const out = $('#out');
    if (out.scrollHeight - out.scrollTop - out.clientHeight < 40) hideJump();
  }, { passive: true });
  $('#out').addEventListener('wheel', e => {
    if (e.deltaY < 0 && L.live) {
      L.live = false;
      applyView();
    }
  }, { passive: true });
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'f') {
      e.preventDefault();
      $('#q').focus();
      $('#q').select();
    }
    if ((e.ctrlKey || e.metaKey) && (k === '+' || k === '=')) font(1);
    if ((e.ctrlKey || e.metaKey) && k === '-') font(-1);
    if (e.key === 'End' && document.activeElement !== $('#q')) $('#jump').click();
    if (e.key === 'Escape' && document.activeElement !== $('#q')) api.win('close');
  });
}
init();

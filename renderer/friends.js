/* Freundesliste (Social-Panel): lokal gespeichert, mit Server-Status, Notizen, Skin-Aktionen und „Beitreten“ */
const Soc = { open: false, list: [], q: '', sel: null, ping: {}, pingAt: 0, timer: 0, busy: false, fold: JSON.parse(localStorage.getItem('socFold') || '{}') };
const SOC_GROUPS = [['online', 'Online gesehen'], ['fav', 'Favoriten'], ['friends', 'Freunde'], ['blocked', 'Blockiert']];
const SOC_IC = {
  join: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
  pix: '<svg viewBox="0 0 24 24"><path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/></svg>',
  srv: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>'
};

/* Ist der Freund in der Spielerliste (Sample) seines Servers zu sehen? */
function socSeen(f) {
  const p = f.server && Soc.ping[f.server];
  return !!(p && p.online && (p.sample || []).some(n => n.toLowerCase() === f.name.toLowerCase()));
}
function socGroup(f) { return f.blocked ? 'blocked' : socSeen(f) ? 'online' : f.fav ? 'fav' : 'friends'; }

function socSub(f) {
  const p = f.server && Soc.ping[f.server];
  if (f.blocked) return 'Blockiert';
  if (socSeen(f)) return 'Online auf ' + f.server;
  if (f.server) return f.server + (p ? (p.online ? ` · ${p.players}/${p.max} online` : ' · offline') : '');
  if (f.note) return f.note;
  return 'Kein Server eingetragen';
}

function socServers() {
  const m = new Map();
  Soc.list.filter(f => f.server && !f.blocked).forEach(f => {
    if (!m.has(f.server)) m.set(f.server, []);
    m.get(f.server).push(f);
  });
  return [...m.entries()];
}

function socHead(f, cls = '') {
  return f.avatar ? `<img class="${cls}" src="${f.avatar}" alt="">` : `<i class="sph ${cls}">${esc(f.name[0])}</i>`;
}

function socServersHtml() {
  const l = socServers();
  if (!l.length || Soc.q) return '';
  return `<div class="ssrv"><div class="ssrvh">${SOC_IC.srv}<span>Server deiner Freunde</span></div>${l.map(([addr, fs]) => {
    const p = Soc.ping[addr];
    const seen = fs.filter(socSeen);
    const st = !p ? '<em class="st">Prüfe…</em>' : p.online ? `<em class="st on">${p.players}/${p.max}${p.ms ? ' · ' + p.ms + ' ms' : ''}</em>` : '<em class="st off">Offline</em>';
    return `<div class="ssr">
      ${p && p.favicon ? `<img class="sfav" src="${p.favicon}" alt="">` : `<i class="sfav">${SOC_IC.srv}</i>`}
      <div class="ssri"><b title="${esc(addr)}">${esc(addr)}</b>${st}
        <div class="sheads">${(seen.length ? seen : fs).slice(0, 6).map(f => `<span class="${socSeen(f) ? 'on' : ''}" title="${esc(f.name)}${socSeen(f) ? ' (online)' : ''}">${socHead(f)}</span>`).join('')}${fs.length > 6 ? `<small>+${fs.length - 6}</small>` : ''}</div></div>
      <button class="chip play sm sjoin" data-sjoin="${esc(addr)}" data-menu-anchor="1"${p && !p.online ? ' disabled' : ''} title="Mit diesem Server verbinden">${SOC_IC.join}Beitreten</button>
    </div>`;
  }).join('')}</div>`;
}

function socCardHtml(f) {
  const p = f.server && Soc.ping[f.server];
  const st = !f.server ? 'Trage den Server ein, auf dem ihr zusammen spielt.' : !p ? 'Prüfe Server…' : p.online ? (socSeen(f) ? `<b class="on">${esc(f.name)} ist gerade online</b> · ${p.players}/${p.max} Spieler` : `Server online · ${p.players}/${p.max} Spieler${p.version ? ' · ' + esc(p.version) : ''}`) : '<b class="off">Server offline</b>' + (p.error ? ' · ' + esc(p.error) : '');
  return `<div class="sfx">
    <div class="sfxtop"><canvas class="sfxskin" data-sfxskin="${esc(f.id)}"></canvas>
      <div class="sfxid"><b>${esc(f.name)}</b>${f.prev ? `<small>früher: ${esc(f.prev)}</small>` : ''}
        <button class="sfxuuid" data-scopy="${esc(f.id)}" title="UUID kopieren">${esc(f.id.slice(0, 8))}…${SOC_IC.copy}</button>
        ${f.added ? `<small>Hinzugefügt am ${new Date(f.added).toLocaleDateString('de-DE')}</small>` : ''}</div></div>
    <label class="sfxl">Gemeinsamer Server
      <div class="sfxsrv"><input class="search sm" data-sfsrv="${esc(f.id)}" value="${esc(f.server || '')}" placeholder="z. B. play.server.de" maxlength="80" spellcheck="false" autocomplete="off">
      <button class="chip play sm" data-sjoin="${esc(f.server || '')}" data-menu-anchor="1"${f.server && !(p && !p.online) ? '' : ' disabled'} title="Beitreten">${SOC_IC.join}</button></div></label>
    <p class="sfxst">${st}</p>
    <label class="sfxl">Notiz<textarea class="search" data-sfnote="${esc(f.id)}" maxlength="300" rows="2" placeholder="z. B. Discord-Name, gemeinsame Welt …">${esc(f.note || '')}</textarea></label>
    <div class="sfxbtns">
      <button class="chip btn sm" data-sact="profile" data-sid2="${esc(f.id)}">${SOC_IC.user}Profil</button>
      <button class="chip btn sm" data-sact="skin" data-sid2="${esc(f.id)}">${SOC_IC.save}Skin sichern</button>
      <button class="chip btn sm" data-sact="pix" data-sid2="${esc(f.id)}">${SOC_IC.pix}Im Pixler</button>
      <button class="chip btn sm" data-sact="name" data-sid2="${esc(f.id)}">${SOC_IC.copy}Name</button>
    </div>
  </div>`;
}

function socHtml() {
  const q = Soc.q.toLowerCase();
  if (!Soc.list.length) return '<div class="socempty">Noch keine Freunde.<br>Füge Spieler mit ihrem Minecraft-Namen hinzu, auch mehrere auf einmal mit Komma getrennt.</div>';
  const l = Soc.list.filter(f => f.name.toLowerCase().includes(q) || (f.note || '').toLowerCase().includes(q) || (f.server || '').includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  if (!l.length) return socServersHtml() + '<div class="socempty">Niemand gefunden.</div>';
  return socServersHtml() + SOC_GROUPS.map(([k, label]) => {
    const g = l.filter(f => socGroup(f) === k);
    if (!g.length && (q || k === 'online' || k === 'blocked')) return '';
    const open = !Soc.fold[k];
    return `<div class="sgrp${open ? ' open' : ''} g-${k}"><button class="sgh" data-sfold="${k}"><b>${g.length}</b><span>${label}</span><svg viewBox="0 0 8 12"><path d="M1.5 1.5l5 4.5-5 4.5"/></svg></button>
      ${open ? `<div class="sgb">${g.map(f => `<div class="sfw${Soc.sel === f.id ? ' sel' : ''}"><div class="sfr${f.blocked ? ' blk' : ''}" data-sid="${esc(f.id)}">
        <span class="sav${socSeen(f) ? ' on' : ''}">${socHead(f)}</span><span class="sfn"><b>${esc(f.name)}</b><small>${esc(socSub(f))}</small></span>
        ${f.fav ? '<i class="sfstar" title="Favorit">★</i>' : ''}
        <button class="sdots" data-smenu="${esc(f.id)}" data-menu-anchor="1" title="Optionen">···</button></div>
        ${Soc.sel === f.id ? socCardHtml(f) : ''}</div>`).join('') || '<div class="sge">Leer</div>'}</div>` : ''}</div>`;
  }).join('');
}

function paintSoc() {
  const box = qs('#soc-list');
  const keep = box.scrollTop;
  const act = document.activeElement;
  if (act && box.contains(act) && act.matches('input,textarea')) return;
  box.innerHTML = socHtml();
  box.scrollTop = keep;
  const c = box.querySelector('[data-sfxskin]');
  if (c) socPaintSkin(c, Soc.list.find(f => f.id === c.dataset.sfxskin));
}

/* Skin-Vorschau im aufgeklappten Freund (wird einmal pro Sitzung geladen) */
const socSkins = {};
async function socPaintSkin(canvas, f) {
  if (!f) return;
  try {
    if (!socSkins[f.id]) socSkins[f.id] = api.skinFetch(f.name);
    const s = await socSkins[f.id];
    if (canvas.isConnected) await paintSkin(canvas, s.dataUrl, s.variant === 'slim', false, 3);
  } catch {
    delete socSkins[f.id];
    canvas.classList.add('none');
  }
}

async function pingSoc(force) {
  const l = socServers().map(([a]) => a);
  if (!l.length || (!force && Date.now() - Soc.pingAt < 20e3)) return;
  Soc.pingAt = Date.now();
  await Promise.all(l.map(async a => {
    try { Soc.ping[a] = await api.pingServer(a); } catch (e) { Soc.ping[a] = { online: false, error: cleanMsg(e) }; }
  }));
  if (Soc.open) paintSoc();
}

async function loadSoc() {
  const box = qs('#soc-list');
  if (!Soc.list.length) box.innerHTML = '<div class="socempty"><i class="spinner"></i></div>';
  box.classList.add('fresh');
  setTimeout(() => box.classList.remove('fresh'), 500);
  try { Soc.list = (await api.friendsList()) || []; } catch (e) { Soc.list = []; err(e); }
  paintSoc();
  pingSoc();
}

function openSocial(v) {
  Soc.open = v;
  qs('#social').classList.toggle('closed', !v);
  clearInterval(Soc.timer);
  if (v) {
    qs('#soc-name').textContent = account || 'Nicht angemeldet';
    paintSocAvatar();
    loadSoc();
    Soc.timer = setInterval(() => { if (!document.hidden) pingSoc(true); }, 60e3);
  }
}

async function paintSocAvatar() {
  const c = qs('#soc-av'), x = c.getContext('2d');
  x.clearRect(0, 0, 40, 40);
  x.imageSmoothingEnabled = false;
  const src = homeSkin ? homeSkin.skin : (cachedSkin() || {}).skin;
  qs('#soc-sub').textContent = Soc.list.length ? `${Soc.list.length} Freund${Soc.list.length === 1 ? '' : 'e'}` : 'Lokale Freundesliste';
  if (!account || !src) return;
  const img = await loadImg(src.dataUrl);
  x.drawImage(img, 8, 8, 8, 8, 0, 0, 40, 40);
  x.drawImage(img, 40, 8, 8, 8, 0, 0, 40, 40);
}

/* Mehrere Namen auf einmal: „Steve, Alex Notch“ */
async function addFriend() {
  const inp = qs('#soc-in');
  const names = [...new Set(inp.value.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean))];
  if (!names.length) return inp.focus();
  qs('#soc-go').disabled = true;
  const ok = [], bad = [];
  for (const n of names.slice(0, 20)) {
    try { ok.push((await api.friendAdd(n)).name); } catch (e) { bad.push(n + ': ' + cleanMsg(e)); }
  }
  if (ok.length) {
    toast(ok.length === 1 ? ok[0] + ' hinzugefügt' : ok.length + ' Freunde hinzugefügt', 'ok');
    inp.value = '';
    if (!bad.length) qs('#soc-addrow').classList.add('hide');
    await loadSoc();
    paintSocAvatar();
  }
  if (bad.length) toast(bad.join(' · '), 'err', 6000);
  qs('#soc-go').disabled = false;
}

async function refreshSoc(btn) {
  if (Soc.busy || !Soc.list.length) return;
  Soc.busy = true;
  btn.classList.add('busy');
  try {
    const r = await api.friendsRefresh();
    Soc.list = r.list;
    Object.keys(socSkins).forEach(k => delete socSkins[k]);
    await pingSoc(true);
    paintSoc();
    toast(r.changed.length ? r.changed.map(c => `${c.from} heißt jetzt ${c.to}`).join(' · ') : 'Freunde aktualisiert', 'ok');
  } catch (e) { err(e); }
  btn.classList.remove('busy');
  Soc.busy = false;
}

/* Beitreten: aktuelles Modpack direkt mit dem Server verbinden (bei mehreren Modpacks Auswahl) */
async function socJoin(anchor, addr) {
  if (!addr) return;
  if (!insts.length) return toast('Lege zuerst ein Modpack an', 'info');
  const start = async id => {
    if (running.has(id)) return toast('Das Modpack läuft bereits', 'info');
    if (!account) await login();
    if (!account) return;
    try {
      status('Verbinde mit ' + addr + '…');
      await api.launch({ instId: id, server: addr });
      await refresh();
    } catch (e) { err(e); }
  };
  if (insts.length === 1) return start(insts[0].id);
  const l = [...insts].sort((a, b) => (b.id === cur) - (a.id === cur) || (b.lastPlayed || 0) - (a.lastPlayed || 0));
  openMenu(anchor, l.slice(0, 10).map(i => ({ label: i.name, sub: (LOADER[i.loader] || i.loader) + ' ' + i.mc + (running.has(i.id) ? ' · läuft' : ''), active: i.id === cur, act: () => start(i.id) })), { align: 'right', minWidth: 240 });
}

async function socUpdate(id, patch) {
  try {
    await api.friendUpdate({ id, patch });
    const f = Soc.list.find(x => x.id === id);
    if (f) Object.assign(f, patch);
    return true;
  } catch (e) { err(e); return false; }
}

function initSocial() {
  qs('#fbtn').onclick = () => openSocial(!Soc.open);
  qs('#soc-close').onclick = () => openSocial(false);
  qs('#soc-add').onclick = () => {
    const r = qs('#soc-addrow');
    r.classList.toggle('hide');
    if (!r.classList.contains('hide')) setTimeout(() => qs('#soc-in').focus(), 30);
  };
  qs('#soc-ref').onclick = e => refreshSoc(e.currentTarget);
  qs('#soc-go').onclick = addFriend;
  qs('#soc-in').onkeydown = e => {
    if (e.key === 'Enter') addFriend();
  };
  qs('#soc-q').oninput = e => { Soc.q = e.target.value; paintSoc(); };
  qs('#soc-copy').onclick = async () => {
    if (!Soc.list.length) return toast('Noch keine Freunde', 'info');
    await api.copyText(Soc.list.map(f => f.name).join(', '));
    toast('Namen kopiert', 'ok');
  };
  const list = qs('#soc-list');
  /* Server-Feld und Notiz speichern beim Verlassen bzw. Enter */
  list.addEventListener('change', async e => {
    const s = e.target.closest('[data-sfsrv]'), n = e.target.closest('[data-sfnote]');
    if (s) {
      const v = s.value.trim().replace(/\s+/g, '').toLowerCase();
      if (await socUpdate(s.dataset.sfsrv, { server: v })) {
        s.blur();
        paintSoc();
        if (v) { delete Soc.ping[v]; pingSoc(true); }
      }
    }
    if (n) { await socUpdate(n.dataset.sfnote, { note: n.value }); toast('Notiz gespeichert', 'ok', 1800); }
  });
  list.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('[data-sfsrv]')) e.target.dispatchEvent(new Event('change', { bubbles: true }));
    if (e.key === 'Escape' && e.target.matches('input,textarea')) { e.stopPropagation(); e.target.blur(); }
  });
  list.addEventListener('focusout', () => setTimeout(() => { if (!list.contains(document.activeElement)) paintSoc(); }, 0));
  list.onclick = e => {
    const fold = e.target.closest('[data-sfold]');
    if (fold) {
      Soc.fold[fold.dataset.sfold] = !Soc.fold[fold.dataset.sfold];
      localStorage.setItem('socFold', JSON.stringify(Soc.fold));
      return paintSoc();
    }
    const j = e.target.closest('[data-sjoin]');
    if (j) return socJoin(j, j.dataset.sjoin);
    const cp = e.target.closest('[data-scopy]');
    if (cp) return api.copyText(cp.dataset.scopy).then(() => toast('UUID kopiert', 'ok', 1800));
    const a = e.target.closest('[data-sact]');
    if (a) {
      const f = Soc.list.find(x => x.id === a.dataset.sid2);
      if (!f) return;
      const k = a.dataset.sact;
      if (k === 'profile') return plOpen(f.name);
      if (k === 'name') return api.copyText(f.name).then(() => toast('Name kopiert', 'ok', 1800));
      if (k === 'pix') { openSocial(false); return openPixler({ player: f.name }); }
      if (k === 'skin') {
        a.disabled = true;
        return api.skinImport(f.name).then(() => { skinLoaded = false; toast('Skin von ' + f.name + ' in deiner Bibliothek gespeichert', 'ok'); }, err).finally(() => (a.disabled = false));
      }
    }
    const m = e.target.closest('[data-smenu]');
    if (m) {
      const f = Soc.list.find(x => x.id === m.dataset.smenu);
      const upd = async patch => { if (await socUpdate(f.id, patch)) paintSoc(); };
      return openMenu(m, [
        { label: f.fav ? 'Favorit entfernen' : 'Als Favorit', act: () => upd({ fav: !f.fav }) },
        { label: 'Profil ansehen', act: () => plOpen(f.name) },
        { label: 'Skin im Pixler öffnen', act: () => { openSocial(false); openPixler({ player: f.name }); } },
        { label: 'Name kopieren', act: () => api.copyText(f.name) },
        { label: f.blocked ? 'Entblocken' : 'Blockieren', act: () => upd({ blocked: !f.blocked }) },
        '-',
        { label: 'Entfernen', danger: true, act: async () => { await api.friendRemove(f.id); if (Soc.sel === f.id) Soc.sel = null; await loadSoc(); paintSocAvatar(); } }
      ], { align: 'right' });
    }
    const row = e.target.closest('.sfr');
    if (row) {
      Soc.sel = Soc.sel === row.dataset.sid ? null : row.dataset.sid;
      paintSoc();
      const el = list.querySelector('.sfw.sel');
      if (el) {
        const b = el.getBoundingClientRect(), lb = list.getBoundingClientRect();
        if (b.bottom > lb.bottom) list.scrollTo({ top: list.scrollTop + Math.min(b.bottom - lb.bottom + 8, b.top - lb.top - 4), behavior: 'smooth' });
      }
    }
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && Soc.open && !document.querySelector('.menu') && !qs('#social').contains(document.activeElement)) openSocial(false); });
}

/* ───────── Welten, Backups, Screenshots, Server-Status, Verknüpfungen ───────── */
const mcMinor = i => +String(i.mc || '').split('.')[1] || 0;
const dtFmt = t => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const sizeFmt = b => (b >= 2 ** 30 ? (b / 2 ** 30).toFixed(1) + ' GB' : b >= 2 ** 20 ? (b / 2 ** 20).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const errText = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const SVG_W = {
  globe: '<svg class="ico14" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  img: '<svg class="ico14" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-8 8"/></svg>'
};
let shotItems = [], shotIdx = -1;

/* Server-Status im Modpack-Kopf */
async function paintServer(i) {
  const box = $('#srvstat');
  if (!box || !i.server || !CFG.srvStatus) return box && (box.innerHTML = '');
  box.innerHTML = `<span class="srv wait"><i></i>${esc(i.server)} · prüfe…</span>`;
  let r;
  try { r = await api.pingServer(i.server); } catch (e) { r = { online: false, error: errText(e) }; }
  if (!$('#srvstat') || cur !== i.id) return;
  $('#srvstat').innerHTML = r.online
    ? `<span class="srv on" title="${esc([r.motd, r.version, r.sample && r.sample.length ? 'Online: ' + r.sample.join(', ') : ''].filter(Boolean).join('\n'))}">${r.favicon ? `<img src="${esc(r.favicon)}" alt="">` : '<i></i>'}<b>${esc(i.server)}</b> · ${(+r.players).toLocaleString('de-DE')}/${(+r.max).toLocaleString('de-DE')} Spieler · ${r.ms} ms${r.version ? ' · ' + esc(r.version) : ''}</span><button class="chip btn sm" data-wping title="Erneut prüfen">Aktualisieren</button>`
    : `<span class="srv off"><i></i><b>${esc(i.server)}</b> · offline${r.error ? ' (' + esc(r.error) + ')' : ''}</span><button class="chip btn sm" data-wping title="Erneut prüfen">Aktualisieren</button>`;
}

/* Tab: Welten */
async function renderWorldsTab(i, head) {
  $('#view').innerHTML = head + '<div class="rows" id="wrows"><div class="empty">Lade Welten…</div></div>';
  syncPlay();
  let worlds, backups;
  try {
    [worlds, backups] = await Promise.all([api.worldList(i.id), api.backupList(i.id)]);
  } catch (e) {
    return err(e);
  }
  if (view !== 'inst' || cur !== i.id || itab !== 'worlds') return;
  const quick = mcMinor(i) >= 20;
  const total = worlds.reduce((a, w) => a + w.size, 0);
  const wl = worlds.length ? worlds.map(w => `
    <div class="row-i">${w.icon ? `<img class="ico pix" src="${esc(w.icon)}" alt="">` : `<span class="ico wph">${SVG_W.globe}</span>`}
      <div class="info"><h3>${esc(w.name)} <span class="tag dim">${sizeFmt(w.size)}</span>${w.backups ? ` <span class="tag dim">${w.backups} Backup${w.backups > 1 ? 's' : ''}</span>` : ''}</h3><p>Zuletzt gespielt: ${dtFmt(w.played)}</p></div>
      <div class="btns">
        ${quick ? `<button class="act" data-wplay="${esc(w.name)}" title="Minecraft starten und direkt diese Welt laden">Direkt starten</button>` : ''}
        <button class="act sec" data-wbackup="${esc(w.name)}">Backup</button>
        <button class="act sec" data-wopen="${esc(w.name)}">Ordner</button>
        <button class="act rm" data-wdel="${esc(w.name)}" title="In den Papierkorb verschieben">Löschen</button>
      </div></div>`).join('') : '<div class="empty">Noch keine Welten. Starte das Modpack und erstelle eine Welt.</div>';
  const bl = backups.length ? backups.map(b => `
    <div class="row-i"><span class="ico wph">${b.auto ? 'A' : 'B'}</span>
      <div class="info"><h3>${esc(b.world)} <span class="tag dim">${sizeFmt(b.size)}</span>${b.auto ? ' <span class="tag dim">Automatisch</span>' : ''}</h3><p>${dtFmt(b.at)}</p></div>
      <div class="btns">
        <button class="act" data-wrestore="${esc(b.file)}">Wiederherstellen</button>
        <button class="act rm" data-wbdel="${esc(b.file)}">Löschen</button>
      </div></div>`).join('') : '<div class="empty sm">Noch keine Backups.</div>';
  $('#view').innerHTML = head + `
    <div class="toolbar"><p class="hint" style="margin:0">${worlds.length} Welt${worlds.length === 1 ? '' : 'en'} · ${sizeFmt(total)}${quick ? '' : ' · „Direkt starten“ gibt es ab Minecraft 1.20'}</p><span class="grow"></span>
      ${worlds.length ? '<button class="chip btn sm" data-wbackall>Alle sichern</button>' : ''}<button class="chip btn sm" data-wbdir>Backup-Ordner</button></div>
    <div class="rows stag">${wl}</div>
    <h2 class="subh">Backups</h2>
    <p class="hint">${CFG.autoBackup ? 'Nach jeder Spielsitzung werden geänderte Welten automatisch gesichert.' : 'Automatische Backups nach dem Spielen kannst du in den Einstellungen unter „Welten &amp; Backups“ einschalten.'} Wiederhergestellte Welten überschreiben nichts, sie bekommen bei Bedarf einen neuen Namen.</p>
    <div class="rows">${bl}</div>`;
  syncPlay();
}

/* Tab: Screenshots */
async function renderShotsTab(i, head) {
  $('#view').innerHTML = head + '<div class="empty">Lade Screenshots…</div>';
  syncPlay();
  let r;
  try { r = await api.shotList(i.id); } catch (e) { return err(e); }
  if (view !== 'inst' || cur !== i.id || itab !== 'shots') return;
  shotItems = r.items;
  $('#view').innerHTML = head + `
    <div class="toolbar"><p class="hint" style="margin:0">${r.total ? `${r.total} Screenshot${r.total > 1 ? 's' : ''}${r.total > r.items.length ? ` · die neuesten ${r.items.length} werden angezeigt` : ''} · in Minecraft mit F2 aufnehmen` : 'In Minecraft mit F2 einen Screenshot aufnehmen'}</p><span class="grow"></span>
      <button class="chip btn sm" data-wshotdir>Ordner öffnen</button></div>
    ${r.items.length ? `<div class="shots stag">${r.items.map((s, n) => `
      <button class="shot" data-wshot="${n}" title="${esc(s.file)}">${s.thumb ? `<img src="${esc(s.thumb)}" alt="" loading="lazy">` : SVG_W.img}<span>${dtFmt(s.at)}</span></button>`).join('')}</div>`
      : '<div class="empty">Noch keine Screenshots.</div>'}`;
  syncPlay();
}

function ensureLightbox() {
  let lb = $('#lightbox');
  if (lb) return lb;
  lb = document.createElement('div');
  lb.id = 'lightbox';
  lb.className = 'hide';
  lb.innerHTML = `<div class="lbbar"><span id="lbname"></span><span class="grow"></span>
      <button class="chip btn sm" data-lb="copy">Kopieren</button><button class="chip btn sm" data-lb="show">Im Ordner zeigen</button>
      <button class="chip danger sm" data-lb="del">Löschen</button><button class="chip btn sm" data-lb="close" title="Schließen (Esc)">Schließen</button></div>
    <button class="lbnav prev" data-lb="prev" title="Vorheriges (←)">‹</button><img id="lbimg" alt=""><button class="lbnav next" data-lb="next" title="Nächstes (→)">›</button>`;
  document.body.appendChild(lb);
  lb.addEventListener('click', async e => {
    const b = e.target.closest('[data-lb]');
    if (!b) return e.target === lb && closeLightbox();
    const s = shotItems[shotIdx];
    const a = b.dataset.lb;
    try {
      if (a === 'close') return closeLightbox();
      if (a === 'prev' || a === 'next') return showShot(shotIdx + (a === 'next' ? 1 : -1));
      if (!s) return;
      if (a === 'copy') { await api.shotCopy({ id: cur, file: s.file }); return toast('Bild in die Zwischenablage kopiert', 'ok'); }
      if (a === 'show') return api.shotShow({ id: cur, file: s.file });
      if (a === 'del') {
        if (!(await ask('Screenshot löschen', `„${s.file}“ wird in den Papierkorb verschoben.`, 'Löschen'))) return;
        await api.shotDelete({ id: cur, file: s.file });
        closeLightbox();
        toast('Screenshot gelöscht', 'ok');
        renderInst();
      }
    } catch (x) {
      toast(errText(x), 'error');
    }
  });
  return lb;
}
async function showShot(n) {
  if (!shotItems.length) return;
  shotIdx = (n + shotItems.length) % shotItems.length;
  const s = shotItems[shotIdx];
  const lb = ensureLightbox();
  $('#lbname').textContent = `${s.file} · ${shotIdx + 1}/${shotItems.length}`;
  const img = $('#lbimg');
  if (s.thumb) img.src = s.thumb;
  showEl(lb);
  try {
    const u = await api.shotUrl({ id: cur, file: s.file });
    if (u && shotItems[shotIdx] === s) img.src = u;
  } catch {}
}
function closeLightbox() {
  const lb = $('#lightbox');
  if (lb && !lb.classList.contains('hide')) hideEl(lb);
  shotIdx = -1;
}
document.addEventListener('keydown', e => {
  const lb = $('#lightbox');
  if (!lb || lb.classList.contains('hide')) return;
  if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); closeLightbox(); }
  else if (e.key === 'ArrowRight') showShot(shotIdx + 1);
  else if (e.key === 'ArrowLeft') showShot(shotIdx - 1);
}, true);

async function makeShortcut(id) {
  try {
    await api.shortcut(id);
    toast('Verknüpfung auf dem Desktop erstellt', 'ok');
  } catch (e) {
    toast(errText(e), 'error');
  }
}

async function playWorld(id, world) {
  if (running.has(id)) return toast('Das Modpack läuft bereits', 'info');
  if (!account) await login();
  if (!account) return;
  try {
    await api.launch({ instId: id, world });
    await refresh();
  } catch (e) {
    err(e);
  }
}

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-wplay],[data-wbackup],[data-wopen],[data-wdel],[data-wrestore],[data-wbdel],[data-wbdir],[data-wbackall],[data-wshot],[data-wshotdir],[data-wping],[data-wlnk]');
  if (!t) return;
  const d = t.dataset;
  const id = cur;
  try {
    if (d.wlnk != null) return makeShortcut(d.wlnk || id);
    if (d.wping != null) {
      const i = byId(id);
      return i && paintServer(i);
    }
    if (d.wshot != null) return showShot(+d.wshot);
    if (d.wshotdir != null) return api.openShots(id);
    if (d.wplay) return playWorld(id, d.wplay);
    if (d.wopen) return api.openWorld({ id, world: d.wopen });
    if (d.wbdir != null) return api.openBackups(id);
    if (d.wbackup || d.wbackall != null) {
      const list = d.wbackup ? [d.wbackup] : (await api.worldList(id)).map(w => w.name);
      t.disabled = true;
      for (const w of list) {
        status(`Sichere „${w}“…`);
        await api.backupWorld({ id, world: w });
      }
      toast(list.length > 1 ? `${list.length} Welten gesichert` : `Backup von „${list[0]}“ erstellt`, 'ok');
      status('Bereit');
      return renderInst();
    }
    if (d.wdel) {
      if (!(await ask('Welt löschen', `„${d.wdel}“ wird in den Papierkorb verschoben. Backups bleiben erhalten.`, 'Löschen'))) return;
      await api.deleteWorld({ id, world: d.wdel });
      toast('Welt gelöscht', 'ok');
      return renderInst();
    }
    if (d.wrestore) {
      if (!(await ask('Backup wiederherstellen', 'Das Backup wird als Welt in diesem Modpack wiederhergestellt. Gibt es die Welt schon, bekommt die Kopie einen eigenen Namen.', 'Wiederherstellen'))) return;
      status('Stelle Backup wieder her…');
      const name = await api.restoreBackup({ id, file: d.wrestore });
      toast(`Wiederhergestellt als „${name}“`, 'ok');
      status('Bereit');
      return renderInst();
    }
    if (d.wbdel) {
      if (!(await ask('Backup löschen', 'Das Backup wird endgültig gelöscht.', 'Löschen'))) return;
      await api.deleteBackup({ id, file: d.wbdel });
      return renderInst();
    }
  } catch (x) {
    t.disabled = false;
    status('Bereit');
    toast(errText(x), 'error', 6000);
  }
});

/* Start über Desktop-Verknüpfung (--launch=<id>) */
function bindLaunchRequests() {
  const go2 = id => {
    if (!byId(id)) return;
    toast(`Starte ${byId(id).name}…`, 'info');
    play(id);
  };
  if (api.onLaunchReq) api.onLaunchReq(go2);
  if (api.onBackupsChanged) api.onBackupsChanged(id => { if (view === 'inst' && cur === id && itab === 'worlds') renderInst(); });
  if (api.pendingLaunch) api.pendingLaunch().then(id => id && setTimeout(() => go2(id), 600)).catch(() => {});
}

/* ───────── Modpack-Werkzeuge: Auswahl, Sperren, Abhängigkeiten, Sicherungspunkte, Aufräumen ───────── */
let selMode = false, selKey = '';
const sel = new Set();
let depsRes = null;
const itemKey = m => m.dir + '|' + m.file;
const pinKey = m => m.projectId || m.file.replace(/\.disabled$/, '');
const isPinned = m => ((byId(cur) || {}).pins || []).includes(pinKey(m));
const LOCK = '<svg class="ico14" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const UNLOCK = '<svg class="ico14" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>';

/* Wird bei jedem Neuaufbau des Inhalt-Tabs aufgerufen */
function modToolsReset() {
  const k = cur + '|' + ikind;
  if (k !== selKey) {
    selKey = k;
    selMode = false;
    sel.clear();
    depsRes = null;
  }
}

function modToolbarHtml() {
  return `${ikind === 'mod' ? '<button class="chip btn sm" data-mdeps title="Fehlende Abhängigkeiten und Konflikte finden">Abhängigkeiten</button>' : ''}
    <button class="chip btn sm${selMode ? ' on' : ''}" data-msel title="Mehrere Einträge auf einmal bearbeiten">${selMode ? 'Auswahl beenden' : 'Auswählen'}</button>
    <button class="chip btn sm" data-mmore title="Weitere Werkzeuge">Mehr ▾</button>`;
}

function rowSelHtml(m) {
  if (!selMode) return '';
  return `<label class="rsel"><input type="checkbox" data-msel1="${esc(itemKey(m))}"${sel.has(itemKey(m)) ? ' checked' : ''}><i></i></label>`;
}
function rowPinHtml(m) {
  if (ikind !== 'mod') return '';
  const on = isPinned(m);
  return `<button class="act sec ico-only${on ? ' pinned' : ''}" data-mpin="${esc(itemKey(m))}" title="${on ? 'Update-Sperre aufheben' : 'Version sperren: wird bei Updates übersprungen'}">${on ? LOCK : UNLOCK}</button>`;
}
function rowTagsHtml(m) {
  return ikind === 'mod' && isPinned(m) ? ' <span class="tag dim">Gesperrt</span>' : '';
}

function selBarHtml(visible) {
  if (!selMode) return '';
  const n = sel.size;
  return `<div class="selbar"><b>${n} ausgewählt</b>
    <button class="chip btn sm" data-mselall>${visible && n >= visible ? 'Keine' : 'Alle'}</button><span class="grow"></span>
    ${ikind === 'mod' ? `<button class="chip btn sm" data-mbatch="on"${n ? '' : ' disabled'}>Aktivieren</button><button class="chip btn sm" data-mbatch="off"${n ? '' : ' disabled'}>Deaktivieren</button>` : ''}
    <button class="chip danger sm" data-mbatch="rm"${n ? '' : ' disabled'}>Entfernen</button></div>`;
}
function paintSelBar() {
  const box = $('#selbar');
  if (!box) return;
  const visible = instItems.filter(instMatch).length;
  box.innerHTML = selBarHtml(visible);
}

/* Abhängigkeiten */
function depsHtml() {
  const r = depsRes;
  if (!r) return '';
  if (r.loading) return '<div class="panel pad depsp"><div class="set"><div><h3>Prüfe Abhängigkeiten…</h3><p>Die Mods werden mit Modrinth abgeglichen</p></div></div></div>';
  const ok = !r.missing.length && !r.disabled.length && !r.conflicts.length;
  const by = l => 'Benötigt von ' + l.slice(0, 3).join(', ') + (l.length > 3 ? ` und ${l.length - 3} weiteren` : '');
  return `<div class="panel pad depsp${ok ? ' ok' : ''}">
    <div class="set"><div><h3>${ok ? 'Alles in Ordnung' : 'Probleme gefunden'}</h3><p>${r.checked} Mods geprüft${r.unknown ? ` · ${r.unknown} nicht auf Modrinth (nicht prüfbar)` : ''}</p></div>
      <div class="ctl">${r.missing.length > 1 ? '<button class="chip play sm" data-mdepall>Alle installieren</button>' : ''}<button class="chip btn sm" data-mdepx>Schließen</button></div></div>
    ${r.missing.map(m => `<div class="row-i">${m.icon ? `<img class="ico" src="${esc(m.icon)}" alt="">` : `<span class="ico wph">?</span>`}
      <div class="info"><h3>${esc(m.title)} <span class="tag warn">Fehlt</span></h3><p>${esc(by(m.by))}</p></div>
      <div class="btns"><button class="act" data-mdepi="${esc(m.id)}">Installieren</button></div></div>`).join('')}
    ${r.disabled.map(m => `<div class="row-i"><span class="ico wph">!</span>
      <div class="info"><h3>${esc(m.title)} <span class="tag warn">Deaktiviert</span></h3><p>${esc(by(m.by))}</p></div>
      <div class="btns"><button class="act" data-mdepon="${esc(m.file)}">Aktivieren</button></div></div>`).join('')}
    ${r.conflicts.map(c => `<div class="row-i"><span class="ico wph">×</span>
      <div class="info"><h3>${esc(c.a)} und ${esc(c.b)} <span class="tag bad">Inkompatibel</span></h3><p>Diese Mods vertragen sich laut Modrinth nicht. Deaktiviere einen der beiden.</p></div>
      <div class="btns"><button class="act sec" data-mdepoff="${esc(c.fileB)}">${esc(c.b)} aus</button></div></div>`).join('')}
  </div>`;
}
function paintDeps() {
  const box = $('#deps');
  if (box) box.innerHTML = depsHtml();
}
async function runDeps() {
  depsRes = { loading: true };
  paintDeps();
  try {
    depsRes = await api.checkDeps(cur);
    const n = depsRes.missing.length + depsRes.disabled.length + depsRes.conflicts.length;
    status(n ? `${n} Problem${n > 1 ? 'e' : ''} mit Abhängigkeiten` : 'Alle Abhängigkeiten erfüllt');
  } catch (e) {
    depsRes = null;
    toast(errText(e), 'error');
  }
  paintDeps();
}
async function installDep(id) {
  const m = depsRes && depsRes.missing.find(x => x.id === id);
  if (!m) return;
  status(`Installiere ${m.title}…`);
  await api.install({ mod: { id: m.id, title: m.title, description: m.description, icon: m.icon, author: '' }, instId: cur, kind: 'mod' });
}

/* Sicherungspunkte und Aufräumen im Einstellungs-Tab */
async function paintSnaps() {
  const box = $('#snapbox');
  if (!box) return;
  const id = cur;
  let snaps = [], clean = [];
  try { [snaps, clean] = await Promise.all([api.snapList(id), api.cleanInfo(id)]); } catch {}
  if (!$('#snapbox') || cur !== id) return;
  const junk = clean.reduce((a, c) => a + c.size, 0);
  $('#snapbox').innerHTML = `
    <h2 class="subh">Sicherungspunkte</h2>
    <p class="hint">Ein Sicherungspunkt speichert Mods, Konfiguration und Mod-Infos. ${CFG.snapAuto ? 'Vor Mod-Updates wird automatisch einer angelegt.' : ''} Beim Wiederherstellen wird vorher der aktuelle Stand gesichert.</p>
    <div class="toolbar"><input id="snaplabel" class="search" maxlength="80" placeholder="Name, z. B. Vor Shader-Test" spellcheck="false"><button class="chip play sm" data-msnapnew>Sicherungspunkt erstellen</button></div>
    <div class="rows">${snaps.length ? snaps.map(x => `<div class="row-i"><span class="ico wph">${x.auto ? 'A' : 'S'}</span>
      <div class="info"><h3>${esc(x.label)} <span class="tag dim">${x.mods} Mods</span> <span class="tag dim">${sizeFmt(x.size)}</span>${x.auto ? ' <span class="tag dim">Automatisch</span>' : ''}</h3><p>${dtFmt(x.at)}</p></div>
      <div class="btns"><button class="act" data-msnapres="${esc(x.id)}">Wiederherstellen</button><button class="act rm" data-msnapdel="${esc(x.id)}">Löschen</button></div></div>`).join('') : '<div class="empty sm">Noch keine Sicherungspunkte.</div>'}</div>
    <h2 class="subh">Aufräumen</h2>
    <div class="panel"><div class="set"><div><h3>Temporäre Dateien</h3><p>${clean.length ? clean.map(c => `${esc(c.label)} ${sizeFmt(c.size)}`).join(' · ') : 'Nichts zum Aufräumen'}</p></div>
      <div class="ctl"><button class="chip btn sm" data-mclean${junk ? '' : ' disabled'}>${junk ? sizeFmt(junk) + ' freigeben' : 'Sauber'}</button></div></div></div>`;
}

function copyModList() {
  const i = byId(cur);
  const on = instItems.filter(m => !m.disabled).sort((a, b) => a.title.localeCompare(b.title));
  const off = instItems.filter(m => m.disabled);
  const txt = `# ${i.name} (${meta(i)})\n\n${on.map(m => `- ${m.title}${m.title !== m.file ? ` (${m.file})` : ''}`).join('\n')}${off.length ? `\n\nDeaktiviert:\n${off.map(m => `- ${m.title}`).join('\n')}` : ''}\n`;
  api.copyText(txt);
  toast(`Liste mit ${instItems.length} Einträgen kopiert`, 'ok');
}

function moreMenu(anchor) {
  openMenu(anchor, [
    { label: 'Liste kopieren', sub: 'Als Markdown, z. B. für Discord', act: copyModList },
    { label: 'Sicherungspunkt erstellen', sub: 'Mods und Konfiguration sichern', act: () => quickSnap() },
    { label: 'Sicherungspunkte verwalten', act: () => openSnapsTab() },
    '-',
    ...(ikind === 'mod' ? [{ label: 'Alle Sperren aufheben', act: () => setPins([]) }] : []),
    { label: 'Ordner öffnen', act: () => api.openInstFolder(cur) }
  ], { align: 'right' });
}
async function quickSnap(label) {
  try {
    status('Erstelle Sicherungspunkt…');
    await api.snapCreate({ id: cur, label: label || 'Manuell' });
    toast('Sicherungspunkt erstellt', 'ok');
    status('Bereit');
  } catch (e) {
    toast(errText(e), 'error');
  }
}
function openSnapsTab() {
  go('inst', cur, false, 'settings');
  const t0 = Date.now();
  const wait = () => {
    const b = $('#snapbox h2');
    if (b) return b.scrollIntoView({ behavior: CFG.anim ? 'smooth' : 'auto', block: 'start' });
    if (Date.now() - t0 < 3000) setTimeout(wait, 80);
  };
  wait();
}
async function setPins(pins) {
  await api.updateInstance({ id: cur, patch: { pins } });
  await refresh();
  refreshInstRows();
}

async function batch(kind) {
  const items = instItems.filter(m => sel.has(itemKey(m)));
  if (!items.length) return;
  if (kind === 'rm') {
    if (!(await ask('Einträge entfernen', `${items.length} Einträge werden gelöscht. Vorher wird ein Sicherungspunkt angelegt.`, 'Entfernen'))) return;
    try { await api.snapCreate({ id: cur, label: `Vor dem Entfernen von ${items.length} Einträgen`, auto: true }); } catch {}
  }
  let n = 0;
  for (const m of items) {
    try {
      if (kind === 'rm') await api.remove({ instId: cur, file: m.file, dir: m.dir });
      else if ((kind === 'on') === m.disabled) await api.toggle({ instId: cur, dir: m.dir, file: m.file });
      else continue;
      n++;
      status(`${n}/${items.length}…`);
    } catch {}
  }
  sel.clear();
  toast(`${n} ${kind === 'rm' ? 'entfernt' : kind === 'on' ? 'aktiviert' : 'deaktiviert'}`, 'ok');
  status('Bereit');
  renderInst();
}

document.addEventListener('change', e => {
  const c = e.target.closest('[data-msel1]');
  if (!c) return;
  c.checked ? sel.add(c.dataset.msel1) : sel.delete(c.dataset.msel1);
  c.closest('.row-i').classList.toggle('picked', c.checked);
  paintSelBar();
});

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-mdeps],[data-msel],[data-mmore],[data-mselall],[data-mbatch],[data-mpin],[data-mdepx],[data-mdepi],[data-mdepall],[data-mdepon],[data-mdepoff],[data-msnapnew],[data-msnapres],[data-msnapdel],[data-mclean]');
  if (!t) {
    /* Im Auswahlmodus schaltet ein Klick auf die Zeile die Auswahl um */
    const row = selMode && e.target.closest('#instrows .row-i');
    if (row && !e.target.closest('button,label,input')) {
      const c = row.querySelector('[data-msel1]');
      if (c) {
        c.checked = !c.checked;
        c.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    return;
  }
  const d = t.dataset;
  try {
    if (d.mdeps != null) return runDeps();
    if (d.mdepx != null) { depsRes = null; return paintDeps(); }
    if (d.mmore != null) return moreMenu(t);
    if (d.msel != null) {
      selMode = !selMode;
      sel.clear();
      return renderInst();
    }
    if (d.mselall != null) {
      const vis = instItems.filter(instMatch).map(itemKey);
      if (vis.every(k => sel.has(k))) vis.forEach(k => sel.delete(k));
      else vis.forEach(k => sel.add(k));
      refreshInstRows();
      return;
    }
    if (d.mbatch) return batch(d.mbatch);
    if (d.mpin) {
      const m = instItems.find(x => itemKey(x) === d.mpin);
      if (!m) return;
      const pins = new Set((byId(cur) || {}).pins || []);
      const k = pinKey(m);
      pins.has(k) ? pins.delete(k) : pins.add(k);
      if (pins.has(k)) {
        updates = updates.filter(u => u.projectId !== k && u.file !== m.file);
        if ($('#upd')) $('#upd').innerHTML = updatesHtml();
      }
      await setPins([...pins]);
      return status(pins.has(k) ? `${m.title}: Updates gesperrt` : `${m.title}: Sperre aufgehoben`);
    }
    if (d.mdepi) {
      t.disabled = true;
      await installDep(d.mdepi);
      toast('Installiert', 'ok');
      await renderInst();
      return runDeps();
    }
    if (d.mdepall != null) {
      t.disabled = true;
      for (const m of depsRes.missing) await installDep(m.id);
      toast(`${depsRes.missing.length} Abhängigkeiten installiert`, 'ok');
      await renderInst();
      return runDeps();
    }
    if (d.mdepon || d.mdepoff) {
      await api.toggle({ instId: cur, dir: 'mods', file: d.mdepon || d.mdepoff });
      await renderInst();
      return runDeps();
    }
    if (d.msnapnew != null) {
      t.disabled = true;
      await quickSnap(($('#snaplabel') || {}).value || '');
      return paintSnaps();
    }
    if (d.msnapres) {
      if (!(await ask('Sicherungspunkt wiederherstellen', 'Mods und Konfiguration werden auf diesen Stand zurückgesetzt. Der aktuelle Stand wird vorher automatisch gesichert. Welten bleiben unverändert.', 'Wiederherstellen'))) return;
      status('Stelle wieder her…');
      await api.snapRestore({ id: cur, sid: d.msnapres });
      updates = [];
      toast('Sicherungspunkt wiederhergestellt', 'ok');
      status('Bereit');
      return paintSnaps();
    }
    if (d.msnapdel) {
      if (!(await ask('Sicherungspunkt löschen', 'Der Sicherungspunkt wird endgültig gelöscht.', 'Löschen'))) return;
      await api.snapDelete({ id: cur, sid: d.msnapdel });
      return paintSnaps();
    }
    if (d.mclean != null) {
      if (!(await ask('Aufräumen', 'Logs, Crash-Reports und Caches dieses Modpacks werden gelöscht. Welten, Mods und Einstellungen bleiben erhalten.', 'Aufräumen'))) return;
      const freed = await api.cleanRun({ id: cur });
      toast(`${sizeFmt(freed)} freigegeben`, 'ok');
      return paintSnaps();
    }
  } catch (x) {
    t.disabled = false;
    status('Bereit');
    toast(errText(x), 'error', 6000);
  }
});

if (api.onSnapsChanged) api.onSnapsChanged(id => { if (view === 'inst' && cur === id && itab === 'settings') paintSnaps(); });

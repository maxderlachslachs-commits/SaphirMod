/* Import aus anderen Launchern, Fenstergröße pro Modpack, geteilte Ordner */

const LI_BUCKETS = [
  ['mods', 'Mods', true],
  ['config', 'Konfiguration', true],
  ['options', 'Optionen & Serverliste', true],
  ['saves', 'Welten', true],
  ['resourcepacks', 'Ressourcenpakete', true],
  ['shaderpacks', 'Shader', true],
  ['screenshots', 'Screenshots', false]
];
const LI_LOADER = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', vanilla: 'Vanilla' };
const liErr = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

let liState = null;

function liClose() {
  const m = $('#limodal');
  hideEl(m);
  liState = null;
}

function liShell(inner) {
  $('#libox').innerHTML = inner;
  $('#limodal').onclick = e => { if (e.target.id === 'limodal') liClose(); };
}

async function openLauncherImport() {
  liState = { step: 'scan' };
  showEl($('#limodal'));
  liShell(`<h2>Aus anderem Launcher importieren</h2><p class="hint">Suche nach Prism Launcher, MultiMC, ATLauncher und CurseForge…</p>
    <div class="row"><button class="chip btn" id="li-x">Abbrechen</button></div>`);
  $('#li-x').onclick = liClose;
  let found = [];
  try { found = await api.liScan(); } catch (e) { err(e); }
  if (!liState) return;
  liStepPick(found);
}

function liStepPick(found) {
  liShell(`<h2>Aus anderem Launcher importieren</h2>
    <p class="hint">Mods, Einstellungen und Welten werden kopiert. Der Original-Launcher bleibt unverändert. Modrinth App wird nicht unterstützt, weil sie ihre Daten in einer Datenbank ablegt.</p>
    <div class="rows" id="li-found">${found.length ? found.map((f, i) => `
      <div class="row-i"><div style="flex:1;min-width:0"><b>${esc(f.name)}</b><div class="hint" style="margin:0;overflow:hidden;text-overflow:ellipsis">${esc(f.root)}</div></div>
      <span class="swl">${f.count} Instanz${f.count === 1 ? '' : 'en'}</span><button class="chip play sm" data-li="${i}">Wählen</button></div>`).join('') : '<p class="hint">Es wurde kein Launcher automatisch gefunden. Wähle den Ordner manuell aus.</p>'}</div>
    <div class="row"><button class="chip btn" id="li-x">Abbrechen</button><button class="chip btn" id="li-dir">Ordner wählen…</button></div>`);
  $('#li-x').onclick = liClose;
  $('#li-dir').onclick = async () => {
    try {
      const f = await api.liPick();
      if (f) liStepList(f);
    } catch (e) { err(e); }
  };
  document.querySelectorAll('[data-li]').forEach(b => { b.onclick = () => liStepList(found[+b.dataset.li]); });
}

async function liStepList(l) {
  liShell(`<h2>${esc(l.name)}</h2><p class="hint">Lade Instanzen…</p><div class="row"><button class="chip btn" id="li-x">Abbrechen</button></div>`);
  $('#li-x').onclick = liClose;
  let list = [];
  try { list = await api.liList({ kind: l.kind, root: l.root }); } catch (e) { err(e); return liStepPick([l]); }
  if (!liState) return;
  const sel = {};
  LI_BUCKETS.forEach(([k, , on]) => { sel[k] = on; });
  sel.ram = true;
  sel.jvm = false;
  const picked = new Set();
  const draw = () => {
    liShell(`<h2>${esc(l.name)}</h2>
      <p class="hint">Wähle die Instanzen, die übernommen werden sollen.</p>
      <div class="rows" id="li-list" style="max-height:300px;overflow-y:auto">${list.map((x, i) => `
        <label class="row-i" style="cursor:${x.ok ? 'pointer' : 'default'};opacity:${x.ok ? 1 : .55}">
          <input type="checkbox" data-pick="${i}" ${x.ok ? '' : 'disabled'} ${picked.has(i) ? 'checked' : ''} style="accent-color:var(--acc);width:18px;height:18px">
          <div style="flex:1;min-width:0"><b>${esc(x.name)}</b>
            <div class="hint" style="margin:0">${x.mc ? esc(x.mc) + ' · ' + esc(LI_LOADER[x.loader] || x.loader) : 'Keine Minecraft-Version'}${x.counts && x.counts.mods ? ' · ' + x.counts.mods + ' Mods' : ''}${x.counts && x.counts.saves ? ' · ' + x.counts.saves + ' Welten' : ''}</div>
            ${(x.warnings || []).map(w => `<div class="hint" style="margin:0;color:#ffb347">${esc(w)}</div>`).join('')}</div>
        </label>`).join('')}</div>
      <div class="lbl">Was soll kopiert werden?</div>
      <div class="seg" id="li-b">${LI_BUCKETS.map(([k, n]) => `<button data-b="${k}" class="${sel[k] ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="seg" id="li-o"><button data-b="ram" class="${sel.ram ? 'on' : ''}">RAM-Einstellung</button><button data-b="jvm" class="${sel.jvm ? 'on' : ''}">JVM-Argumente</button></div>
      <p class="hint" style="margin:0">Java-Pfade werden nie übernommen. SaphirMod wählt die passende Java-Version selbst.</p>
      <div class="row"><button class="chip btn" id="li-back">Zurück</button><button class="chip play" id="li-go" ${picked.size ? '' : 'disabled'}>${picked.size ? picked.size + ' importieren' : 'Importieren'}</button></div>`);
    $('#li-back').onclick = () => liStepPick([l]);
    document.querySelectorAll('[data-pick]').forEach(c => {
      c.onchange = () => { c.checked ? picked.add(+c.dataset.pick) : picked.delete(+c.dataset.pick); draw(); };
    });
    document.querySelectorAll('#li-b [data-b],#li-o [data-b]').forEach(b => {
      b.onclick = () => { sel[b.dataset.b] = !sel[b.dataset.b]; b.classList.toggle('on', sel[b.dataset.b]); };
    });
    $('#li-go').onclick = async () => {
      const go1 = $('#li-go');
      go1.disabled = true;
      let n = 0;
      let last = null;
      const failed = [];
      const todo = [...picked].sort((a, b) => a - b);
      for (const i of todo) {
        go1.textContent = `Importiere ${++n}/${todo.length}…`;
        try {
          last = await api.liImport({ kind: l.kind, root: l.root, ref: list[i].ref, sel });
          for (const w of last.warnings || []) toast(`${last.name}: ${w}`, 'error', 6000);
        } catch (e) {
          failed.push(`${list[i].name}: ${liErr(e)}`);
        }
      }
      liClose();
      await instChanged();
      if (n - failed.length > 0) toast(`${n - failed.length} Modpack${n - failed.length === 1 ? '' : 's'} importiert`, 'ok');
      if (failed.length) toast('Fehlgeschlagen: ' + failed.join(' | '), 'error', 9000);
      if (n === 1 && last && !failed.length) go('inst', last.id);
    };
  };
  draw();
}

/* ───────── Fenstergröße pro Modpack ───────── */
function winRowHtml(i, s) {
  const own = !!i.win;
  const w = own ? i.win.w : +s.width || 854;
  const h = own ? i.win.h : +s.height || 480;
  const fs = own ? !!i.win.fs : !!s.fullscreen;
  const num = (id, v) => `<input class="search" id="${id}" type="number" min="240" max="7680" value="${v}" style="width:84px;flex:none" ${own ? '' : 'disabled'}>`;
  return `<div class="set"><div><h3>Fenstergröße</h3><p id="iwintxt">${own ? 'Eigene Größe für dieses Modpack' : `Nutzt die globale Einstellung (${w} × ${h}${fs ? ', Vollbild' : ''})`}</p></div>
    <div class="ctl"><span class="swl">Global</span><label class="switch"><input type="checkbox" id="iwing"${own ? '' : ' checked'}><i></i></label>
      ${num('iw', w)}<span class="swl">×</span>${num('ih', h)}
      <span class="swl">Vollbild</span><label class="switch"><input type="checkbox" id="iwfs"${fs ? ' checked' : ''}${own ? '' : ' disabled'}><i></i></label></div></div>`;
}

function bindWin(i) {
  const g = $('#iwing');
  if (!g) return;
  const save = async () => {
    const own = !g.checked;
    ['#iw', '#ih', '#iwfs'].forEach(q => { $(q).disabled = !own; });
    try {
      await api.updateInstance({ id: i.id, patch: { win: own ? { w: +$('#iw').value, h: +$('#ih').value, fs: $('#iwfs').checked } : null } });
      await refresh();
      status('Gespeichert');
    } catch (e) { err(e); }
  };
  [g, $('#iw'), $('#ih'), $('#iwfs')].forEach(el => { el.onchange = save; });
}

/* ───────── Geteilte Ordner ───────── */
const SHARE_LABEL = { saves: 'Welten', resourcepacks: 'Ressourcenpakete', shaderpacks: 'Shader', screenshots: 'Screenshots' };

async function paintShare(i) {
  const box = $('#sharebox');
  if (!box) return;
  let info;
  try { info = await api.shareInfo(i.id); } catch { return; }
  if (!$('#sharebox') || cur !== i.id) return;
  box.innerHTML = `<div class="set col"><div><h3>Ordner teilen</h3><p>Nutzt Welten, Ressourcenpakete, Shader oder Screenshots gemeinsam mit einem anderen Modpack. Änderungen gelten dann für beide.</p></div>
    <div class="rows">${info.folders.map(f => {
      const blocked = f.usedBy.length;
      return `<div class="row-i"><div style="flex:1;min-width:0"><b>${SHARE_LABEL[f.name]}</b>
        <div class="hint" style="margin:0">${blocked ? 'Wird von „' + esc(f.usedBy.join('“, „')) + '“ mitgenutzt' : f.from ? 'Geteilt mit „' + esc(f.from.name) + '“' : 'Eigener Ordner'}</div></div>
        <select class="chip" data-share="${f.name}" ${blocked ? 'disabled' : ''} style="max-width:220px">
          <option value="">Nicht teilen</option>
          ${info.others.map(o => `<option value="${esc(o.id)}" ${f.from && f.from.id === o.id ? 'selected' : ''} ${o.shared[f.name] ? 'disabled' : ''}>${esc(o.name)}${o.shared[f.name] ? ' (nutzt selbst geteilt)' : ''}</option>`).join('')}
        </select></div>`;
    }).join('')}</div></div>`;
  box.querySelectorAll('[data-share]').forEach(sel => {
    const prev = sel.value;
    sel.onchange = async () => {
      const name = sel.dataset.share;
      const src = sel.value;
      try {
        if (src) {
          if (!(await ask('Ordner teilen', `„${SHARE_LABEL[name]}“ dieses Modpacks wird durch eine Verknüpfung ersetzt. Vorhandener Inhalt bleibt als Sicherung im Modpack-Ordner (Endung „.vorher“) erhalten.`, 'Teilen'))) { sel.value = prev; return; }
        } else if (!(await ask('Teilen beenden', `Der Ordner „${SHARE_LABEL[name]}“ wird als eigene Kopie in dieses Modpack übernommen.`, 'Beenden'))) { sel.value = prev; return; }
        const r = await api.shareSet({ id: i.id, name, src, copy: true });
        await refresh();
        toast(src ? (r && r.backup ? `Geteilt. Bisheriger Inhalt: ${r.backup}` : 'Ordner wird jetzt geteilt') : 'Teilen beendet', 'ok');
      } catch (e) {
        err(e);
      }
      paintShare(i);
    };
  });
}

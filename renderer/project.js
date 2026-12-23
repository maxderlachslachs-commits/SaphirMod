/* ───────── Entdecken › Projekt-Detailseite (direkt im Fenster statt Dialog) ─────────
   Aufbau angelehnt an Modrinth: Kopf mit Installieren, Galerie, Beschreibung/Versionen
   und rechts Kompatibilität, Team, Links und Details. */

const PD = {
  tab: 'desc',
  vfit: true,
  vq: '',
  vshow: 40,
  vopen: new Set(),
  mcAll: false,
  scroll: 0,
  gi: 0
};
const PICON = {
  back: '<svg viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  dl: '<svg viewBox="0 0 24 24"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10.1A4.4 4.4 0 0112 7.3a4.4 4.4 0 017.5 2.6C19.5 15.4 12 20 12 20z"/></svg>',
  caret: '<svg viewBox="0 0 12 8"><path d="M1 1l5 5 5-5"/></svg>',
  img: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M20 16l-5-5-8 8"/></svg>',
  doc: '<svg viewBox="0 0 24 24"><rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/></svg>',
  layers: '<svg viewBox="0 0 24 24"><path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5"/></svg>',
  check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/></svg>',
  team: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 5a3.5 3.5 0 010 6.5M18 14.5c2.2.7 3.5 2.6 3.5 5.5"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4.5 4.5 0 006.4 0l3-3a4.5 4.5 0 00-6.4-6.4l-1.2 1.2M14 10a4.5 4.5 0 00-6.4 0l-3 3a4.5 4.5 0 006.4 6.4l1.2-1.2"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.1"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4.5h5.5V10M19.5 4.5L11 13M17 14v4.5a1 1 0 01-1 1H5.5a1 1 0 01-1-1V8a1 1 0 011-1H10"/></svg>',
  client: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M8.5 20h7M12 16v4"/></svg>',
  server: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="16" height="6.5" rx="1.8"/><path d="M8 7.25h.1M8 16.75h.1"/></svg>',
  mr: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 109 9M12 7.5a4.5 4.5 0 104.5 4.5M21 12l-6.5 1.6M12 3c2 0 4 .7 5.5 2"/></svg>',
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 3L5.5 13.5H12L11 21l7.5-10.5H12z"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};
const PTYPE = { mod: 'Mod', modpack: 'Modpack', resourcepack: 'Texturepack', datapack: 'Datenpaket', shader: 'Shader', plugin: 'Plugin' };
const PLD = {
  fabric: ['Fabric', '#dbb69b'], forge: ['Forge', '#959eef'], neoforge: ['NeoForge', '#f99e6b'], quilt: ['Quilt', '#c796f9'],
  minecraft: ['Vanilla', '#7be39a'], datapack: ['Datenpaket', '#7be39a'], iris: ['Iris', '#8b8bff'], optifine: ['OptiFine', '#ff8a80'],
  canvas: ['Canvas', '#4ec9b0'], vanilla: ['Vanilla', '#7be39a'], liteloader: ['LiteLoader', '#7ab8ff'], rift: ['Rift', '#ff9a8a'],
  bukkit: ['Bukkit', '#f6a96b'], paper: ['Paper', '#f4f4f4'], spigot: ['Spigot', '#f7b267'], velocity: ['Velocity', '#4fc1ff']
};
const ENV = { required: ['Erforderlich', 'ok'], optional: ['Optional', 'opt'], unsupported: ['Nicht unterstützt', 'bad'], unknown: ['Unbekannt', 'unk'] };
const dDate = iso => (iso ? new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

/* ── Markdown → sicheres HTML (Allowlist, keine Skripte/Styles/iframes) ── */
const MD_TAGS = new Set(['a', 'abbr', 'b', 'blockquote', 'br', 'center', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'picture', 'pre', 's', 'small', 'source', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul', 'figure', 'figcaption', 'font', 'section', 'article']);
const MD_DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'link', 'meta', 'base', 'svg', 'math', 'video', 'audio', 'noscript', 'template', 'frame', 'frameset']);
const MD_ATTR = { a: ['href', 'title'], img: ['src', 'alt', 'title', 'width', 'height'], source: ['srcset', 'media'], td: ['colspan', 'rowspan', 'align'], th: ['colspan', 'rowspan', 'align'], ol: ['start'], details: ['open'], p: ['align'], div: ['align'], h1: ['align'], h2: ['align'], h3: ['align'] };
const safeUrl = (u, img) => {
  u = String(u || '').trim();
  if (/^https?:\/\//i.test(u)) return u.replace(/^http:/i, 'https:');
  if (!img && /^#/.test(u)) return u;
  return '';
};
function ytId(src) {
  const m = String(src || '').match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=)|youtu\.be\/)([\w-]{6,})/);
  return m ? m[1] : '';
}
function mdToHtml(src) {
  let raw = '';
  try {
    raw = window.marked ? window.marked.parse(String(src || ''), { gfm: true, breaks: false, async: false }) : esc(src).replace(/\n/g, '<br>');
  } catch {
    raw = esc(src).replace(/\n/g, '<br>');
  }
  const doc = new DOMParser().parseFromString(`<div id="r">${raw}</div>`, 'text/html');
  const root = doc.getElementById('r');
  const walk = el => {
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 8) { n.remove(); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toLowerCase();
      if (tag === 'iframe') {
        const id = ytId(n.getAttribute('src'));
        if (id) {
          const a = doc.createElement('a');
          a.className = 'mdvid';
          a.setAttribute('href', `https://www.youtube.com/watch?v=${id}`);
          a.innerHTML = `<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="YouTube-Video"><span>▶ Video auf YouTube ansehen</span>`;
          n.replaceWith(a);
        } else n.remove();
        continue;
      }
      if (MD_DROP.has(tag)) { n.remove(); continue; }
      if (!MD_TAGS.has(tag)) {
        walk(n);
        n.replaceWith(...n.childNodes);
        continue;
      }
      const keep = MD_ATTR[tag] || [];
      for (const at of [...n.attributes]) {
        const k = at.name.toLowerCase();
        if (!keep.includes(k)) n.removeAttribute(at.name);
      }
      if (n.hasAttribute('align')) {
        const v = n.getAttribute('align').toLowerCase();
        n.removeAttribute('align');
        if (['center', 'right', 'left'].includes(v)) n.classList.add('al-' + v);
      }
      if (tag === 'center') n.classList.add('al-center');
      if (tag === 'a') {
        const u = safeUrl(n.getAttribute('href'));
        if (u) n.setAttribute('href', u);
        else n.removeAttribute('href');
      }
      if (tag === 'img') {
        const u = safeUrl(n.getAttribute('src'), true);
        if (!u) { n.remove(); continue; }
        n.setAttribute('src', u);
        n.setAttribute('loading', 'lazy');
        n.setAttribute('decoding', 'async');
        n.setAttribute('referrerpolicy', 'no-referrer');
        for (const d of ['width', 'height']) {
          const v = n.getAttribute(d);
          if (v && !/^\d{1,4}%?$/.test(v)) n.removeAttribute(d);
        }
      }
      if (tag === 'source') {
        const ss = String(n.getAttribute('srcset') || '').split(',').map(x => x.trim().split(/\s+/)).filter(x => safeUrl(x[0], true)).map(x => x.join(' ')).join(', ');
        if (ss) n.setAttribute('srcset', ss);
        else { n.remove(); continue; }
      }
      walk(n);
    }
  };
  walk(root);
  return root.innerHTML;
}
/* Kaputte Bilder in der Beschreibung nicht als „Broken Image“ anzeigen, sondern sanft ausblenden */
function fixMdImages(box) {
  box.querySelectorAll('img').forEach(img => {
    const done = () => img.classList.add('ld');
    if (img.complete && img.naturalWidth) return done();
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', () => {
      const alt = (img.getAttribute('alt') || '').trim();
      const a = img.closest('a');
      if (alt && a && !a.textContent.trim()) {
        const s = document.createElement('span');
        s.className = 'mdalt';
        s.textContent = alt;
        img.replaceWith(s);
      } else img.remove();
    }, { once: true });
  });
}

/* ── Versionen gruppieren: 1.21, 1.21.1, … → 1.21.x ── */
function groupMc(list) {
  const rel = list.filter(v => /^\d+\.\d+(\.\d+)?$/.test(v));
  const src = rel.length ? rel : list;
  const num = v => (v.match(/\d+/g) || []).map(Number);
  const cmp = (a, b) => {
    const x = num(a), y = num(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0);
    return 0;
  };
  const order = [];
  const groups = new Map();
  for (const v of rel.length ? [...src].sort(cmp) : [...src].reverse()) {
    const m = v.match(/^(\d+\.\d+)(?:\.\d+)?$/);
    const k = m ? m[1] : v;
    if (!groups.has(k)) { groups.set(k, []); order.push(k); }
    groups.get(k).push(v);
  }
  return order.map(k => {
    const g = groups.get(k);
    return { label: g.length > 1 ? k + '.x' : g[0], title: g.join(', ') };
  });
}
const shortMc = list => {
  const g = groupMc(list || []);
  return g.length > 3 ? `${g[0].label} – ${g[g.length - 1].label}` : g.map(x => x.label).join(', ');
};

/* ── Öffnen / Schließen ── */
async function openDetail(i) {
  const m = results[i];
  if (!m) return;
  const v = $('#view');
  const list = v.querySelector('.dsc');
  if (!list) return;
  PD.scroll = v.scrollTop;
  PD.tab = 'desc';
  PD.vfit = dtype !== 'modpack';
  PD.vq = '';
  PD.vshow = 40;
  PD.vopen.clear();
  PD.mcAll = false;
  const my = {};
  detail = { m, p: null, idx: i, tok: my, type: dtype };
  let box = v.querySelector('.pdx');
  if (box) box.remove();
  box = document.createElement('div');
  box.className = 'pdx';
  list.classList.add('dsc-out');
  box.innerHTML = detailHtml();
  list.after(box);
  list.hidden = true;
  v.scrollTop = 0;
  syncNav();
  try {
    const p = await api.project({ id: m.id, type: dtype, instId: cur });
    if (!detail || detail.tok !== my) return;
    detail.p = p;
    if (dtype !== 'modpack' && PD.vfit && !p.versions.some(x => x.fits)) PD.vfit = false;
    paintDetail(true);
  } catch {
    if (!detail || detail.tok !== my) return;
    const b = v.querySelector('.pdx .pdbody');
    if (b) b.innerHTML = '<div class="empty">Details konnten nicht geladen werden. <button class="chip btn sm" data-pdretry>Erneut versuchen</button></div>';
  }
}

function closeDetail() {
  if (!detail) return;
  detail = null;
  const v = $('#view');
  const box = v.querySelector('.pdx');
  const list = v.querySelector('.dsc');
  const done = () => {
    if (box) box.remove();
    if (list && list.isConnected) {
      list.hidden = false;
      list.classList.remove('dsc-out');
      list.classList.add('dsc-in');
      v.scrollTop = PD.scroll;
      setTimeout(() => list.classList.remove('dsc-in'), 420);
      const r = $('#results');
      if (r) {
        r.classList.add('static');
        r.innerHTML = resultsHtml();
        observeMore();
      }
    }
    syncNav();
  };
  if (box && CFG.anim) {
    box.classList.add('pdx-out');
    setTimeout(done, 170);
  } else done();
}

/* ── Rendering ── */
function installState() {
  const { m, p, type } = detail;
  if (type === 'modpack') return { label: 'Installieren', cls: '', has: false };
  const has = ids.has(m.id);
  if (has) return { label: 'Entfernen', cls: ' rm', has: true };
  if (p && !p.versions.some(v => v.fits)) return { label: 'Nicht kompatibel', cls: ' dis', has: false, off: true };
  return { label: 'Installieren', cls: '', has: false };
}

function headHtml() {
  const { m, p, type } = detail;
  const x = p || {};
  const title = x.title || m.title;
  const owner = (x.team && (x.team.find(t => t.owner) || x.team[0])) || null;
  const author = owner ? owner.name : m.author;
  const cats = (x.categories || m.cats || []).filter(c => !PLD[c]);
  const st = installState();
  const tgt = type !== 'modpack' && byId(cur);
  return `<section class="pdhead">
      <div class="pdicon">${x.icon || m.icon ? `<img src="${esc(x.icon || m.icon)}" alt="">` : tile({ name: title }, 'big')}</div>
      <div class="pdti">
        <h1>${esc(title)}</h1>
        ${author ? `<div class="pdby">von <b>${esc(author)}</b></div>` : ''}
        <p class="pdsum">${esc(x.description || m.description || '')}</p>
        <div class="pdtags"><span class="pt">${PICON.mr}Modrinth</span><span class="pt">${PICON.bolt}${esc(PTYPE[type] || cap(type))}</span>${cats.slice(0, 5).map(c => `<span class="pt">${esc(cap(c))}</span>`).join('')}</div>
      </div>
      <div class="pdact">
        <div class="pdstats"><span title="Downloads">${PICON.dl}${fmtDl(x.downloads != null ? x.downloads : m.downloads || 0)}</span>${x.followers != null ? `<span title="Follower">${PICON.heart}${fmtDl(x.followers)}</span>` : ''}</div>
        <div class="pdinst">
          <button class="act pdgo${st.cls}" data-pdinst${st.off ? ' disabled' : ''}>${st.has ? '' : PICON.dl}<span>${st.label}</span></button>
          <button class="act sec pddd" data-pdtab="vers" title="Version auswählen">${PICON.caret}</button>
        </div>
        ${tgt ? `<div class="pdtgt">für <b>${esc(tgt.name)}</b> · ${meta(tgt)}</div>` : ''}
      </div>
    </section>`;
}

function galleryHtml() {
  const g = (detail.p && detail.p.gallery) || [];
  if (!g.length) return '';
  return `<section class="pdgal">
      <div class="pdsh"><h3>${PICON.img}Galerie</h3><span>${g.length} ${g.length === 1 ? 'Bild' : 'Bilder'}</span></div>
      <div class="pdstrip">${g.map((x, n) => `<button class="pgi" data-pdgal="${n}" title="${esc(x.title || 'Bild ' + (n + 1))}">
        <img src="${esc(x.url)}" alt="" loading="lazy" decoding="async">${x.featured ? '<em>Featured</em>' : ''}${x.title ? `<span>${esc(x.title)}</span>` : ''}</button>`).join('')}</div>
    </section>`;
}

function filteredVersions() {
  const p = detail.p;
  const q = PD.vq.trim().toLowerCase();
  return p.versions.filter(v => (!PD.vfit || v.fits) && (!q || `${v.name} ${v.number} ${v.mc.join(' ')} ${v.loaders.join(' ')}`.toLowerCase().includes(q)));
}

function versionsHtml() {
  const p = detail.p;
  const isPack = detail.type === 'modpack';
  const tgt = p.target;
  const fitN = p.versions.filter(v => v.fits).length;
  const list = filteredVersions();
  const shown = list.slice(0, PD.vshow);
  let tools = `<div class="pvtool">
      ${!isPack && tgt ? `<div class="seg pvseg"><button class="${PD.vfit ? 'on' : ''}" data-pdvfit="1">Passend <small>${fitN}</small></button><button class="${PD.vfit ? '' : 'on'}" data-pdvfit="0">Alle <small>${p.versions.length}</small></button></div>` : ''}
      <label class="dsearch pvq">${DICON.search}<input id="pvq" placeholder="Version suchen…" value="${esc(PD.vq)}" autocomplete="off" spellcheck="false"></label>
    </div>
    ${!isPack && tgt ? `<p class="pvnote">Passend für <b>${esc(tgt.name)}</b> (${esc(LOADER[tgt.loader] || tgt.loader)} ${esc(tgt.mc)})${fitN ? '' : ' – keine kompatible Version gefunden.'}</p>` : ''}`;
  if (!PD.vfit && p.totalVersions > p.versions.length) tools += `<p class="pvnote">Angezeigt werden ${p.versions.length} von ${p.totalVersions} Versionen (die neuesten und alle passenden).</p>`;
  if (!list.length) return tools + '<div class="empty">Keine Versionen gefunden.</div>';
  return tools + `<div class="pvlist">${shown.map(v => {
    const open = PD.vopen.has(v.id);
    const canInst = isPack || v.fits;
    return `<div class="pv${open ? ' open' : ''}${v.fits || isPack ? '' : ' nofit'}">
      <div class="pvrow">
        <span class="vt ${esc(v.type)}" title="${esc(v.type)}">${esc((v.type || 'r').charAt(0).toUpperCase())}</span>
        <div class="pvn"><b>${esc(v.name || v.number)}</b><small>${esc(v.number)}${v.file ? ' · ' + esc(v.file) : ''}</small></div>
        <div class="pvc"><span title="${esc(v.mc.join(', '))}">${esc(shortMc(v.mc))}</span><small>${v.loaders.map(l => esc((PLD[l] || [cap(l)])[0])).join(', ')}</small></div>
        <div class="pvd"><span>${dDate(v.date)}</span><small>${PICON.dl}${fmtDl(v.downloads || 0)}${v.size ? ' · ' + fmtSize(v.size) : ''}</small></div>
        <div class="pvb">
          ${v.changelog ? `<button class="act sec sm pvcl" data-pdcl="${esc(v.id)}" title="Changelog">${PICON.chev}</button>` : ''}
          <button class="act sm" data-pdvinst="${esc(v.id)}"${canInst ? '' : ' disabled title="Nicht kompatibel mit dem gewählten Modpack"'}>${PICON.dl}Installieren</button>
        </div>
      </div>
      ${open && v.changelog ? `<div class="pvlog md">${mdToHtml(v.changelog)}</div>` : ''}
    </div>`;
  }).join('')}</div>${list.length > shown.length ? `<div class="more"><button class="chip btn" data-pdvmore>${list.length - shown.length} weitere Versionen</button></div>` : ''}`;
}

function sideHtml() {
  const p = detail.p;
  const card = (ico, t, body) => `<section class="pdcard">${ico ? `<h4>${ico}${t}</h4>` : ''}${body}</section>`;
  const mc = groupMc(p.gameVersions || []);
  const mcVis = PD.mcAll ? mc : mc.slice(0, 8);
  const lds = (p.loaders || []).filter(l => l !== 'minecraft' || p.type === 'resourcepack' || p.type === 'datapack');
  const envRow = (ico, label, v) => {
    const e = ENV[v] || ENV.unknown;
    return `<div class="penv"><span>${ico}${label}</span><b class="${e[1]}">${e[0]}</b></div>`;
  };
  let compat = '';
  if (mc.length) compat += `<div class="psub">Minecraft: Java Edition</div><div class="pchips">${mcVis.map(x => `<span class="pdc" title="${esc(x.title)}">${esc(x.label)}</span>`).join('')}${mc.length > 8 ? `<button class="pcmore" data-pdmc>${PD.mcAll ? 'weniger' : `+${mc.length - 8} mehr`}</button>` : ''}</div>`;
  if (lds.length) compat += `<div class="psub">Plattformen</div><div class="pchips">${lds.map(l => { const d = PLD[l] || [cap(l), '#9aa3b8']; return `<span class="pdc ld"><i style="background:${d[1]}"></i>${esc(d[0])}</span>`; }).join('')}</div>`;
  if (p.type === 'mod' || p.type === 'modpack') compat += `<div class="psub">Unterstützte Umgebungen</div>${envRow(PICON.client, 'Client', p.client)}${envRow(PICON.server, 'Server', p.server)}`;
  const team = p.team.length ? card(PICON.team, `Team <small>${p.team.length}</small>`, `<div class="pteam">${p.team.slice(0, 12).map(t => `
      <button class="ptm" data-url="https://modrinth.com/user/${encodeURIComponent(t.name)}" title="Profil auf Modrinth">
        ${t.avatar ? `<img src="${esc(t.avatar)}" alt="" loading="lazy">` : `<i>${esc((t.name || '?').charAt(0).toUpperCase())}</i>`}
        <span><b>${esc(t.name)}</b><small>${esc(t.role || (t.owner ? 'Owner' : 'Mitglied'))}</small></span></button>`).join('')}</div>`) : '';
  const links = [['Modrinth-Seite', `https://modrinth.com/${p.type}/${p.slug}`], ...Object.entries(p.links).filter(([, u]) => u)];
  const linkCard = card(PICON.link, 'Links', `<div class="plinks">${links.map(([n, u]) => `<button class="plk" data-url="${esc(u)}">${PICON.ext}<span>${esc(cap(n))}</span></button>`).join('')}</div>`);
  const det = [
    p.license ? ['Lizenz', (n => (p.license.url ? `<button class="plic" data-url="${esc(p.license.url)}">${esc(n)}</button>` : esc(n)))(/^LicenseRef-/i.test(p.license.id) ? p.license.name && !/^custom$/i.test(p.license.name) ? p.license.name : 'Eigene Lizenz' : p.license.name || p.license.id)] : null,
    p.published ? ['Veröffentlicht', `<span title="${esc(dDate(p.published))}">${dAgo(p.published)}</span>`] : null,
    p.updated ? ['Aktualisiert', `<span title="${esc(dDate(p.updated))}">${dAgo(p.updated)}</span>`] : null,
    ['Versionen', String(p.totalVersions)],
    ['Downloads', p.downloads.toLocaleString('de-DE')]
  ].filter(Boolean);
  const detCard = card(PICON.info, 'Details', `<div class="pdet">${det.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`);
  return (compat ? card(PICON.check, 'Kompatibilität', compat) : '') + team + linkCard + detCard;
}

function bodyHtml() {
  const p = detail.p;
  if (PD.tab === 'vers') return versionsHtml();
  if (PD.tab === 'gal') return galleryHtml();
  const html = p.body ? mdToHtml(p.body) : '';
  return html ? `<div class="md">${html}</div>` : `<div class="empty">Keine Beschreibung vorhanden.</div>`;
}

function tabsHtml() {
  const p = detail.p;
  const t = (k, ico, l, n) => `<button class="ptab${PD.tab === k ? ' on' : ''}" data-pdtab="${k}">${ico}${l}${n != null ? `<small>${n}</small>` : ''}</button>`;
  return `<div class="ptabs">${t('desc', PICON.doc, 'Beschreibung')}${t('vers', PICON.layers, 'Versionen', p ? p.totalVersions : null)}<span class="ptabind"></span></div>`;
}

function skelHtml() {
  return `<div class="pskel"><i style="width:62%"></i><i></i><i></i><i style="width:84%"></i><i style="width:40%;margin-top:18px"></i><i></i><i style="width:70%"></i></div>`;
}

function detailHtml() {
  const p = detail.p;
  return `<button class="back pdback" data-pdback>${PICON.back}Zurück</button>
    <div class="pdhw">${headHtml()}</div>
    <div class="pdgw">${p ? galleryHtml() : ''}</div>
    <div class="pdgrid">
      <section class="pdmain">${tabsHtml()}<div class="pdbody">${p ? bodyHtml() : skelHtml()}</div></section>
      <aside class="pdside">${p ? sideHtml() : '<section class="pdcard"><div class="pskel"><i style="width:50%"></i><i></i><i style="width:70%"></i></div></section>'}</aside>
    </div>`;
}

function paintDetail(first) {
  const box = document.querySelector('#view .pdx');
  if (!box || !detail) return;
  box.querySelector('.pdhw').innerHTML = headHtml();
  box.querySelector('.pdgw').innerHTML = galleryHtml();
  box.querySelector('.pdside').innerHTML = sideHtml();
  if (first) box.querySelector('.pdside').classList.add('pfade');
  paintTabs();
  paintBody(first);
}
function paintTabs() {
  const box = document.querySelector('#view .pdx');
  if (!box) return;
  const tb = box.querySelector('.ptabs');
  tb.outerHTML = tabsHtml();
  moveTabInd();
}
function moveTabInd() {
  const tb = document.querySelector('#view .pdx .ptabs');
  if (!tb) return;
  const on = tb.querySelector('.ptab.on');
  const ind = tb.querySelector('.ptabind');
  if (!on || !ind) return;
  ind.style.width = on.offsetWidth + 'px';
  ind.style.transform = `translateX(${on.offsetLeft}px)`;
}
function paintBody(fade) {
  const b = document.querySelector('#view .pdx .pdbody');
  if (!b || !detail || !detail.p) return;
  const keepQ = document.activeElement && document.activeElement.id === 'pvq' ? document.activeElement.selectionStart : null;
  b.innerHTML = bodyHtml();
  if (fade) {
    b.classList.remove('pfade');
    void b.offsetWidth;
    b.classList.add('pfade');
  }
  fixMdImages(b);
  const q = b.querySelector('#pvq');
  if (q) {
    q.oninput = e => {
      PD.vq = e.target.value;
      PD.vshow = 40;
      clearTimeout(q._t);
      q._t = setTimeout(() => paintBody(), 120);
    };
    if (keepQ != null) {
      q.focus();
      q.setSelectionRange(keepQ, keepQ);
    }
  }
}

/* ── Galerie-Lightbox ── */
function openGallery(n) {
  const g = detail && detail.p && detail.p.gallery;
  if (!g || !g.length) return;
  let lb = $('#glb');
  if (!lb) {
    lb = document.createElement('div');
    lb.id = 'glb';
    lb.className = 'hide';
    lb.innerHTML = `<button class="glx" data-glb="close" title="Schließen (Esc)">${PICON.x}</button>
      <button class="lbnav prev" data-glb="prev" title="Vorheriges (←)">‹</button>
      <figure><img id="glbimg" alt=""><figcaption id="glbcap"></figcaption></figure>
      <button class="lbnav next" data-glb="next" title="Nächstes (→)">›</button>`;
    document.body.appendChild(lb);
    lb.addEventListener('click', e => {
      const b = e.target.closest('[data-glb]');
      if (!b) return (e.target === lb || e.target.tagName === 'FIGURE') && closeGallery();
      const a = b.dataset.glb;
      if (a === 'close') return closeGallery();
      showGal(PD.gi + (a === 'next' ? 1 : -1));
    });
  }
  showEl(lb);
  showGal(n);
}
function showGal(n) {
  const g = detail && detail.p && detail.p.gallery;
  if (!g || !g.length) return;
  PD.gi = (n + g.length) % g.length;
  const x = g[PD.gi];
  const img = $('#glbimg');
  img.classList.remove('ld');
  img.onload = () => img.classList.add('ld');
  img.src = x.raw || x.url;
  $('#glbcap').innerHTML = `${x.title ? `<b>${esc(x.title)}</b>` : ''}${x.desc ? `<span>${esc(x.desc)}</span>` : ''}<small>${PD.gi + 1} / ${g.length}</small>`;
  $('#glb').classList.toggle('single', g.length < 2);
}
function closeGallery() {
  const lb = $('#glb');
  if (lb && !lb.classList.contains('hide')) hideEl(lb);
}
const galleryOpen = () => { const lb = $('#glb'); return !!lb && !lb.classList.contains('hide'); };

/* ── Installieren / Entfernen aus der Detailseite ── */
async function detailInstall(btn, versionId) {
  if (!detail) return;
  const d = detail;
  const { m } = d;
  btn.disabled = true;
  const lbl = btn.querySelector('span');
  const old = lbl ? lbl.textContent : '';
  if (lbl) lbl.textContent = 'Lädt…';
  btn.classList.add('busy');
  try {
    if (d.type !== 'modpack' && ids.has(m.id) && !versionId) {
      await api.remove({ instId: cur, projectId: m.id, kind: d.type, world: dworld });
      ids.delete(m.id);
      status(m.title + ' entfernt');
      toast(m.title + ' entfernt', 'info');
    } else {
      if (d.type !== 'modpack' && ids.has(m.id) && versionId) await api.remove({ instId: cur, projectId: m.id, kind: d.type, world: dworld });
      await installResult(m, versionId);
      if (d.type !== 'modpack') toast(m.title + ' installiert', 'ok');
    }
  } catch (e) {
    err(e);
  }
  btn.classList.remove('busy');
  btn.disabled = false;
  if (lbl && detail === d) lbl.textContent = old;
  if (detail === d) {
    const hw = document.querySelector('#view .pdx .pdhw');
    if (hw) hw.innerHTML = headHtml();
  }
}

/* Nur #view scrollen – scrollIntoView würde auch das App-Layout verschieben */
function pdScrollTo(el) {
  const v = $('#view');
  if (!el || !v) return;
  const top = el.getBoundingClientRect().top - v.getBoundingClientRect().top + v.scrollTop - 8;
  v.scrollTo({ top: Math.max(0, top), behavior: CFG.anim ? 'smooth' : 'auto' });
}

/* ── Ereignisse ── */
document.addEventListener('click', e => {
  const box = e.target.closest('#view .pdx');
  if (!box || !detail) return;
  const a = e.target.closest('a');
  if (a) {
    e.preventDefault();
    const h = a.getAttribute('href') || '';
    if (/^https:\/\//.test(h)) api.openUrl(h);
    else if (h.startsWith('#')) {
      const id = decodeURIComponent(h.slice(1));
      const t = id && [...box.querySelectorAll('.md [id]')].find(x => x.id === id || x.id === 'user-content-' + id);
      if (t) pdScrollTo(t);
    }
    return;
  }
  const t = e.target.closest('[data-pdback],[data-pdtab],[data-pdinst],[data-pdvinst],[data-pdvfit],[data-pdvmore],[data-pdcl],[data-pdgal],[data-pdmc],[data-pdretry]');
  if (!t) return;
  const d = t.dataset;
  if ('pdback' in d) return closeDetail();
  if ('pdretry' in d) return openDetail(detail.idx);
  if (!detail.p) return;
  if (d.pdtab) {
    if (PD.tab === d.pdtab) {
      if (t.classList.contains('pddd')) pdScrollTo(box.querySelector('.pdmain'));
      return;
    }
    PD.tab = d.pdtab;
    paintTabs();
    paintBody(true);
    if (t.classList.contains('pddd')) pdScrollTo(box.querySelector('.pdmain'));
    return;
  }
  if ('pdinst' in d) return detailInstall(t);
  if (d.pdvinst) return detailInstall(t, d.pdvinst);
  if (d.pdvfit) {
    PD.vfit = d.pdvfit === '1';
    PD.vshow = 40;
    return paintBody(true);
  }
  if ('pdvmore' in d) {
    PD.vshow += 60;
    return paintBody();
  }
  if (d.pdcl) {
    if (PD.vopen.has(d.pdcl)) PD.vopen.delete(d.pdcl);
    else PD.vopen.add(d.pdcl);
    return paintBody();
  }
  if (d.pdgal) return openGallery(+d.pdgal);
  if ('pdmc' in d) {
    PD.mcAll = !PD.mcAll;
    box.querySelector('.pdside').innerHTML = sideHtml();
  }
});
document.addEventListener('keydown', e => {
  if (galleryOpen()) {
    if (e.key === 'Escape') { e.stopImmediatePropagation(); return closeGallery(); }
    if (e.key === 'ArrowRight') return showGal(PD.gi + 1);
    if (e.key === 'ArrowLeft') return showGal(PD.gi - 1);
  }
}, true);
/* Maus-Zurück-Taste schließt die Detailseite */
window.addEventListener('mouseup', e => {
  if (e.button === 3 && detail) {
    e.preventDefault();
    closeDetail();
  }
});
window.addEventListener('resize', () => detail && moveTabInd(), { passive: true });

/* Beim Überfahren schon vorladen – die Detailseite erscheint dann praktisch sofort */
let pdHover = 0;
document.addEventListener('pointerover', e => {
  const r = e.target.closest && e.target.closest('#results .dr');
  if (!r || r._pre) return;
  clearTimeout(pdHover);
  pdHover = setTimeout(() => {
    const i = +(r.querySelector('[data-detail]') || {}).dataset?.detail;
    const m = results[i];
    if (!m || r._pre) return;
    r._pre = 1;
    api.project({ id: m.id, type: dtype, instId: cur }).catch(() => {});
  }, 220);
}, { passive: true });

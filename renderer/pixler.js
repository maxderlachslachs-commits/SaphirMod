/* Skin Pixler: Skins Pixel für Pixel bearbeiten – in 2D (Texturansicht) und direkt auf dem 3D-Modell */
const PX = {
  on: false, enter: false, cv: null, ctx: null, img: null, name: 'Mein Skin', variant: 'classic', libId: null,
  tool: 'pen', color: '#3b82f6', recent: [], mirror: false, layer: 'auto', showOver: true, grid: true,
  undo: [], redo: [], dirty: false, hover: null, stroke: null, last: null, scale: 8, faces: [], map: null, used: [],
  view: null, ro: null, raf: 0
};
try { PX.recent = JSON.parse(localStorage.getItem('pixRecent') || '[]'); } catch {}

const PX_PARTS = { head: 'Kopf', body: 'Körper', armR: 'Rechter Arm', armL: 'Linker Arm', legR: 'Rechtes Bein', legL: 'Linkes Bein' };
const PX_FACES = { top: 'Oben', bottom: 'Unten', right: 'Außen rechts', front: 'Vorne', left: 'Außen links', back: 'Hinten' };
const PX_MIRROR = { head: 'head', body: 'body', armR: 'armL', armL: 'armR', legR: 'legL', legL: 'legR' };
const PX_TOOLS = [
  ['pen', 'Stift', 'B', '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>'],
  ['eraser', 'Radierer', 'E', '<path d="M8 20h12M5 15l8-8 6 6-6 6H9z"/><path d="M9 11l6 6"/>'],
  ['fill', 'Füllen', 'G', '<path d="M5 11l7-7 7 7-7 7z"/><path d="M19 15c1 1.6 1.5 2.6 1.5 3.2a1.5 1.5 0 01-3 0c0-.6.5-1.6 1.5-3.2z"/>'],
  ['picker', 'Pipette', 'I', '<path d="M14 4l6 6M17 7l-9 9-4 1 1-4 9-9"/>'],
  ['shade', 'Schattieren (Shift = aufhellen)', 'S', '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 010 16z" fill="currentColor"/>'],
  ['noise', 'Rauschen', 'N', '<path d="M5 5h3v3H5zM11 5h3v3h-3zM16 10h3v3h-3zM8 11h3v3H8zM5 16h3v3H5zM13 15h3v3h-3z"/>']
];
const PX_PALETTE = ['#000000', '#3a3a3a', '#7a7a7a', '#c4c4c4', '#ffffff', '#f6d7b0', '#e0ac69', '#c68642', '#8d5524', '#5a3825',
  '#2b1d14', '#e8c37d', '#b22222', '#e74c3c', '#f39c12', '#f1c40f', '#2ecc71', '#16a085', '#1abc9c', '#3498db',
  '#2f5fe0', '#1f2f7a', '#8e44ad', '#e84393'];
const pxIco = p => `<svg viewBox="0 0 24 24">${p}</svg>`;

/* UV-Layout eines Minecraft-Skins (64x64) */
function pxBuildFaces(slim) {
  const aw = slim ? 3 : 4;
  const boxes = [
    ['head', 'base', 0, 0, 8, 8, 8], ['body', 'base', 16, 16, 8, 12, 4], ['armR', 'base', 40, 16, aw, 12, 4], ['armL', 'base', 32, 48, aw, 12, 4], ['legR', 'base', 0, 16, 4, 12, 4], ['legL', 'base', 16, 48, 4, 12, 4],
    ['head', 'over', 32, 0, 8, 8, 8], ['body', 'over', 16, 32, 8, 12, 4], ['armR', 'over', 40, 32, aw, 12, 4], ['armL', 'over', 48, 48, aw, 12, 4], ['legR', 'over', 0, 32, 4, 12, 4], ['legL', 'over', 0, 48, 4, 12, 4]
  ];
  const faces = [];
  const map = new Int16Array(4096).fill(-1);
  boxes.forEach(([part, layer, u, v, w, h, d]) => {
    [['top', u + d, v, w, d], ['bottom', u + d + w, v, w, d], ['right', u, v + d, d, h], ['front', u + d, v + d, w, h], ['left', u + d + w, v + d, d, h], ['back', u + 2 * d + w, v + d, w, h]].forEach(([face, x, y, fw, fh]) => {
      const i = faces.push({ part, layer, face, x, y, w: fw, h: fh }) - 1;
      for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) map[yy * 64 + xx] = i;
    });
  });
  PX.faces = faces;
  PX.map = map;
}
const pxFaceAt = (x, y) => (x < 0 || y < 0 || x > 63 || y > 63 ? null : PX.faces[PX.map[y * 64 + x]] || null);

/* Spiegelpunkt: links ↔ rechts am Modell (Arme/Beine tauschen, Seitenflächen tauschen) */
function pxMirrorOf(x, y) {
  const f = pxFaceAt(x, y);
  if (!f) return null;
  const fx = x - f.x, fy = y - f.y;
  const face = f.face === 'right' ? 'left' : f.face === 'left' ? 'right' : f.face;
  const t = PX.faces.find(g => g.part === PX_MIRROR[f.part] && g.layer === f.layer && g.face === face);
  if (!t) return null;
  return [t.x + (t.w - 1 - fx), t.y + fy];
}

/* Farben */
const pxHex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const pxRgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
function pxShift(r, g, b, amt) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let h = 0, s = 0, l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  l = clamp(l + amt, 0, 1);
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/* Bild in 64x64 übernehmen (alte 64x32-Skins werden umgewandelt) */
async function pxLoadUrl(url) {
  const img = await loadImg(url);
  pxBlank();
  PX.ctx.imageSmoothingEnabled = false;
  PX.ctx.drawImage(img, 0, 0);
  if (img.height < 64) {
    legacyLimb(PX.ctx, img, 0, 16, 16, 48);
    legacyLimb(PX.ctx, img, 40, 16, 32, 48);
  }
  PX.img = PX.ctx.getImageData(0, 0, 64, 64);
}
function pxBlank() {
  if (!PX.cv) {
    PX.cv = document.createElement('canvas');
    PX.cv.width = PX.cv.height = 64;
    PX.ctx = PX.cv.getContext('2d', { willReadFrequently: true });
  }
  PX.ctx.clearRect(0, 0, 64, 64);
  PX.img = PX.ctx.getImageData(0, 0, 64, 64);
}
/* Einfache Vorlage: Haut, Haare, Augen, Shirt, Hose, Schuhe */
function pxTemplate() {
  pxBuildFaces(PX.variant === 'slim');
  pxBlank();
  const d = PX.img.data;
  const put = (x, y, h) => { const [r, g, b] = pxRgb(h); const i = (y * 64 + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; };
  PX.faces.filter(f => f.layer === 'base').forEach(f => {
    for (let y = f.y; y < f.y + f.h; y++) for (let x = f.x; x < f.x + f.w; x++) {
      const fy = y - f.y, fx = x - f.x;
      let c = '#c99a77';
      if (f.part === 'head') {
        c = f.face === 'top' || fy < 2 || (f.face === 'back' && fy < 7) || ((f.face === 'left' || f.face === 'right') && fy < 4) ? '#4a3123' : '#c99a77';
        if (f.face === 'front' && fy === 4 && (fx === 1 || fx === 6)) c = '#ffffff';
        if (f.face === 'front' && fy === 4 && (fx === 2 || fx === 5)) c = '#3a5bbf';
        if (f.face === 'front' && fy === 6 && fx > 2 && fx < 5) c = '#8a5a44';
      } else if (f.part === 'body') c = f.face === 'bottom' ? '#2f3d8f' : '#2b9e9e';
      else if (f.part.startsWith('arm')) c = f.face === 'bottom' || (f.face !== 'top' && fy >= 4) ? '#c99a77' : '#2b9e9e';
      else c = f.face === 'bottom' || (f.face !== 'top' && fy >= 10) ? '#4d4d55' : '#2f3d8f';
      put(x, y, c);
    }
  });
  PX.ctx.putImageData(PX.img, 0, 0);
}

function pxSaveDraft() {
  clearTimeout(PX.dt);
  PX.dt = setTimeout(() => {
    try { localStorage.setItem('pixDraft', JSON.stringify({ dataUrl: PX.cv.toDataURL(), name: PX.name, variant: PX.variant, libId: PX.libId, dirty: PX.dirty })); } catch {}
  }, 400);
}

/* Öffnen: { libId } | { current: true } | { player } | { template } | {} (= Entwurf) */
async function openPixler(src = {}) {
  if (PX.on && PX.dirty && (src.libId || src.player || src.current || src.template) && !(await ask('Änderungen verwerfen', 'Dein aktueller Entwurf im Pixler wird ersetzt.', 'Ersetzen'))) return;
  PX.enter = true;
  PX.on = true;
  if (view !== 'skins') go('skins');
  else renderSkins(false);
  await pxSource(src);
}

async function pxSource(src) {
  try {
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem('pixDraft')); } catch {}
    PX.undo = [];
    PX.redo = [];
    if (src.libId) {
      const s = (skinData.lib || []).find(x => x.id === src.libId) || ((await api.skinLibrary()) || []).find(x => x.id === src.libId);
      if (!s) throw new Error('Skin nicht gefunden');
      Object.assign(PX, { name: s.name, variant: s.variant, libId: s.id });
      await pxLoadUrl(s.dataUrl);
    } else if (src.current) {
      const p = await getHomeSkin();
      if (!p || !p.skin) throw new Error('Kein aktueller Skin vorhanden');
      Object.assign(PX, { name: p.name + ' bearbeitet', variant: p.skin.variant, libId: null });
      await pxLoadUrl(p.skin.dataUrl);
    } else if (src.player) {
      status('Lade Skin von ' + src.player + '…');
      const s = await api.skinFetch(src.player);
      Object.assign(PX, { name: s.name + ' bearbeitet', variant: s.variant, libId: null });
      await pxLoadUrl(s.dataUrl);
      status('Skin von ' + s.name + ' geladen');
    } else if (src.template || !draft) {
      Object.assign(PX, { name: src.template === 'empty' ? 'Neuer Skin' : 'Mein Skin', libId: null });
      if (src.template === 'empty') pxBlank(); else pxTemplate();
    } else {
      Object.assign(PX, { name: draft.name || 'Mein Skin', variant: draft.variant === 'slim' ? 'slim' : 'classic', libId: draft.libId || null });
      await pxLoadUrl(draft.dataUrl);
      PX.dirty = !!draft.dirty;
      return pxReady(true);
    }
    PX.dirty = false;
    pxReady(!!(src.libId || src.current || src.player || src.template));
  } catch (e) {
    err(e);
    if (!PX.img) { pxTemplate(); pxReady(false); }
  }
}

function pxReady(save) {
  pxBuildFaces(PX.variant === 'slim');
  PX.ctx.putImageData(PX.img, 0, 0);
  pxUsedColors();
  if (save) pxSaveDraft();
  if (view === 'skins' && PX.on) renderPixler();
}

/* ───────── Zeichnen ───────── */
function pxSetPx(x, y, r, g, b, a) {
  const i = (y * 64 + x) * 4, d = PX.img.data;
  d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a;
}
function pxGet(x, y) { const i = (y * 64 + x) * 4, d = PX.img.data; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; }

function pxTargets(x, y) {
  const t = [[x, y]];
  if (PX.mirror) { const m = pxMirrorOf(x, y); if (m && (m[0] !== x || m[1] !== y)) t.push(m); }
  return t;
}

function pxDot(x, y, tool, shift) {
  if (!pxFaceAt(x, y)) return;
  for (const [tx, ty] of pxTargets(x, y)) {
    const k = ty * 64 + tx;
    if (tool === 'pen') { const [r, g, b] = pxRgb(PX.color); pxSetPx(tx, ty, r, g, b, 255); }
    else if (tool === 'eraser') pxSetPx(tx, ty, 0, 0, 0, 0);
    else if (tool === 'shade' || tool === 'noise') {
      if (PX.stroke.seen.has(k)) continue;
      PX.stroke.seen.add(k);
      const [r, g, b, a] = pxGet(tx, ty);
      if (!a) continue;
      const amt = tool === 'shade' ? (shift ? 0.07 : -0.07) : (Math.random() - 0.5) * 0.1;
      const [nr, ng, nb] = pxShift(r, g, b, amt);
      pxSetPx(tx, ty, nr, ng, nb, a);
    }
  }
}

/* Füllen innerhalb einer Fläche (z. B. nur „Kopf vorne“) */
function pxFill(x, y) {
  for (const [sx, sy] of pxTargets(x, y)) {
    const fi = PX.map[sy * 64 + sx];
    if (fi < 0) continue;
    const from = pxGet(sx, sy).join(',');
    const [r, g, b] = pxRgb(PX.color);
    if (from === [r, g, b, 255].join(',')) continue;
    const st = [[sx, sy]], seen = new Set();
    while (st.length) {
      const [cx, cy] = st.pop();
      const k = cy * 64 + cx;
      if (cx < 0 || cy < 0 || cx > 63 || cy > 63 || seen.has(k) || PX.map[k] !== fi || pxGet(cx, cy).join(',') !== from) continue;
      seen.add(k);
      pxSetPx(cx, cy, r, g, b, 255);
      st.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }
}

function pxPick(x, y) {
  const [r, g, b, a] = pxGet(x, y);
  if (!a) return toast('Dieser Pixel ist leer', 'info', 1500);
  pxSetColor(pxHex(r, g, b));
  if (PX.tool === 'picker') pxSetTool('pen');
}

function pxBegin() {
  PX.undo.push(new Uint8ClampedArray(PX.img.data));
  if (PX.undo.length > 80) PX.undo.shift();
  PX.redo = [];
  PX.stroke = { seen: new Set() };
}
function pxEnd() {
  if (!PX.stroke) return;
  PX.stroke = null;
  PX.dirty = true;
  if (PX.tool === 'pen' || PX.tool === 'fill') pxRemember(PX.color);
  pxUsedColors();
  pxPaintUi();
  pxSaveDraft();
}
function pxCommit() {
  PX.ctx.putImageData(PX.img, 0, 0);
  if (!PX.raf) PX.raf = requestAnimationFrame(() => { PX.raf = 0; stageTexFrom(PX.cv); pxDraw(); });
}
function pxLine(x0, y0, x1, y1, tool, shift) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let e = dx + dy;
  for (;;) {
    pxDot(x0, y0, tool, shift);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * e;
    if (e2 >= dy) { e += dy; x0 += sx; }
    if (e2 <= dx) { e += dx; y0 += sy; }
  }
}

/* Eine Aktion an Pixel (x, y) – gemeinsam für 2D und 3D */
function pxAct(x, y, ev, phase, viaLine) {
  const tool = ev.button === 2 ? 'eraser' : ev.altKey ? 'picker' : PX.tool;
  if (phase === 'down') {
    if (tool === 'picker') { pxPick(x, y); return false; }
    pxBegin();
    if (tool === 'fill') { pxFill(x, y); pxCommit(); pxEnd(); return false; }
    if (viaLine && ev.shiftKey && PX.last && tool !== 'shade') pxLine(PX.last[0], PX.last[1], x, y, tool, false);
    else pxDot(x, y, tool, ev.shiftKey);
    PX.stroke.tool = tool;
  } else if (PX.stroke) {
    const t = PX.stroke.tool;
    if (viaLine && PX.last) pxLine(PX.last[0], PX.last[1], x, y, t, ev.shiftKey);
    else pxDot(x, y, t, ev.shiftKey);
  }
  PX.last = [x, y];
  pxCommit();
  return true;
}

function pxUndo(redo) {
  const from = redo ? PX.redo : PX.undo, to = redo ? PX.undo : PX.redo;
  if (!from.length) return;
  to.push(new Uint8ClampedArray(PX.img.data));
  PX.img.data.set(from.pop());
  PX.dirty = true;
  pxCommit();
  pxUsedColors();
  pxPaintUi();
  pxSaveDraft();
}

function pxRemember(c) {
  PX.recent = [c, ...PX.recent.filter(x => x !== c)].slice(0, 12);
  localStorage.setItem('pixRecent', JSON.stringify(PX.recent));
}
function pxUsedColors() {
  const n = new Map(), d = PX.img.data;
  for (let i = 0; i < 4096; i++) {
    if (d[i * 4 + 3] < 128 || PX.map && PX.map[i] < 0) continue;
    const h = pxHex(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    n.set(h, (n.get(h) || 0) + 1);
  }
  PX.used = [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18).map(e => e[0]);
}
function pxSetColor(c) {
  PX.color = c.toLowerCase();
  const i = qs('#px-color'), h = qs('#px-hex');
  if (i) i.value = PX.color;
  if (h && document.activeElement !== h) h.value = PX.color;
  const sw = qs('.pxcur i');
  if (sw) sw.style.background = PX.color;
  qsa('.pxsw').forEach(b => b.classList.toggle('on', b.dataset.pxc === PX.color));
}
function pxSetTool(t) {
  PX.tool = t;
  qsa('[data-pxtool]').forEach(b => b.classList.toggle('on', b.dataset.pxtool === t));
  if (PX.view) PX.view.dataset.tool = t;
}

/* 3D: welcher getroffene Pixel ist gemeint? */
function pxPickHit(hits) {
  for (const h of hits) {
    if (h.over) {
      if (!PX.showOver || PX.layer === 'base') continue;
      if (PX.layer === 'over' || pxGet(h.x, h.y)[3] > 0) return h;
    } else if (PX.layer !== 'over') return h;
  }
  return null;
}

/* ───────── 2D-Ansicht ───────── */
function pxDraw() {
  const c = PX.view;
  if (!c || !c.isConnected) return;
  const dpr = window.devicePixelRatio || 1, s = PX.scale, S = s * dpr;
  const x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.imageSmoothingEnabled = false;
  x.clearRect(0, 0, c.width, c.height);
  /* Hintergrund (Schachbrett + ungenutzte Bereiche) einmal je Größe/Variante vorberechnen */
  const key = c.width + ':' + PX.variant;
  if (!PX.bg || PX.bgKey !== key) {
    PX.bg = document.createElement('canvas');
    PX.bg.width = PX.bg.height = c.width;
    const b = PX.bg.getContext('2d');
    for (let yy = 0; yy < 64; yy++) for (let xx = 0; xx < 64; xx++) {
      b.fillStyle = PX.map[yy * 64 + xx] >= 0 ? ((xx + yy) % 2 ? '#2a2f3b' : '#323846') : '#0b0d12';
      b.fillRect(Math.round(xx * S), Math.round(yy * S), Math.ceil(S), Math.ceil(S));
    }
    PX.bgKey = key;
  }
  x.drawImage(PX.bg, 0, 0);
  x.drawImage(PX.cv, 0, 0, 64 * S, 64 * S);
  if (!PX.showOver) {
    x.fillStyle = 'rgba(11,13,18,.82)';
    PX.faces.filter(f => f.layer === 'over').forEach(f => x.fillRect(f.x * S, f.y * S, f.w * S, f.h * S));
  }
  if (PX.grid && s >= 5) {
    x.strokeStyle = 'rgba(255,255,255,.07)';
    x.lineWidth = 1;
    x.beginPath();
    for (let i = 1; i < 64; i++) {
      x.moveTo(Math.round(i * S) + 0.5, 0); x.lineTo(Math.round(i * S) + 0.5, 64 * S);
      x.moveTo(0, Math.round(i * S) + 0.5); x.lineTo(64 * S, Math.round(i * S) + 0.5);
    }
    x.stroke();
  }
  x.strokeStyle = 'rgba(255,255,255,.22)';
  x.lineWidth = Math.max(1, dpr);
  PX.faces.forEach(f => x.strokeRect(f.x * S + 0.5, f.y * S + 0.5, f.w * S - 1, f.h * S - 1));
  const h = PX.hover;
  if (h) {
    const f = pxFaceAt(h.x, h.y);
    if (f) { x.strokeStyle = PX.accent || '#5b8cff'; x.lineWidth = 2 * dpr; x.strokeRect(f.x * S, f.y * S, f.w * S, f.h * S); }
    x.lineWidth = 2 * dpr;
    x.strokeStyle = '#fff';
    x.strokeRect(h.x * S + dpr, h.y * S + dpr, S - 2 * dpr, S - 2 * dpr);
    const m = PX.mirror && pxMirrorOf(h.x, h.y);
    if (m) { x.setLineDash([3 * dpr, 3 * dpr]); x.strokeRect(m[0] * S + dpr, m[1] * S + dpr, S - 2 * dpr, S - 2 * dpr); x.setLineDash([]); }
  }
  const info = qs('#px-info');
  if (info) {
    const f = h && pxFaceAt(h.x, h.y);
    info.innerHTML = f ? `<b>${PX_PARTS[f.part]}</b> · ${PX_FACES[f.face]} · ${f.layer === 'over' ? 'Außenschicht' : 'Grundschicht'}<em>${h.x}, ${h.y}</em>` : 'Fahre über die Textur oder das 3D-Modell';
  }
}

function pxFit() {
  const host = qs('.pxcanvas');
  if (!host || !PX.view) return;
  const w = host.clientWidth - 4, h = host.clientHeight - 4;
  PX.scale = Math.max(3, Math.floor(Math.min(w, h > 120 ? h : w) / 64));
  const dpr = window.devicePixelRatio || 1;
  PX.view.style.width = PX.view.style.height = 64 * PX.scale + 'px';
  PX.view.width = PX.view.height = Math.round(64 * PX.scale * dpr);
  pxDraw();
}

function pxCell(ev) {
  const b = PX.view.getBoundingClientRect();
  return [Math.floor(((ev.clientX - b.left) / b.width) * 64), Math.floor(((ev.clientY - b.top) / b.height) * 64)];
}

function pxBind2D() {
  const c = PX.view;
  c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('pointerdown', ev => {
    if (ev.button !== 0 && ev.button !== 2) return;
    const [x, y] = pxCell(ev);
    if (!pxFaceAt(x, y)) return;
    c.setPointerCapture(ev.pointerId);
    PX.drag2 = pxAct(x, y, ev, 'down', true);
  });
  c.addEventListener('pointermove', ev => {
    const [x, y] = pxCell(ev);
    const f = pxFaceAt(x, y);
    PX.hover = f ? { x, y } : null;
    if (PX.drag2 && f && (!PX.last || PX.last[0] !== x || PX.last[1] !== y)) pxAct(x, y, ev, 'move', true);
    else pxDraw();
  });
  const end = () => { if (PX.drag2) { PX.drag2 = false; pxEnd(); } };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
  c.addEventListener('pointerleave', () => { if (!PX.drag2) { PX.hover = null; pxDraw(); } });
}

/* ───────── Oberfläche ───────── */
function pxColorsHtml() {
  const sw = (c, t) => `<button class="pxsw${c === PX.color ? ' on' : ''}" data-pxc="${c}" style="background:${c}" title="${t || c}"></button>`;
  return `<div class="psub">Im Skin</div><div class="pxsws">${PX.used.map(c => sw(c)).join('') || '<small class="pxmut">Noch keine Farben</small>'}</div>
    ${PX.recent.length ? `<div class="psub">Zuletzt</div><div class="pxsws">${PX.recent.map(c => sw(c)).join('')}</div>` : ''}
    <div class="psub">Palette</div><div class="pxsws">${PX_PALETTE.map(c => sw(c)).join('')}</div>`;
}

function pxPaintUi() {
  const u = qs('[data-pxundo]'), r = qs('[data-pxredo]');
  if (u) u.disabled = !PX.undo.length;
  if (r) r.disabled = !PX.redo.length;
  const d = qs('.pxdirty');
  if (d) d.hidden = !PX.dirty;
  const cl = qs('#px-colors');
  if (cl) cl.innerHTML = pxColorsHtml();
}

function renderPixler() {
  if (!PX.img) { pxTemplate(); pxBuildFaces(PX.variant === 'slim'); }
  const tb = (k, l, i, extra = '') => `<button class="chip btn sm pxib" ${k} title="${l}"${extra}>${pxIco(i)}</button>`;
  $('#view').innerHTML = `<div class="pix">
    <button class="back pdback" data-pixback>${pxIco('<path d="M19 12H5M11 18l-6-6 6-6"/>')}Zurück zu Skins</button>
    <section class="pdhead pxhead">
      <div class="pxti"><span class="pxlogo">${pxIco('<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 17h6M17 14v6"/>')}</span>
        <div><h1>Skin Pixler</h1><div class="pxnm"><input id="px-name" class="search sm" value="${esc(PX.name)}" maxlength="32" spellcheck="false" placeholder="Name des Skins"><span class="pxdirty" ${PX.dirty ? '' : 'hidden'}>Ungespeichert</span></div></div></div>
      <div class="pxact">
        <div class="seg sm"><button class="${PX.variant === 'classic' ? 'on' : ''}" data-pxvar="classic">Classic</button><button class="${PX.variant === 'slim' ? 'on' : ''}" data-pxvar="slim">Slim</button></div>
        ${tb('data-pxundo', 'Rückgängig (Strg+Z)', '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>', PX.undo.length ? '' : ' disabled')}
        ${tb('data-pxredo', 'Wiederholen (Strg+Y)', '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/>', PX.redo.length ? '' : ' disabled')}
        <button class="chip btn sm" data-pxnew data-menu-anchor="1">Neu / Laden</button>
        <button class="chip btn sm" data-pxexport>PNG exportieren</button>
        <div class="pxsave"><button class="chip play sm" data-pxsave>Speichern</button><button class="chip play sm pddd" data-pxsavemenu data-menu-anchor="1" title="Weitere Optionen"><svg viewBox="0 0 12 8"><path d="M1 1l5 5 5-5"/></svg></button></div>
      </div>
    </section>
    <div class="pxgrid">
      <div class="pxtools pdcard">
        ${PX_TOOLS.map(([k, l, key, i]) => `<button class="pxt${PX.tool === k ? ' on' : ''}" data-pxtool="${k}" title="${l} (${key})">${pxIco(i)}</button>`).join('')}
        <hr>
        <button class="pxt${PX.mirror ? ' on' : ''}" data-pxmirror title="Spiegeln links/rechts (M)">${pxIco('<path d="M12 3v18"/><path d="M8 7L3 12l5 5zM16 7l5 5-5 5z"/>')}</button>
        <button class="pxt${PX.grid ? ' on' : ''}" data-pxgrid title="Raster (R)">${pxIco('<path d="M4 4h16v16H4zM4 10h16M4 15h16M10 4v16M15 4v16"/>')}</button>
        <button class="pxt${PX.showOver ? ' on' : ''}" data-pxover title="Außenschicht anzeigen (H)">${pxIco('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')}</button>
      </div>
      <section class="pdcard pxmain"><div class="pxcanvas"><canvas id="px-2d"></canvas></div>
        <div class="pxinfo"><span id="px-info"></span><span class="pxkeys">Linksklick malen · Rechtsklick radieren · Alt Pipette · Shift Linie</span></div></section>
      <aside class="pxside">
        <section class="pdcard"><h4>${pxIco('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>')}3D-Vorschau</h4>
          <div id="px-stage" class="stagehost mini pxstage"></div>
          <small class="pxmut">Aufs Modell klicken zum Malen, daneben oder mit Rechtsklick ziehen zum Drehen.</small></section>
        <section class="pdcard"><h4>${pxIco('<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1.3"/><circle cx="12" cy="7.5" r="1.3"/><circle cx="16" cy="10" r="1.3"/>')}Farbe</h4>
          <div class="pxcur"><label><i style="background:${PX.color}"></i><input type="color" id="px-color" value="${PX.color}"></label><input id="px-hex" class="search sm" value="${PX.color}" maxlength="7" spellcheck="false"></div>
          <div id="px-colors">${pxColorsHtml()}</div></section>
        <section class="pdcard"><h4>${pxIco('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>')}Malen auf</h4>
          <div class="seg sm pxlayer">${[['auto', 'Automatisch'], ['base', 'Innen'], ['over', 'Außen']].map(([k, l]) => `<button class="${PX.layer === k ? 'on' : ''}" data-pxlayer="${k}">${l}</button>`).join('')}</div>
          <small class="pxmut">Automatisch malt im 3D-Modell auf die Schicht, die du siehst.</small></section>
      </aside>
    </div>
  </div>`;
  PX.view = qs('#px-2d');
  PX.view.dataset.tool = PX.tool;
  PX.accent = getComputedStyle(document.documentElement).getPropertyValue('--accl').trim() || '#5b8cff';
  pxBind2D();
  if (PX.ro) PX.ro.disconnect();
  PX.ro = new ResizeObserver(pxFit);
  PX.ro.observe(qs('.pxcanvas'));
  pxFit();
  const nm = qs('#px-name');
  nm.oninput = () => { PX.name = nm.value; PX.dirty = true; pxPaintUi(); pxSaveDraft(); };
  qs('#px-color').oninput = e => pxSetColor(e.target.value);
  qs('#px-color').onchange = e => pxRemember(e.target.value);
  qs('#px-hex').oninput = e => { const v = e.target.value.trim(); if (/^#[0-9a-f]{6}$/i.test(v)) pxSetColor(v); };
  const host = qs('#px-stage');
  const ok = mountStage(host, {
    dist: 74, still: true, yaw: -0.5,
    paint: (hits, ev, phase) => {
      if (phase === 'up') { pxEnd(); return true; }
      const h = pxPickHit(hits);
      PX.hover = h;
      if (!h) { if (phase === 'move') pxDraw(); return false; }
      if (phase === 'down') { pxAct(h.x, h.y, ev, 'down', false); return true; }
      if (!PX.last || PX.last[0] !== h.x || PX.last[1] !== h.y) pxAct(h.x, h.y, ev, 'move', false);
      return true;
    },
    hover: hits => { PX.hover = pxPickHit(hits); pxDraw(); },
    onModel: () => { stageShowOver(PX.showOver); stageTexFrom(PX.cv); }
  });
  if (ok) setStageSkin({ dataUrl: PX.cv.toDataURL(), variant: PX.variant, name: PX.name });
}

function pxLeave() {
  PX.on = false;
  if (PX.ro) PX.ro.disconnect();
  PX.view = null;
  /* geänderte Textur nicht für andere Ansichten wiederverwenden */
  Stage.loaded = null;
  Stage.skin = null;
  Object.assign(Stage, { paint: null, hover: null, still: false, onModel: null });
}

async function pxSave(asNew, apply) {
  try {
    const name = (PX.name || '').trim() || 'Mein Skin';
    const s = await api.skinSaveData({ id: asNew ? null : PX.libId, name, variant: PX.variant, dataUrl: PX.cv.toDataURL() });
    PX.libId = s.id;
    PX.dirty = false;
    skinLoaded = false;
    pxSaveDraft();
    pxPaintUi();
    if (apply) {
      if (!account) await login();
      if (!account) return toast('Gespeichert. Zum Anwenden bitte anmelden.', 'info');
      status('Wende Skin an…');
      await api.skinApply(s.id);
      clearSkin();
      toast('Skin gespeichert und angewendet', 'ok');
    } else toast(`„${s.name}“ in deiner Bibliothek gespeichert`, 'ok');
  } catch (e) { err(e); }
}

function pxLoadMenu(anchor) {
  const items = [
    { label: 'Vorlage', sub: 'Einfacher Grundskin zum Loslegen', act: () => openPixler({ template: 'basic' }) },
    { label: 'Leer', sub: 'Komplett transparent', act: () => openPixler({ template: 'empty' }) }
  ];
  if (account) items.push({ label: 'Mein aktueller Skin', act: () => openPixler({ current: true }) });
  const lib = skinData.lib || [];
  if (lib.length) { items.push('-'); lib.slice(0, 8).forEach(s => items.push({ label: s.name, sub: 'Aus Bibliothek', active: s.id === PX.libId, act: () => openPixler({ libId: s.id }) })); }
  items.push('-', { label: 'Von Spieler laden…', act: async () => {
    const n = await pxAskName();
    if (n) openPixler({ player: n });
  } });
  openMenu(anchor, items, { minWidth: 250 });
}

function pxAskName() {
  return new Promise(res => {
    const m = document.createElement('div');
    m.className = 'pxask';
    m.innerHTML = `<div class="dlg"><h2>Skin von Spieler laden</h2><label>Minecraft-Name<input class="search" maxlength="16" spellcheck="false" autocomplete="off" placeholder="z. B. Notch"></label><div class="btns"><button class="chip btn" data-x>Abbrechen</button><button class="chip play" data-ok>Laden</button></div></div>`;
    document.body.appendChild(m);
    const i = m.querySelector('input');
    const done = v => { m.remove(); res(v); };
    m.querySelector('[data-x]').onclick = () => done(null);
    m.querySelector('[data-ok]').onclick = () => done(i.value.trim() || null);
    m.onclick = e => { if (e.target === m) done(null); };
    i.onkeydown = e => { if (e.key === 'Enter') done(i.value.trim() || null); if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    setTimeout(() => i.focus(), 30);
  });
}

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-pixback],[data-pxtool],[data-pxmirror],[data-pxgrid],[data-pxover],[data-pxlayer],[data-pxvar],[data-pxundo],[data-pxredo],[data-pxnew],[data-pxexport],[data-pxsave],[data-pxsavemenu],[data-pxc],[data-pixnew],[data-pixedit],[data-plpix]');
  if (!t) return;
  const d = t.dataset, has = a => t.hasAttribute('data-' + a);
  if (has('pixnew')) return openPixler({});
  if (d.plpix) return openPixler({ player: d.plpix });
  if (has('pixedit')) return openPixler(d.pixedit === 'current' ? { current: true } : { libId: d.pixedit });
  if (has('pixback')) {
    if (PX.dirty) toast('Entwurf gesichert – du findest ihn im Pixler wieder', 'info', 2600);
    pxLeave();
    return renderSkins(false);
  }
  if (d.pxtool) return pxSetTool(d.pxtool);
  if (d.pxc) { pxSetColor(d.pxc); if (PX.tool !== 'pen' && PX.tool !== 'fill') pxSetTool('pen'); return; }
  if (has('pxmirror')) { PX.mirror = !PX.mirror; t.classList.toggle('on', PX.mirror); return pxDraw(); }
  if (has('pxgrid')) { PX.grid = !PX.grid; t.classList.toggle('on', PX.grid); return pxDraw(); }
  if (has('pxover')) { PX.showOver = !PX.showOver; t.classList.toggle('on', PX.showOver); stageShowOver(PX.showOver); return pxDraw(); }
  if (d.pxlayer) { PX.layer = d.pxlayer; qsa('[data-pxlayer]').forEach(b => b.classList.toggle('on', b === t)); return; }
  if (d.pxvar) {
    if (PX.variant === d.pxvar) return;
    PX.variant = d.pxvar;
    pxBuildFaces(PX.variant === 'slim');
    PX.dirty = true;
    pxSaveDraft();
    return renderPixler();
  }
  if (has('pxundo')) return pxUndo(false);
  if (has('pxredo')) return pxUndo(true);
  if (has('pxnew')) return pxLoadMenu(t);
  if (has('pxexport')) {
    try { const f = await api.skinExport({ name: PX.name, dataUrl: PX.cv.toDataURL() }); if (f) toast('Exportiert als ' + f, 'ok'); } catch (er) { err(er); }
    return;
  }
  if (has('pxsave')) return pxSave(false, false);
  if (has('pxsavemenu')) {
    return openMenu(t, [
      { label: 'Speichern', sub: PX.libId ? 'Überschreibt den Skin in der Bibliothek' : 'Als neuen Skin', act: () => pxSave(false, false) },
      { label: 'Als neuen Skin speichern', act: () => pxSave(true, false) },
      { label: 'Speichern und anwenden', sub: 'Setzt ihn als deinen Minecraft-Skin', act: () => pxSave(false, true) }
    ], { align: 'right', minWidth: 260 });
  }
});

document.addEventListener('keydown', e => {
  if (!PX.on || view !== 'skins' || !PX.view || !PX.view.isConnected) return;
  if (e.target.matches('input,textarea,select') || document.querySelector('.menu,.pxask,#modal:not(.hide)')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); return pxUndo(e.shiftKey); }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); return pxUndo(true); }
  if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); return pxSave(false, false); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tool = PX_TOOLS.find(t => t[2].toLowerCase() === k);
  if (tool) return pxSetTool(tool[0]);
  if (k === 'm') return qs('[data-pxmirror]').click();
  if (k === 'r') return qs('[data-pxgrid]').click();
  if (k === 'h') return qs('[data-pxover]').click();
});

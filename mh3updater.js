const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');

const BASE_URL = 'https://mods.lachscloud.de';
const UA = 'Mozilla/5.0 (MH3-Installer)';

class Cancelled extends Error {}

class Context {
  constructor() { this.controller = new AbortController(); this.cancelled = false; }
  cancel() { this.cancelled = true; this.controller.abort(); }
  check() { if (this.cancelled) throw new Cancelled('Abgebrochen.'); }
}

const exists = async (p) => !!(await fsp.stat(p).catch(() => null));

async function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject);
  });
}

async function fetchText(url, ctx) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctx.controller.signal });
    if (!res.ok) throw new Error(`Download fehlgeschlagen: ${url} (HTTP ${res.status})`);
    return await res.text();
  } catch (e) {
    if (ctx.cancelled) throw new Cancelled('Abgebrochen.');
    throw e;
  }
}

async function download(url, target, ctx) {
  const part = `${target}.part`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctx.controller.signal });
    if (!res.ok) throw new Error(`Download fehlgeschlagen: ${url} (HTTP ${res.status})`);
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part), { signal: ctx.controller.signal });
    await fsp.rm(target, { force: true });
    await fsp.rename(part, target);
  } catch (e) {
    if (ctx.cancelled) throw new Cancelled('Abgebrochen.');
    throw e;
  } finally {
    await fsp.rm(part, { force: true }).catch(() => {});
  }
}

// Verhindert, dass ein Manifest-Eintrag außerhalb des Zielordners landet
function resolveTarget(dest, rel) {
  const full = path.resolve(dest, rel);
  const root = path.resolve(dest).replace(/[\\/]+$/, '') + path.sep;
  if (!full.toLowerCase().startsWith(root.toLowerCase())) throw new Error(`Unzulässiger Pfad im Manifest: ${rel}`);
  return full;
}

async function readManifest(file) {
  const json = JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  return json.files || [];
}

async function syncComponent(comp, dest, key, stateDir, ctx, emit) {
  emit({ type: 'status', text: `Prüfe ${comp} ...` });
  const serverVer = (await fetchText(`${BASE_URL}/${comp}/version.txt`, ctx)).trim();

  const verFile = path.join(stateDir, `.mh3_version_${key}`);
  const manFile = path.join(stateDir, `.mh3_manifest_${key}.json`);
  if ((await exists(verFile)) && (await fsp.readFile(verFile, 'utf8')).trim() === serverVer) {
    emit({ type: 'log', text: `${comp} ist bereits aktuell (${serverVer}).` });
    return;
  }

  const newMan = path.join(stateDir, `.mh3_manifest_${key}.new.json`);
  await download(`${BASE_URL}/${comp}/manifest.json`, newMan, ctx);
  const files = await readManifest(newMan);
  const total = files.reduce((a, f) => a + (Number(f.size) || 0), 0);
  let sum = 0;

  for (const e of files) {
    ctx.check();
    const target = resolveTarget(dest, e.path);
    emit({ type: 'status', text: `${comp}: ${e.path}` });
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const want = String(e.sha256).toLowerCase();
    if (!((await exists(target)) && (await sha256(target)) === want)) {
      emit({ type: 'log', text: `lade: ${e.path}` });
      const enc = e.path.split('/').map(encodeURIComponent).join('/');
      await download(`${BASE_URL}/${comp}/${enc}`, target, ctx);
      if ((await sha256(target)) !== want) throw new Error(`Prüfsumme falsch: ${e.path}`);
    }
    sum += Number(e.size) || 0;
    if (total > 0) emit({ type: 'progress', value: Math.min(100, Math.round((sum / total) * 100)) });
  }

  if (await exists(manFile)) {
    const keep = new Set(files.map((f) => f.path));
    for (const e of await readManifest(manFile)) {
      if (!keep.has(e.path)) {
        const old = resolveTarget(dest, e.path);
        if (await exists(old)) { await fsp.rm(old, { force: true }); emit({ type: 'log', text: `entfernt: ${e.path}` }); }
      }
    }
  }
  await fsp.writeFile(verFile, serverVer);
  await fsp.rm(manFile, { force: true });
  await fsp.rename(newMan, manFile);
  emit({ type: 'log', text: `${comp} aktualisiert auf ${serverVer}.` });
}

// Beim Variantenwechsel die Mods der anderen Variante entfernen
async function removeOtherVariant(mods, key, other, emit) {
  const otherMan = path.join(mods, `.mh3_manifest_${other}.json`);
  if (!(await exists(otherMan))) return;
  const mine = path.join(mods, `.mh3_manifest_${key}.json`);
  const keep = new Set((await readManifest(mine)).map((f) => f.path));
  for (const e of await readManifest(otherMan)) {
    if (!keep.has(e.path)) {
      const old = resolveTarget(mods, e.path);
      if (await exists(old)) { await fsp.rm(old, { force: true }); emit({ type: 'log', text: `entfernt: ${e.path}` }); }
    }
  }
  await fsp.rm(otherMan, { force: true });
  await fsp.rm(path.join(mods, `.mh3_version_${other}`), { force: true });
}

// variant: 'highend' | 'lowend' | 'none'
async function install({ modsDir, variant }, ctx, emit) {
  const mods = path.resolve(modsDir);
  const instance = path.dirname(mods);
  if (instance === mods) throw new Error('Bitte kein Laufwerk direkt wählen.');
  const fm = path.join(instance, 'config', 'fancymenu');
  const fmNew = `${fm}.new`;

  try {
    if (variant !== 'none') {
      const other = variant === 'highend' ? 'lowend' : 'highend';
      const key = `modpack_${variant}`;
      // Nach einem Wechsel alle Dateien neu prüfen
      if (await exists(path.join(mods, `.mh3_manifest_modpack_${other}.json`))) {
        await fsp.rm(path.join(mods, `.mh3_version_${key}`), { force: true });
      }
      await syncComponent(`modpack/${variant}`, mods, key, mods, ctx, emit);
      await removeOtherVariant(mods, key, `modpack_${other}`, emit);
    }

    // FancyMenu: erst komplett neu laden, dann den alten Ordner ersetzen
    emit({ type: 'progress', value: 0 });
    await fsp.rm(fmNew, { recursive: true, force: true });
    await fsp.mkdir(fmNew, { recursive: true });
    await fsp.rm(path.join(mods, '.mh3_version_fancymenu'), { force: true });
    await syncComponent('fancymenu', fmNew, 'fancymenu', mods, ctx, emit);
    await fsp.rm(fm, { recursive: true, force: true });
    await fsp.rename(fmNew, fm);

    emit({ type: 'progress', value: 100 });
    emit({ type: 'status', text: 'Fertig. Minecraft kann gestartet werden.' });
  } catch (e) {
    await fsp.rm(fmNew, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
}

module.exports = { install, Context, Cancelled };

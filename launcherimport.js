/* Import von Instanzen aus anderen Launchern (Prism, MultiMC, ATLauncher, CurseForge-App).
   Orientiert sich an der Importer-Struktur des NoRisk-Launchers (GPL-3.0). */
module.exports = function makeLauncherImport(ctx) {
  const { fs, path, os, app, createInstance, removeInstance, instDir, saveInst, loadInst, send } = ctx;
  const P = fs.promises;

  const KINDS = {
    prism: { name: 'Prism Launcher', markers: ['instance.cfg', 'mmc-pack.json'] },
    multimc: { name: 'MultiMC', markers: ['instance.cfg', 'mmc-pack.json'] },
    atlauncher: { name: 'ATLauncher', markers: ['instance.json'] },
    curseforge: { name: 'CurseForge', markers: ['minecraftinstance.json'] }
  };
  const BUCKETS = {
    mods: ['mods'],
    config: ['config', 'defaultconfigs', 'kubejs', 'scripts', 'patchouli_books'],
    options: ['options.txt', 'optionsof.txt', 'optionsshaders.txt', 'servers.dat'],
    saves: ['saves'],
    resourcepacks: ['resourcepacks'],
    shaderpacks: ['shaderpacks'],
    screenshots: ['screenshots']
  };
  const MAX_INSTANCES = 500;
  const MAX_MANIFEST = 64 * 1024 * 1024;
  const IMG = ['png', 'jpg', 'jpeg', 'webp', 'gif'];

  const exists = async p => P.access(p).then(() => true, () => false);
  const isDir = async p => P.stat(p).then(s => s.isDirectory(), () => false);
  const firstDir = async list => { for (const p of list) if (await isDir(p)) return p; return null; };
  const firstFile = async list => { for (const p of list) if (await exists(p)) return p; return null; };
  const plain = n => typeof n === 'string' && n && n !== '.' && n !== '..' && !/[\\/\0]/.test(n);

  const home = os.homedir();
  const appData = () => { try { return app.getPath('appData'); } catch { return path.join(home, '.local', 'share'); } };
  const docs = () => { try { return app.getPath('documents'); } catch { return path.join(home, 'Documents'); } };

  const candidates = kind => {
    const ad = appData();
    if (kind === 'prism') return [path.join(ad, 'PrismLauncher'), path.join(home, '.var', 'app', 'org.prismlauncher.PrismLauncher', 'data', 'PrismLauncher'), path.join(home, '.local', 'share', 'PrismLauncher')];
    if (kind === 'multimc') {
      const l = [path.join(ad, 'multimc'), path.join(ad, 'MultiMC'), path.join(home, 'MultiMC'), path.join(home, 'Desktop', 'MultiMC'), path.join(home, 'Downloads', 'MultiMC'), 'C:\\MultiMC'];
      for (const k of ['ProgramFiles', 'ProgramFiles(x86)']) if (process.env[k]) l.push(path.join(process.env[k], 'MultiMC'));
      return l;
    }
    if (kind === 'atlauncher') return [path.join(ad, 'ATLauncher'), path.join(home, '.local', 'share', 'ATLauncher'), path.join(home, 'ATLauncher')];
    return [path.join(home, 'curseforge', 'minecraft'), path.join(docs(), 'curseforge', 'minecraft')];
  };

  const readCfg = async file => {
    const out = {};
    let txt = '';
    try { txt = await P.readFile(file, 'utf8'); } catch { return out; }
    for (const line of txt.split(/\r?\n/)) {
      const m = /^([^=#;\[][^=]*)=(.*)$/.exec(line);
      if (m) out[m[1].trim()] = m[2].trim();
    }
    return out;
  };
  const readJson = async (file, max = MAX_MANIFEST) => {
    const st = await P.stat(file);
    if (st.size > max) throw new Error('Manifest ist zu groß: ' + path.basename(file));
    return JSON.parse(await P.readFile(file, 'utf8'));
  };

  async function probe(kind, root) {
    if (!KINDS[kind] || typeof root !== 'string' || !root || !(await isDir(root))) return null;
    root = path.resolve(root);
    if (kind === 'prism' || kind === 'multimc') {
      const cfgFile = path.join(root, kind === 'prism' ? 'prismlauncher.cfg' : 'multimc.cfg');
      if (!(await exists(cfgFile))) return null;
      const cfg = await readCfg(cfgFile);
      const declared = cfg.InstanceDir || 'instances';
      let dir = path.isAbsolute(declared) ? declared : path.resolve(root, declared);
      if (!path.isAbsolute(declared) && !(dir === root || dir.startsWith(root + path.sep))) dir = path.join(root, 'instances');
      return (await isDir(dir)) ? { kind, root, instancesDir: dir } : null;
    }
    if (kind === 'atlauncher') {
      const d = path.join(root, 'instances');
      return (await isDir(d)) ? { kind, root, instancesDir: d } : null;
    }
    const d = await firstDir([path.join(root, 'Instances'), path.join(root, 'instances')]);
    return d ? { kind, root, instancesDir: d } : null;
  }

  async function instanceDirs(r) {
    const out = [];
    let ents = [];
    try { ents = await P.readdir(r.instancesDir, { withFileTypes: true }); } catch { return out; }
    for (const e of ents) {
      if (out.length >= MAX_INSTANCES) break;
      if (!e.isDirectory() || !plain(e.name)) continue;
      const dir = path.join(r.instancesDir, e.name);
      if (await firstFile(KINDS[r.kind].markers.map(m => path.join(dir, m)))) out.push(dir);
    }
    return out.sort();
  }

  const loaderName = raw => {
    switch (String(raw || '').trim().toLowerCase()) {
      case 'fabric': case 'fabricmc': case 'legacyfabric': case 'legacy fabric': return 'fabric';
      case 'quilt': case 'quiltmc': return 'quilt';
      case 'forge': return 'forge';
      case 'neoforge': case 'neoforged': return 'neoforge';
      case '': case 'vanilla': case 'none': case 'minecraft': return 'vanilla';
      default: return null;
    }
  };
  const MMC_UID = { 'net.fabricmc.fabric-loader': 'fabric', 'org.quiltmc.quilt-loader': 'quilt', 'net.minecraftforge': 'forge', 'net.neoforged': 'neoforge' };

  async function readInstance(r, dir) {
    const info = { ref: path.basename(dir), name: path.basename(dir), mc: '', loader: 'vanilla', loaderVersion: undefined, lastPlayed: 0, ram: 0, jvmArgs: '', gameDir: dir, icon: null, warnings: [] };
    if (r.kind === 'prism' || r.kind === 'multimc') {
      const cfg = await readCfg(path.join(dir, 'instance.cfg'));
      if (cfg.name) info.name = cfg.name;
      if (+cfg.lastLaunchTime > 0) info.lastPlayed = +cfg.lastLaunchTime;
      if (cfg.OverrideMemory === 'true' && +cfg.MaxMemAlloc > 0) info.ram = Math.round((+cfg.MaxMemAlloc / 1024) * 2) / 2;
      if (cfg.OverrideJavaArgs === 'true' && cfg.JvmArgs) info.jvmArgs = cfg.JvmArgs;
      const pack = await readJson(path.join(dir, 'mmc-pack.json'), 8 * 1024 * 1024).catch(() => ({}));
      for (const c of pack.components || []) {
        const uid = String(c.uid || '').toLowerCase();
        if (uid === 'net.minecraft') info.mc = String(c.version || '');
        else if (MMC_UID[uid]) { info.loader = MMC_UID[uid]; info.loaderVersion = c.version ? String(c.version) : undefined; }
        else if (/liteloader|ornithe|babric|btaloader/.test(uid)) info.warnings.push('Loader „' + c.uid + '“ wird nicht unterstützt');
      }
      info.gameDir = (await firstDir([path.join(dir, 'minecraft'), path.join(dir, '.minecraft')])) || dir;
      const key = cfg.iconKey;
      if (key && plain(key) && !['default', 'flame', 'fabric', 'forge', 'neoforge', 'quilt'].includes(key)) {
        info.icon = await firstFile(IMG.concat('ico').map(x => path.join(r.root, 'icons', key + '.' + x)));
      }
    } else if (r.kind === 'atlauncher') {
      const j = await readJson(path.join(dir, 'instance.json'));
      const l = j.launcher || {};
      if (l.name) info.name = String(l.name);
      info.mc = String(j.id || '');
      info.mods = Array.isArray(l.mods) ? l.mods.length : undefined;
      const lv = l.loaderVersion;
      if (lv && lv.type) {
        const n = loaderName(lv.type);
        if (n) { info.loader = n; info.loaderVersion = lv.version ? String(lv.version) : undefined; }
        else info.warnings.push('Loader „' + lv.type + '“ wird nicht unterstützt');
      }
      info.icon = await firstFile([path.join(dir, 'instance.png')]);
    } else {
      const j = await readJson(path.join(dir, 'minecraftinstance.json'));
      if (j.name) info.name = String(j.name);
      const bl = j.baseModLoader || {};
      info.mc = String(j.gameVersion || bl.minecraftVersion || '');
      info.mods = Array.isArray(j.installedAddons) ? j.installedAddons.length : undefined;
      const raw = String(bl.name || '');
      if (raw) {
        const i = raw.indexOf('-');
        const n = loaderName(i < 0 ? raw : raw.slice(0, i));
        if (n) {
          info.loader = n;
          let v = i < 0 ? '' : raw.slice(i + 1);
          if (info.mc && v.endsWith('-' + info.mc)) v = v.slice(0, -(info.mc.length + 1));
          info.loaderVersion = v || undefined;
        } else info.warnings.push('Loader „' + raw + '“ wird nicht unterstützt');
      }
      const img = typeof j.profileImagePath === 'string' ? j.profileImagePath : '';
      if (img && path.resolve(img).startsWith(path.resolve(dir) + path.sep) && (await exists(img))) info.icon = img;
    }
    if (info.loader !== 'vanilla' && !info.loaderVersion) info.loaderVersion = undefined;
    return info;
  }

  const countIn = async (base, entry, dirsOnly) => {
    try {
      const p = path.join(base, entry);
      const st = await P.lstat(p);
      if (st.isSymbolicLink()) return 0;
      if (!st.isDirectory()) return dirsOnly ? 0 : 1;
      const list = await P.readdir(p, { withFileTypes: true });
      return list.filter(e => !e.isSymbolicLink() && (dirsOnly ? e.isDirectory() : true)).length;
    } catch { return 0; }
  };
  const countBuckets = async gameDir => {
    const out = {};
    for (const [k, entries] of Object.entries(BUCKETS)) {
      let n = 0;
      for (const e of entries) n += await countIn(gameDir, e, k === 'saves');
      out[k] = n;
    }
    return out;
  };

  async function open(kind, root) {
    const r = await probe(kind, root);
    if (!r) throw new Error('Dieser Ordner sieht nicht nach ' + (KINDS[kind] ? KINDS[kind].name : 'einem Launcher') + ' aus');
    return r;
  }

  async function scan() {
    const found = [];
    const seen = new Set();
    for (const kind of Object.keys(KINDS)) {
      for (const c of candidates(kind)) {
        const r = await probe(kind, c).catch(() => null);
        if (!r) continue;
        const key = r.root.toLowerCase();
        if (seen.has(key)) continue;
        const n = (await instanceDirs(r)).length;
        if (!n) continue;
        seen.add(key);
        found.push({ kind, name: KINDS[kind].name, root: r.root, count: n });
      }
    }
    return found;
  }

  async function identify(p) {
    for (const base of [p, path.dirname(p)]) {
      for (const kind of Object.keys(KINDS)) {
        const r = await probe(kind, base).catch(() => null);
        if (!r) continue;
        const n = (await instanceDirs(r)).length;
        if (n) return { kind, name: KINDS[kind].name, root: r.root, count: n };
      }
    }
    return null;
  }

  async function list(kind, root) {
    const r = await open(kind, root);
    const out = [];
    for (const dir of await instanceDirs(r)) {
      try {
        const i = await readInstance(r, dir);
        out.push({ ref: i.ref, name: i.name, mc: i.mc, loader: i.loader, loaderVersion: i.loaderVersion, lastPlayed: i.lastPlayed, ram: i.ram, hasJvm: !!i.jvmArgs, warnings: i.warnings, ok: !!i.mc, counts: await countBuckets(i.gameDir) });
      } catch (e) {
        out.push({ ref: path.basename(dir), name: path.basename(dir), mc: '', loader: 'vanilla', ok: false, warnings: ['Nicht lesbar: ' + e.message], counts: {} });
      }
    }
    return out;
  }

  const noLinks = async src => !(await P.lstat(src)).isSymbolicLink();

  async function run({ kind, root, ref, sel }) {
    sel = sel || {};
    if (!plain(ref)) throw new Error('Ungültige Instanz');
    const r = await open(kind, root);
    const dir = path.join(r.instancesDir, ref);
    if (!(await isDir(dir))) throw new Error('Instanz nicht gefunden');
    const info = await readInstance(r, dir);
    if (!info.mc) throw new Error('Keine Minecraft-Version in der Instanz gefunden');
    const name = (String(sel.name || '').trim() || info.name).slice(0, 40);
    const inst = createInstance({ name, mc: info.mc, loader: info.loader, loaderVersion: info.loader === 'vanilla' ? undefined : info.loaderVersion });
    const patch = {};
    if (info.lastPlayed) patch.lastPlayed = info.lastPlayed;
    if (sel.ram && info.ram) patch.ram = Math.min(64, Math.max(1, info.ram));
    if (sel.jvm && info.jvmArgs) patch.jvmArgs = info.jvmArgs;
    try {
      const dest = instDir(inst.id);
      const keys = Object.keys(BUCKETS).filter(k => sel[k]);
      let step = 0;
      for (const k of keys) {
        send('status', `Importiere ${k} (${++step}/${keys.length})`);
        for (const e of BUCKETS[k]) {
          const src = path.join(info.gameDir, e);
          if (!(await exists(src)) || !(await noLinks(src))) continue;
          await P.cp(src, path.join(dest, e), { recursive: true, force: false, errorOnExist: false, dereference: false, filter: noLinks });
        }
      }
      if (info.icon) {
        const ext = path.extname(info.icon).toLowerCase();
        if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) await P.copyFile(info.icon, path.join(dest, 'cover' + ext)).catch(() => {});
      }
      if (Object.keys(patch).length) saveInst(loadInst().map(i => (i.id === inst.id ? { ...i, ...patch } : i)));
    } catch (e) {
      removeInstance(inst.id);
      throw e;
    }
    send('status', name + ' importiert');
    return { ...inst, ...patch, warnings: info.warnings };
  }

  return { scan, identify, list, run, KINDS };
};

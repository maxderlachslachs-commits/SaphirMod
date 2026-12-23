const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, clipboard, nativeImage, Notification, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const zlib = require('zlib');
const { spawn, execFile } = require('child_process');
const { pathToFileURL } = require('url');
const AdmZip = require('adm-zip');
const { Rpc } = require('./discord');
const makeCurseforge = require('./curseforge');
const mcp = require('./mcp/connect')(require('electron').app);
const makeLauncherImport = require('./launcherimport');
const { Client } = require('minecraft-launcher-core');
const { Auth } = require('msmc');
const { install: mh3Install, Context: Mh3Context, Cancelled: Mh3Cancelled } = require('./mh3updater');

const UA = { 'User-Agent': 'SaphirMod/1.0 (github.com/saphirmod)' };
const API = 'https://api.modrinth.com/v2';
const enc = v => encodeURIComponent(JSON.stringify(v));
let win;
let auth = null;
let authAt = 0;
let root, instRoot, instFile;
let mh3Ctx = null;
const running = new Set();
const liveLogs = {};
const procs = new Map();
const killReq = new Set();
const killed = new Set();
const killProc = c => {
  try {
    if (process.platform === 'win32') execFile('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true }, () => {});
    else c.kill('SIGKILL');
  } catch {}
};
/* Log-Fenster: je Modpack ein eigenes Fenster, neue Zeilen werden gebündelt live gesendet */
const logWins = new Map();
const logBuf = new Map();
let logFlush = 0;
const flushLogs = () => {
  logFlush = 0;
  for (const [id, lines] of logBuf) {
    const w = logWins.get(id);
    if (w && !w.isDestroyed()) w.webContents.send('logLines', { id, lines });
  }
  logBuf.clear();
};
const pushLog = (id, line) => {
  const a = liveLogs[id] || (liveLogs[id] = []);
  const add = String(line).replace(/(--accessToken\s+)\S+/g, '$1***').split(/\r?\n/).filter(Boolean);
  a.push(...add);
  if (a.length > 3000) a.splice(0, a.length - 3000);
  if (logWins.has(id)) {
    const b = logBuf.get(id) || [];
    b.push(...add);
    logBuf.set(id, b);
    if (!logFlush) logFlush = setTimeout(flushLogs, 120);
  }
};
const refocus = () => setTimeout(() => {
  if (!win || win.isDestroyed()) return;
  if (!win.isFocused()) win.focus();
  win.webContents.focus();
}, 60);
const openDialog = async o => {
  const r = await dialog.showOpenDialog(win, o);
  refocus();
  return r;
};
const saveDialog = async o => {
  const r = await dialog.showSaveDialog(win, o);
  refocus();
  return r;
};
const locFile = () => path.join(app.getPath('userData'), 'location.json');
const dataBase = () => {
  try {
    const d = JSON.parse(fs.readFileSync(locFile(), 'utf8')).dir;
    if (d && fs.existsSync(d)) return d;
  } catch {}
  return app.getPath('userData');
};
const applyBase = b => {
  root = path.join(b, 'minecraft');
  instRoot = path.join(b, 'instances');
};

/* Instanzliste im Speicher halten: wird sehr oft gelesen (idir, getInst, …), aber selten geschrieben */
let instCache = null;
const loadInst = () => {
  if (!instCache) {
    try { instCache = JSON.parse(fs.readFileSync(instFile, 'utf8')); } catch { instCache = []; }
    if (!Array.isArray(instCache)) instCache = [];
  }
  return instCache.map(i => ({ ...i }));
};
const saveInst = l => {
  instCache = l.map(i => ({ ...i }));
  fs.writeFileSync(instFile, JSON.stringify(instCache));
};
const instDir = id => path.join(instRoot, id);
const addPlaytime = (id, ms) => saveInst(loadInst().map(i => (i.id === id ? { ...i, playtime: (i.playtime || 0) + ms } : i)));
const getInst = id => loadInst().find(i => i.id === id);
const idir = id => {
  if (!getInst(id)) throw new Error('Modpack nicht gefunden');
  return instDir(id);
};
const safe = (id, ...p) => {
  const base = path.resolve(idir(id));
  const t = path.resolve(base, ...p);
  if (!t.startsWith(base + path.sep)) throw new Error('Ungültiger Pfad');
  return t;
};
const metaPath = id => path.join(instDir(id), 'saphirmod-mods.json');
const readMeta = id => {
  try { return JSON.parse(fs.readFileSync(metaPath(id), 'utf8')); } catch { return {}; }
};
const writeMeta = (id, m) => fs.writeFileSync(metaPath(id), JSON.stringify(m));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pack';
const send = (ch, d) => {
  if (win && !win.isDestroyed()) win.webContents.send(ch, d);
  if (ch === 'running' || ch === 'crashed') for (const w of logWins.values()) if (!w.isDestroyed()) w.webContents.send(ch, d);
};
const hashFile = (p, alg) => crypto.createHash(alg).update(fs.readFileSync(p)).digest('hex');
const loadersFor = inst => (inst.loader === 'quilt' ? ['quilt', 'fabric'] : [inst.loader]);
const LABEL = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };

const getJson = async url => {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' bei ' + url);
  return r.json();
};
const postJson = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { ...UA, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
};
const getBuffer = async url => {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error('Download fehlgeschlagen: ' + url);
  return Buffer.from(await r.arrayBuffer());
};
const download = async (url, dest) => {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, await getBuffer(url));
};

const COVER = /^cover\.(png|jpe?g|webp|gif)$/i;
const withCover = i => {
  try {
    const d = instDir(i.id);
    const f = fs.readdirSync(d).find(x => COVER.test(x));
    if (f) {
      const p = path.join(d, f);
      return { ...i, coverUrl: pathToFileURL(p).href + '?v=' + Math.round(fs.statSync(p).mtimeMs) };
    }
  } catch {}
  return i;
};
const clearCover = id => {
  const d = idir(id);
  for (const f of fs.readdirSync(d)) if (/^cover\./i.test(f)) fs.unlinkSync(path.join(d, f));
};
const coverFromUrl = async (id, url) => {
  try {
    const ext = path.extname(new URL(url).pathname).toLowerCase();
    await download(url, path.join(instDir(id), 'cover' + (/^\.(png|jpe?g|webp|gif)$/.test(ext) ? ext : '.png')));
  } catch {}
};

function createInstance({ name, mc, loader, loaderVersion }) {
  const inst = { id: slug(name) + '-' + Date.now().toString(36), name, mc, loader, loaderVersion };
  fs.mkdirSync(path.join(instDir(inst.id), 'mods'), { recursive: true });
  saveInst([...loadInst(), inst]);
  return inst;
}
/* Geteilte Ordner: Welten, Ressourcenpakete, Shader oder Screenshots können per Verknüpfung (Junction/Symlink)
   von einem anderen Modpack mitgenutzt werden */
const SHARE = ['saves', 'resourcepacks', 'shaderpacks', 'screenshots'];
const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const dropLink = p => { try { fs.unlinkSync(p); } catch { try { fs.rmdirSync(p); } catch {} } };
const linkDir = (target, link) => fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
const usersOf = (list, id, name) => list.filter(i => i.shared && i.shared[name] === id);
function shareOn(id, name, srcId) {
  if (!SHARE.includes(name)) throw new Error('Dieser Ordner kann nicht geteilt werden');
  if (id === srcId) throw new Error('Ein Modpack kann nicht mit sich selbst teilen');
  const list = loadInst();
  const me = list.find(i => i.id === id);
  const src = list.find(i => i.id === srcId);
  if (!me || !src) throw new Error('Modpack nicht gefunden');
  if (src.shared && src.shared[name]) throw new Error('„' + src.name + '“ nutzt diesen Ordner selbst von einem anderen Modpack. Bitte dieses als Quelle wählen');
  if (usersOf(list, id, name).length) throw new Error('Andere Modpacks nutzen diesen Ordner von hier. Bitte zuerst deren Teilen beenden');
  const mine = path.join(instDir(id), name);
  const theirs = path.join(instDir(srcId), name);
  fs.mkdirSync(theirs, { recursive: true });
  if (isLink(mine)) dropLink(mine);
  let backup = null;
  if (fs.existsSync(mine)) {
    if (fs.readdirSync(mine).length) {
      backup = mine + '.vorher';
      for (let n = 2; fs.existsSync(backup); n++) backup = mine + '.vorher' + n;
      fs.renameSync(mine, backup);
    } else fs.rmdirSync(mine);
  }
  linkDir(theirs, mine);
  saveInst(list.map(i => (i.id === id ? { ...i, shared: { ...(i.shared || {}), [name]: srcId } } : i)));
  return backup ? path.basename(backup) : null;
}
async function shareOff(id, name, copy) {
  const me = getInst(id);
  if (!me || !me.shared || !me.shared[name]) return;
  const mine = path.join(instDir(id), name);
  const from = path.join(instDir(me.shared[name]), name);
  dropLink(mine);
  fs.mkdirSync(mine, { recursive: true });
  if (copy && fs.existsSync(from)) await fs.promises.cp(from, mine, { recursive: true, filter: s => !isLink(s) });
  const shared = { ...me.shared };
  delete shared[name];
  saveInst(loadInst().map(i => (i.id === id ? { ...i, shared: Object.keys(shared).length ? shared : undefined } : i)));
}
function relinkAll() {
  for (const i of loadInst()) {
    for (const [name, srcId] of Object.entries(i.shared || {})) {
      try {
        if (!SHARE.includes(name) || !fs.existsSync(instDir(srcId)) || !fs.existsSync(instDir(i.id))) continue;
        const mine = path.join(instDir(i.id), name);
        const theirs = path.join(instDir(srcId), name);
        fs.mkdirSync(theirs, { recursive: true });
        if (isLink(mine)) dropLink(mine);
        else if (fs.existsSync(mine)) {
          if (fs.readdirSync(mine).length) continue;
          fs.rmdirSync(mine);
        }
        linkDir(theirs, mine);
      } catch {}
    }
  }
}
const removeInstance = id => {
  for (const n of SHARE) {
    const p = path.join(instDir(id), n);
    if (isLink(p)) dropLink(p);
  }
  saveInst(loadInst().filter(i => i.id !== id));
  fs.rmSync(instDir(id), { recursive: true, force: true });
};

const OPENS = ['java.lang.invoke', 'java.lang', 'java.lang.reflect', 'java.util', 'java.net', 'java.io', 'java.nio', 'sun.nio.ch', 'jdk.internal.misc'];
// MCLC ignoriert "arguments.jvm" der Forge/NeoForge-Version-JSON (Modulpfad, --add-opens, --add-modules ...).
// Ohne diese Argumente scheitert modernes Forge (1.17+) mit "module java.base does not opens java.lang.invoke".
const loaderJvmArgs = custom => {
  try {
    const f = path.join(root, 'versions', custom, custom + '.json');
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    const raw = (j.arguments && j.arguments.jvm) || [];
    const sep = process.platform === 'win32' ? ';' : ':';
    const lib = path.join(root, 'libraries');
    const out = [];
    for (const a of raw) {
      if (typeof a !== 'string') continue;
      const v = a
        .replace(/\$\{library_directory\}/g, lib)
        .replace(/\$\{classpath_separator\}/g, sep)
        .replace(/\$\{version_name\}/g, custom);
      if (v.includes('${')) continue;
      out.push(v);
    }
    return out;
  } catch {
    return [];
  }
};
const javaCache = new Map();
const javaJobs = new Map();

const guessJava = mc => {
  const p = String(mc).split('.').map(n => parseInt(n, 10) || 0);
  if (p[0] >= 26) return 25;
  if (p[0] === 1) {
    if (p[1] <= 16) return 8;
    if (p[1] < 20 || (p[1] === 20 && p[2] < 5)) return 17;
  }
  return 21;
};

const requiredJava = async mc => {
  if (javaCache.has(mc)) return javaCache.get(mc);
  let major = 0;
  try {
    const man = await getJson('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
    const v = man.versions.find(x => x.id === mc);
    if (v) {
      const j = await getJson(v.url);
      major = j.javaVersion ? j.javaVersion.majorVersion : 8;
    }
  } catch {}
  if (!major) major = guessJava(mc);
  if (major === 16) major = 17;
  javaCache.set(mc, major);
  return major;
};

const javaMajorOnce = bin => new Promise(resolve => {
  execFile(bin, ['-version'], { timeout: 20000, windowsHide: true }, (e, so, se) => {
    const t = /version "(\d+)(?:\.(\d+))?/.exec(String(se || '') + String(so || ''));
    if (!t) return resolve(0);
    resolve(+t[1] === 1 ? +t[2] : +t[1]);
  });
});
const javaMajor = async bin => (await javaMajorOnce(bin)) || (await javaMajorOnce(bin));

// Java gilt nur als nutzbar, wenn die Version passt und die Installation vollständig ist
// (Java 9+ braucht lib/tzdb.dat; fehlt sie, stürzt Forge mit FileNotFoundException ab).
const javaOk = async (bin, major) => {
  if ((await javaMajor(bin)) !== major) return false;
  if (bin === 'java' || major < 9) return true;
  return fs.existsSync(path.join(path.dirname(bin), '..', 'lib', 'tzdb.dat'));
};

// Bereits installierte Javas suchen (JAVA_HOME + übliche Installationsordner)
const systemJavaCandidates = () => {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java';
  const out = [];
  if (process.env.JAVA_HOME) out.push(path.join(process.env.JAVA_HOME, 'bin', exe));
  const roots = process.platform === 'win32'
    ? ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].map(k => process.env[k]).filter(Boolean).flatMap(b => ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto', 'Semeru', 'Programs\\Eclipse Adoptium'].map(d => path.join(b, d)))
    : ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines', path.join(os.homedir(), '.sdkman/candidates/java')];
  for (const r of roots) {
    try {
      for (const e of fs.readdirSync(r, { withFileTypes: true })) {
        if (!e.isDirectory()) continue;
        const b = findJava(path.join(r, e.name), 2);
        if (b) out.push(b);
      }
    } catch {}
  }
  return out;
};

const findJava = (dir, depth = 5) => {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java';
  const direct = path.join(dir, 'bin', exe);
  if (fs.existsSync(direct)) return direct;
  if (depth <= 0 || !fs.existsSync(dir)) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const r = findJava(path.join(dir, e.name), depth - 1);
    if (r) return r;
  }
  return null;
};

const downloadProgress = async (url, dest, label) => {
  const r = await fetch(url, { headers: UA, redirect: 'follow' });
  if (!r.ok) throw new Error('Download fehlgeschlagen (HTTP ' + r.status + ')');
  const total = +r.headers.get('content-length') || 0;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(dest);
  const reader = r.body.getReader();
  let got = 0;
  let last = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!out.write(value)) await new Promise(res => out.once('drain', res));
    got += value.length;
    if (Date.now() - last > 200) {
      last = Date.now();
      send('status', total ? `${label} ${Math.round((got / total) * 100)} %` : label);
    }
  }
  await new Promise((res, rej) => out.end(e => (e ? rej(e) : res())));
};

const adoptiumUrl = major => {
  const os = { win32: 'windows', darwin: 'mac', linux: 'linux' }[process.platform];
  const arch = { x64: 'x64', arm64: 'aarch64', ia32: 'x86-32' }[process.arch];
  if (!os || !arch) throw new Error('Diese Plattform wird für den Java-Download nicht unterstützt');
  return `https://api.adoptium.net/v3/binary/latest/${major}/ga/${os}/${arch}/jre/hotspot/normal/eclipse`;
};

async function installJava(major) {
  const dir = path.join(root, 'runtime', 'java-' + major);
  const have = findJava(dir);
  if (have && (await javaOk(have, major))) return have;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const win = process.platform === 'win32';
  const arc = path.join(root, 'runtime', `java-${major}${win ? '.zip' : '.tar.gz'}`);
  try {
    await downloadProgress(adoptiumUrl(major), arc, `Lade Java ${major}`);
    send('status', `Entpacke Java ${major}…`);
    if (win) new AdmZip(arc).extractAllTo(dir, true);
    else {
      await new Promise((res, rej) => {
        spawn('tar', ['-xzf', arc, '-C', dir]).on('error', rej).on('close', c => (c === 0 ? res() : rej(new Error('Entpacken fehlgeschlagen'))));
      });
    }
  } finally {
    fs.rmSync(arc, { force: true });
  }
  const bin = findJava(dir);
  if (!bin) throw new Error('Java-Installation unvollständig');
  if (!win) {
    try { fs.chmodSync(bin, 0o755); } catch {}
  }
  if (!(await javaOk(bin, major))) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw new Error('Heruntergeladene Java-Version ist nicht lauffähig');
  }
  return bin;
}

async function resolveJava(inst) {
  const s = getSettings();
  const custom = String(s.javaPath || '').trim();
  const major = await requiredJava(inst.mc);
  // Manuell nur, wenn wirklich ein Pfad eingetragen ist (sonst würde die System-Java genutzt)
  const own = String(inst.javaPath || '').trim();
  if (own) {
    if (!(await javaMajor(own))) throw new Error('Java-Pfad dieses Modpacks ist ungültig: ' + own);
    return own;
  }
  if (s.javaAuto === false && custom) return custom;
  if (custom && (await javaOk(custom, major))) return custom;
  const managed = findJava(path.join(root, 'runtime', 'java-' + major));
  if (managed && (await javaOk(managed, major))) return managed;
  for (const c of systemJavaCandidates()) {
    if (await javaOk(c, major)) return c;
  }
  if ((await javaMajor('java')) === major) return 'java';
  const key = String(major);
  if (!javaJobs.has(key)) javaJobs.set(key, installJava(major).finally(() => javaJobs.delete(key)));
  try {
    const bin = await javaJobs.get(key);
    send('status', `Java ${major} bereit`);
    return bin;
  } catch (e) {
    // Bewusst kein Fallback auf eine andere Java-Version: z. B. Forge 1.20.1 startet mit Java 25 nicht.
    throw new Error(`Java ${major} für Minecraft ${inst.mc} konnte nicht geladen werden: ${e.message}`);
  }
}

const runInstaller = (jar, javaBin) => new Promise((resolve, reject) => {
  const lp = path.join(root, 'launcher_profiles.json');
  if (!fs.existsSync(lp)) fs.writeFileSync(lp, JSON.stringify({ profiles: {} }));
  const p = spawn(javaBin || 'java', ['-jar', jar, '--installClient', root], { cwd: root, windowsHide: true });
  let errText = '';
  p.stderr.on('data', d => { errText += d; });
  p.stdout.on('data', () => send('status', 'Installiere Loader…'));
  p.on('error', () => reject(new Error('Java konnte nicht gestartet werden')));
  p.on('close', c => {
    if (c === 0) return resolve();
    const tail = errText.trim().split('\n').slice(-2).join(' ');
    reject(new Error('Loader-Installer fehlgeschlagen' + (tail ? ': ' + tail : '')));
  });
});

const loaderBase = l => (l === 'fabric' ? 'https://meta.fabricmc.net/v2/versions/loader' : 'https://meta.quiltmc.org/v3/versions/loader');

async function loaderVersion(inst) {
  if (inst.loaderVersion) return inst.loaderVersion;
  const { mc, loader } = inst;
  let v;
  if (loader === 'fabric' || loader === 'quilt') {
    const l = await getJson(`${loaderBase(loader)}/${mc}`);
    if (!l.length) throw new Error(`${LABEL[loader]} für ${mc} nicht verfügbar`);
    v = l[0].loader.version;
  } else if (loader === 'forge') {
    const p = await getJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
    v = p.promos[mc + '-recommended'] || p.promos[mc + '-latest'];
    if (!v) throw new Error('Forge für ' + mc + ' nicht verfügbar');
  } else {
    const parts = mc.split('.');
    const prefix = `${parts[1]}.${parts[2] || 0}.`;
    const r = await getJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');
    const c = r.versions.filter(x => x.startsWith(prefix) && !x.includes('beta'));
    if (!c.length) throw new Error('NeoForge für ' + mc + ' nicht verfügbar');
    v = c[c.length - 1];
  }
  inst.loaderVersion = v;
  saveInst(loadInst().map(i => (i.id === inst.id ? { ...i, loaderVersion: v } : i)));
  return v;
}

async function ensureLoader(inst) {
  const { mc, loader } = inst;
  if (loader === 'vanilla') return null;
  const v = await loaderVersion(inst);
  if (loader === 'fabric' || loader === 'quilt') {
    const profile = await getJson(`${loaderBase(loader)}/${mc}/${v}/profile/json`);
    const dir = path.join(root, 'versions', profile.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, profile.id + '.json'), JSON.stringify(profile));
    return profile.id;
  }
  const id = loader === 'forge' ? `${mc}-forge-${v}` : `neoforge-${v}`;
  const url = loader === 'forge'
    ? `https://maven.minecraftforge.net/net/minecraftforge/forge/${mc}-${v}/forge-${mc}-${v}-installer.jar`
    : `https://maven.neoforged.net/releases/net/neoforged/neoforge/${v}/neoforge-${v}-installer.jar`;
  if (!fs.existsSync(path.join(root, 'versions', id, id + '.json'))) {
    const jar = path.join(root, 'installers', path.basename(url));
    send('status', 'Lade Loader-Installer');
    await download(url, jar);
    await runInstaller(jar, await resolveJava(inst));
    if (!fs.existsSync(path.join(root, 'versions', id, id + '.json'))) throw new Error('Loader-Version nicht gefunden: ' + id);
  }
  return id;
}

/* Laut mrpack-Spezifikation dürfen Downloads nur von diesen Hosts kommen */
const MR_HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com'];
const BLOCKED_EXT = /\.(exe|bat|cmd|com|scr|msi|ps1|vbs|vbe|lnk|pif|hta|reg)$/i;
async function importMrpack(buf, iconUrl) {
  const zip = new AdmZip(buf);
  const entry = zip.getEntry('modrinth.index.json');
  if (!entry) throw new Error('Keine gültige .mrpack-Datei');
  const idx = JSON.parse(entry.getData().toString('utf8'));
  const d = idx.dependencies || {};
  if (!d.minecraft) throw new Error('Pack enthält keine Minecraft-Version');
  const map = { 'fabric-loader': 'fabric', 'quilt-loader': 'quilt', forge: 'forge', neoforge: 'neoforge' };
  const key = Object.keys(map).find(k => d[k]);
  const inst = createInstance({
    name: idx.name || 'Modpack',
    mc: d.minecraft,
    loader: key ? map[key] : 'vanilla',
    loaderVersion: key ? d[key] : undefined
  });
  try {
    const dir = path.resolve(instDir(inst.id));
    const files = (idx.files || []).filter(f => !f.env || f.env.client !== 'unsupported');
    const skipped = [];
    let next = 0;
    let done = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < files.length) {
        const f = files[next++];
        const rel = String(f.path || '');
        const dest = path.resolve(dir, rel);
        if (!rel || !dest.startsWith(dir + path.sep)) { skipped.push(`${rel || '?'}  (ungültiger Pfad)`); continue; }
        if (BLOCKED_EXT.test(rel)) { skipped.push(`${rel}  (Dateityp aus Sicherheitsgründen blockiert)`); continue; }
        const urls = Array.isArray(f.downloads) ? f.downloads : [];
        const url = urls.find(u => { try { const x = new URL(u); return x.protocol === 'https:' && MR_HOSTS.includes(x.hostname); } catch { return false; } });
        if (!url) { skipped.push(`${rel}  (Download-Quelle nicht erlaubt: ${urls[0] ? String(urls[0]).slice(0, 80) : 'keine'})`); continue; }
        const buf = await getBuffer(url);
        const h = f.hashes || {};
        const want512 = String(h.sha512 || '').toLowerCase();
        const want1 = String(h.sha1 || '').toLowerCase();
        if ((want512 && crypto.createHash('sha512').update(buf).digest('hex') !== want512) || (!want512 && want1 && crypto.createHash('sha1').update(buf).digest('hex') !== want1)) {
          skipped.push(`${rel}  (Prüfsumme stimmt nicht)`);
          continue;
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf);
        send('status', `Pack-Dateien ${++done}/${files.length}`);
      }
    }));
    let entries = 0;
    let bytes = 0;
    for (const prefix of ['overrides/', 'client-overrides/']) {
      for (const en of zip.getEntries()) {
        if (en.isDirectory || !en.entryName.startsWith(prefix)) continue;
        if (++entries > 30000 || (bytes += en.header.size) > 4 * 1024 ** 3) throw new Error('Das Modpack enthält zu viele bzw. zu große Dateien');
        const rel = en.entryName.slice(prefix.length);
        const dest = path.resolve(dir, rel);
        if (!dest.startsWith(dir + path.sep)) { skipped.push(`${rel}  (ungültiger Pfad)`); continue; }
        if (BLOCKED_EXT.test(rel)) { skipped.push(`${rel}  (Dateityp aus Sicherheitsgründen blockiert)`); continue; }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, en.getData());
      }
    }
    if (iconUrl) await coverFromUrl(inst.id, iconUrl);
    if (skipped.length) {
      fs.writeFileSync(path.join(dir, 'skipped-mods.txt'), 'Diese Dateien wurden beim Import übersprungen (nicht erlaubte Quelle, falsche Prüfsumme oder blockierter Dateityp):\n\n' + skipped.join('\n') + '\n');
      inst.skipped = skipped.length;
    }
  } catch (e) {
    removeInstance(inst.id);
    throw e;
  }
  return inst;
}

const li = makeLauncherImport({ fs, path, os, app, createInstance, removeInstance, instDir, saveInst, loadInst, send });
/* Exportierte Prism-/MultiMC-Zip: in einen Temp-Ordner entpacken und über den Launcher-Import übernehmen */
async function importPrismZip(zip, prefix) {
  const tmp = fs.mkdtempSync(path.join(app.getPath('temp'), 'saphir-prism-'));
  const dir = path.join(tmp, 'instances', 'import');
  try {
    for (const e of zip.getEntries()) {
      if (e.isDirectory || !e.entryName.startsWith(prefix)) continue;
      const out = path.join(dir, e.entryName.slice(prefix.length));
      if (!out.startsWith(dir + path.sep)) continue;
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, e.getData());
    }
    fs.writeFileSync(path.join(tmp, 'prismlauncher.cfg'), '');
    fs.mkdirSync(path.join(tmp, 'icons'));
    for (const n of fs.readdirSync(dir)) if (/\.(png|jpe?g|webp|gif|ico)$/i.test(n)) fs.copyFileSync(path.join(dir, n), path.join(tmp, 'icons', n));
    const sel = { mods: true, config: true, options: true, saves: true, resourcepacks: true, shaderpacks: true, screenshots: true, ram: true };
    return await li.run({ kind: 'prism', root: tmp, ref: 'import', sel });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
const cf = makeCurseforge({ getSettings: () => getSettings(), UA, download, createInstance, removeInstance, instDir, send, path, fs, AdmZip });
async function importAny(buf, icon) {
  const zip = new AdmZip(buf);
  const prism = zip.getEntries().find(e => /^([^/]+\/)?mmc-pack\.json$/.test(e.entryName));
  if (prism) return importPrismZip(zip, prism.entryName.slice(0, -'mmc-pack.json'.length));
  if (zip.getEntry('modrinth.index.json')) return importMrpack(buf, icon);
  if (zip.getEntry('manifest.json')) return cf.importCurseforge(zip);
  throw new Error('Unbekanntes Modpack-Format (erwartet .mrpack oder CurseForge-ZIP)');
}

const DEF = { font: 'auto', preHook: '', wrapperHook: '', postHook: '', maxDownloads: 2, lang: 'en', ram: 4, javaPath: '', width: 854, height: 480, fullscreen: false, jvmArgs: '', javaAuto: true, minimize: false, bg: 'saphir', c1: '#243e75', c2: '#0b1630', dim: 55, blur: 0, accent: '#2f5fe0', anim: true, fx: true, spin: false, sound: true, soundVol: 50, discord: false, discordId: '', discordPack: true, discordImage: 'logo', cfKey: '', ui: 'v1', soundPack: 'auto', hoverSound: true, logAuto: false, notify: true, rememberWin: true, hwAccel: true, autoUpdates: false, confirmQuit: true, logWrap: false, logFont: 12, logTop: false, autoBackup: false, backupKeep: 5, breakMin: 0, srvStatus: true, snapAuto: true, snapKeep: 5 };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settingsCache = null;
const getSettings = () => {
  if (!settingsCache) {
    try { settingsCache = { ...DEF, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { settingsCache = { ...DEF }; }
  }
  return { ...settingsCache };
};
/* Mehrere Konten: accounts.bin (verschlüsselt) = { active, list: [{ id, name, token, skin }] } */
const accountsFile = () => path.join(app.getPath('userData'), 'accounts.bin');
const authFile = () => path.join(app.getPath('userData'), 'auth.bin'); // alt (nur ein Konto)
const readSecret = file => {
  try {
    const b = fs.readFileSync(file);
    const d = b.subarray(1);
    return b[0] === 1 ? safeStorage.decryptString(d) : d.toString('utf8');
  } catch { return null; }
};
const loadAccounts = () => {
  try {
    const s = JSON.parse(readSecret(accountsFile()));
    if (Array.isArray(s.list)) return s;
  } catch {}
  return { active: null, list: [] };
};
const saveAccounts = s => {
  try {
    const t = JSON.stringify(s);
    const e = safeStorage.isEncryptionAvailable();
    const data = e ? safeStorage.encryptString(t) : Buffer.from(t);
    fs.writeFileSync(accountsFile(), Buffer.concat([Buffer.from([e ? 1 : 0]), data]), { mode: 0o600 });
  } catch {}
};
/* Meldet ein Konto an und speichert es. stillWanted verhindert, dass eine späte Antwort das Konto zurückwechselt */
async function finishAuth(xbox, stillWanted = () => true) {
  const mc = await xbox.getMinecraft();
  const { id, name, skins = [] } = mc.profile;
  let skin = null;
  try {
    const sk = skins.find(x => x.state === 'ACTIVE') || skins[0];
    if (sk) skin = toDataUrl(await getBuffer(sk.url.replace(/^http:/, 'https:')));
  } catch {}
  if (!stillWanted()) return null;
  const s = loadAccounts();
  const old = s.list.find(a => a.id === id);
  const entry = { id, name, token: xbox.save(), skin: skin || (old && old.skin) || null };
  if (old) s.list[s.list.indexOf(old)] = entry;
  else s.list.push(entry);
  s.active = id;
  saveAccounts(s);
  try { fs.unlinkSync(authFile()); } catch {}
  auth = mc.mclc();
  authAt = Date.now();
  return name;
}
const refreshAuth = async () => {
  const s = loadAccounts();
  const acc = s.list.find(a => a.id === s.active);
  if (acc) return finishAuth(await new Auth('select_account').refresh(acc.token), () => loadAccounts().active === acc.id);
  const legacy = !s.list.length && readSecret(authFile());
  return legacy ? finishAuth(await new Auth('select_account').refresh(legacy)) : null;
};

/* Fenstergröße/-position merken (nur, wenn sie noch auf einem Bildschirm liegt) */
const boundsFile = () => path.join(app.getPath('userData'), 'window.json');
const savedBounds = () => {
  if (!getSettings().rememberWin) return null;
  try {
    const b = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    const ok = screen.getAllDisplays().some(d => {
      const a = d.workArea;
      return b.x + 80 > a.x && b.x < a.x + a.width - 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 60;
    });
    return ok ? b : null;
  } catch { return null; }
};
const saveBounds = () => {
  if (!win || win.isDestroyed() || !getSettings().rememberWin) return;
  try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() })); } catch {}
};

function createWindow() {
  const b = savedBounds();
  win = new BrowserWindow({
    width: b ? b.width : 1180,
    height: b ? b.height : 780,
    ...(b ? { x: b.x, y: b.y } : {}),
    minWidth: 980,
    minHeight: 640,
    frame: false,
    show: false,
    icon: logoFile() || undefined,
    backgroundColor: '#0b1630',
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  /* Links aus Projektbeschreibungen dürfen das Launcher-Fenster nie wegnavigieren */
  win.webContents.on('will-navigate', (e, u) => {
    if (!u.startsWith('file:')) {
      e.preventDefault();
      if (/^https:\/\//.test(u)) shell.openExternal(u);
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    if (b && b.max) win.maximize();
    win.show();
  });
  let bt = 0;
  const qb = () => { clearTimeout(bt); bt = setTimeout(saveBounds, 400); };
  win.on('resize', qb);
  win.on('move', qb);
  win.on('close', e => {
    saveBounds();
    if (running.size && getSettings().confirmQuit && !win._forceClose) {
      e.preventDefault();
      dialog.showMessageBox(win, { type: 'question', buttons: ['Launcher schließen', 'Abbrechen'], defaultId: 1, cancelId: 1, title: 'SaphirMod', message: 'Minecraft läuft noch.', detail: 'Das Spiel läuft weiter, aber Spielzeit und Logs werden nicht mehr erfasst.' }).then(r => {
        if (r.response === 0) {
          win._forceClose = true;
          win.close();
        }
      });
    }
  });
  win.on('closed', () => {
    for (const w of logWins.values()) if (!w.isDestroyed()) w.close();
  });
  win.on('focus', () => win.webContents.focus());
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && i.key === 'F12') win.webContents.toggleDevTools();
  });
}

/* Hardwarebeschleunigung muss vor app.ready abgeschaltet werden */
try {
  const raw = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8'));
  if (raw.hwAccel === false) app.disableHardwareAcceleration();
} catch {}

/* Desktop-Verknüpfungen starten den Launcher mit --launch=<id> */
const argLaunch = argv => {
  const a = (argv || []).find(x => typeof x === 'string' && x.startsWith('--launch='));
  return a ? a.slice(9).replace(/^"|"$/g, '') : null;
};
let pendingLaunch = argLaunch(process.argv);
ipcMain.handle('pendingLaunch', () => {
  const id = pendingLaunch;
  pendingLaunch = null;
  return id && getInst(id) ? id : null;
});
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else app.on('second-instance', (_, argv) => {
  if (!win) return;
  const lid = argLaunch(argv);
  if (lid) send('launchReq', lid);
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  if (!gotLock) return;
  applyBase(dataBase());
  instFile = path.join(app.getPath('userData'), 'instances.json');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(instRoot, { recursive: true });
  relinkAll();
  createWindow();
  presence();
});
app.on('before-quit', () => rpc.stop());
app.on('window-all-closed', () => app.quit());

const KIND = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };
const worldsOf = id => {
  const d = path.join(idir(id), 'saves');
  return fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) : [];
};
const relDir = (kind, world) => {
  if (kind !== 'datapack') return KIND[kind];
  if (!world || /[\\/]|\.\./.test(world)) throw new Error('Bitte zuerst eine Welt wählen');
  return path.join('saves', world, 'datapacks');
};

async function pickVersion(inst, projectId, kind, versionId) {
  if (versionId) return getJson(`${API}/version/${versionId}`);
  const q = [`game_versions=${enc([inst.mc])}`];
  if (kind === 'mod' && inst.loader !== 'vanilla') q.push(`loaders=${enc(loadersFor(inst))}`);
  const vs = await getJson(`${API}/project/${projectId}/version?${q.join('&')}`);
  if (!vs.length) throw new Error('Keine passende Version');
  return vs[0];
}

async function installVersion(instId, v, info, kind, rel, inst, seen) {
  seen.add(v.project_id);
  const file = v.files.find(f => f.primary) || v.files[0];
  await download(file.url, path.join(instDir(instId), rel, file.filename));
  const meta = readMeta(instId);
  meta[`${v.project_id}|${rel}`] = { ...info, id: v.project_id, file: file.filename, dir: rel, versionId: v.id };
  writeMeta(instId, meta);
  if (kind !== 'mod') return;
  for (const dep of v.dependencies || []) {
    if (dep.dependency_type !== 'required' || !dep.project_id || seen.has(dep.project_id)) continue;
    if (readMeta(instId)[`${dep.project_id}|${rel}`]) continue;
    try {
      const dv = await pickVersion(inst, dep.project_id, kind, dep.version_id);
      const p = await getJson(`${API}/project/${dep.project_id}`);
      await installVersion(instId, dv, { title: p.title, description: p.description, icon: p.icon_url, author: '' }, kind, rel, inst, seen);
    } catch {}
  }
}

ipcMain.handle('win', (e, a) => {
  const w = BrowserWindow.fromWebContents(e.sender) || win;
  if (a === 'close') w.close();
  if (a === 'min') w.minimize();
  if (a === 'max') (w.isMaximized() ? w.unmaximize() : w.maximize());
  if (a === 'top') {
    w.setAlwaysOnTop(!w.isAlwaysOnTop());
    return w.isAlwaysOnTop();
  }
});

/* ───────── Log-Fenster ───────── */
function openLogWindow(id) {
  const inst = getInst(id);
  if (!inst) throw new Error('Modpack nicht gefunden');
  const old = logWins.get(id);
  if (old && !old.isDestroyed()) {
    if (old.isMinimized()) old.restore();
    old.focus();
    return true;
  }
  const s = getSettings();
  const w = new BrowserWindow({
    width: 980,
    height: 640,
    minWidth: 620,
    minHeight: 380,
    frame: false,
    show: false,
    title: 'Logs · ' + inst.name,
    icon: logoFile() || undefined,
    backgroundColor: s.ui === 'v3' ? '#0b0d13' : s.ui === 'v2' || s.ui === 'v4' ? '#07090e' : '#0b1630',
    alwaysOnTop: !!s.logTop,
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  logWins.set(id, w);
  w.loadFile(path.join(__dirname, 'renderer', 'logs.html'), { query: { id } });
  w.once('ready-to-show', () => w.show());
  w.on('closed', () => {
    if (logWins.get(id) === w) logWins.delete(id);
  });
  w.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && i.key === 'F12') w.webContents.toggleDevTools();
  });
  return true;
}
ipcMain.handle('openLogWindow', (_, id) => openLogWindow(id));
ipcMain.handle('logInfo', (_, id) => {
  const i = getInst(id);
  if (!i) throw new Error('Modpack nicht gefunden');
  return { id: i.id, name: i.name, mc: i.mc, loader: i.loader, running: running.has(id) };
});
const notify = (title, body, onClick, force) => {
  if ((!force && !getSettings().notify) || !Notification.isSupported()) return;
  try {
    const n = new Notification({ title, body, icon: logoFile() || undefined, silent: false });
    if (onClick) n.on('click', onClick);
    n.show();
  } catch {}
};
const showMain = () => {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
};
ipcMain.handle('sysInfo', () => ({ totalGB: os.totalmem() / 2 ** 30, version: app.getVersion() }));
ipcMain.handle('openUrl', (_, u) => (/^https:\/\//.test(u) ? shell.openExternal(u) : null));
ipcMain.handle('versions', async () => {
  const m = await getJson('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
  return m.versions.filter(v => v.type === 'release').slice(0, 40).map(v => v.id);
});

ipcMain.handle('instances', () => loadInst().map(withCover));
let pendingCover = null;
ipcMain.handle('pickCover', async (_, reset) => {
  if (reset) {
    pendingCover = null;
    return null;
  }
  const r = await openDialog({ filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  pendingCover = r.filePaths[0];
  return path.basename(pendingCover);
});
ipcMain.handle('create', (_, o) => {
  if (!['fabric', 'forge', 'neoforge', 'quilt', 'vanilla'].includes(o.loader)) throw new Error('Ungültiger Loader');
  const inst = createInstance({ name: String(o.name).slice(0, 40), mc: String(o.mc), loader: o.loader });
  if (o.cover && pendingCover) {
    try { fs.copyFileSync(pendingCover, path.join(instDir(inst.id), 'cover' + path.extname(pendingCover).toLowerCase())); } catch {}
  }
  pendingCover = null;
  return inst;
});
ipcMain.handle('focus', () => {
  refocus();
});
ipcMain.handle('deleteInstance', (_, id) => {
  idir(id);
  const list = loadInst();
  for (const n of SHARE) {
    const u = usersOf(list, id, n);
    if (u.length) throw new Error(`„${u[0].name}“ nutzt den Ordner „${n}“ dieses Modpacks. Bitte zuerst das Teilen dort beenden`);
  }
  removeInstance(id);
  return true;
});
ipcMain.handle('setCover', async (_, id) => {
  idir(id);
  const r = await openDialog({ filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }], properties: ['openFile'] });
  if (r.canceled) return false;
  clearCover(id);
  fs.copyFileSync(r.filePaths[0], path.join(instDir(id), 'cover' + path.extname(r.filePaths[0]).toLowerCase()));
  return true;
});
ipcMain.handle('clearCover', (_, id) => {
  clearCover(id);
  return true;
});

ipcMain.handle('importFile', async () => {
  const r = await openDialog({ filters: [{ name: 'Modpack (Modrinth / CurseForge / Prism)', extensions: ['mrpack', 'zip'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  return importAny(fs.readFileSync(r.filePaths[0]));
});

ipcMain.handle('importCode', async (_, code) => cf.importCode(code));
ipcMain.handle('cfTest', async (_, key) => cf.testKey(typeof key === 'string' ? key : undefined));

ipcMain.handle('importPath', async (_, p) => {
  if (typeof p !== 'string' || !/\.(mrpack|zip)$/i.test(p) || !fs.existsSync(p)) throw new Error('Bitte eine .mrpack- oder CurseForge-ZIP-Datei verwenden');
  return importAny(fs.readFileSync(p));
});
/* Import aus anderen Launchern */
ipcMain.handle('liScan', () => li.scan());
ipcMain.handle('liPick', async () => {
  const r = await openDialog({ properties: ['openDirectory'], title: 'Ordner des Launchers wählen' });
  if (r.canceled) return null;
  const found = await li.identify(r.filePaths[0]);
  if (!found) throw new Error('In diesem Ordner wurde kein unterstützter Launcher mit Instanzen gefunden');
  return found;
});
ipcMain.handle('liList', (_, { kind, root }) => li.list(String(kind), String(root)));
ipcMain.handle('liImport', (_, o) => li.run({ kind: String(o.kind), root: String(o.root), ref: o.ref, sel: o.sel }).then(withCover));

/* Geteilte Ordner */
ipcMain.handle('shareInfo', (_, id) => {
  const list = loadInst();
  const me = list.find(i => i.id === id);
  if (!me) throw new Error('Modpack nicht gefunden');
  const nameOf = x => (list.find(i => i.id === x) || {}).name || '?';
  return {
    folders: SHARE.map(n => ({
      name: n,
      from: me.shared && me.shared[n] ? { id: me.shared[n], name: nameOf(me.shared[n]) } : null,
      usedBy: usersOf(list, id, n).map(i => i.name)
    })),
    others: list.filter(i => i.id !== id).map(i => ({ id: i.id, name: i.name, shared: i.shared || {} }))
  };
});
ipcMain.handle('shareSet', async (_, { id, name, src, copy }) => {
  idir(id);
  if (running.has(id) || (src && running.has(src))) throw new Error('Bitte zuerst Minecraft beenden');
  if (src) return { backup: shareOn(id, String(name), String(src)) };
  await shareOff(id, String(name), copy !== false);
  return { backup: null };
});

ipcMain.handle('duplicate', async (_, id) => {
  const src = getInst(id);
  const base = idir(id);
  const copy = { ...src, id: slug(src.name) + '-' + Date.now().toString(36), name: (src.name + ' (Kopie)').slice(0, 40), playtime: 0, fav: false };
  delete copy.lastPlayed;
  await fs.promises.cp(base, instDir(copy.id), { recursive: true, filter: s => !isLink(s) });
  saveInst([...loadInst(), copy]);
  relinkAll();
  return withCover(copy);
});

ipcMain.handle('installPack', async (_, { id, icon, versionId }) => {
  const v = versionId ? await getJson(`${API}/version/${versionId}`) : (await getJson(`${API}/project/${id}/version`))[0];
  if (!v) throw new Error('Keine Pack-Version gefunden');
  const file = v.files.find(f => f.primary) || v.files[0];
  send('status', 'Lade Modpack');
  return importMrpack(await getBuffer(file.url), icon);
});

ipcMain.handle('exportPack', async (_, id) => {
  const inst = getInst(id);
  const base = idir(id);
  const r = await saveDialog({ defaultPath: `${inst.name}.mrpack`, filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack'] }] });
  if (r.canceled) return null;
  const zip = new AdmZip();
  const modsDir = path.join(base, 'mods');
  const jars = fs.existsSync(modsDir) ? fs.readdirSync(modsDir).filter(f => f.endsWith('.jar')) : [];
  const byHash = {};
  for (const f of jars) byHash[hashFile(path.join(modsDir, f), 'sha1')] = f;
  const known = jars.length ? await postJson(`${API}/version_files`, { hashes: Object.keys(byHash), algorithm: 'sha1' }) : {};
  const files = [];
  for (const [h, f] of Object.entries(byHash)) {
    const full = path.join(modsDir, f);
    const v = known[h];
    const vf = v && v.files.find(x => x.hashes.sha1 === h);
    if (vf) {
      files.push({
        path: 'mods/' + f,
        hashes: { sha1: h, sha512: vf.hashes.sha512 || hashFile(full, 'sha512') },
        env: { client: 'required', server: 'required' },
        downloads: [vf.url],
        fileSize: vf.size
      });
    } else zip.addLocalFile(full, 'overrides/mods');
  }
  for (const dname of ['config', 'resourcepacks', 'shaderpacks']) {
    const p = path.join(base, dname);
    if (fs.existsSync(p)) zip.addLocalFolder(p, 'overrides/' + dname);
  }
  for (const fname of ['options.txt', 'servers.dat']) {
    const p = path.join(base, fname);
    if (fs.existsSync(p)) zip.addLocalFile(p, 'overrides');
  }
  const deps = { minecraft: inst.mc };
  if (inst.loader !== 'vanilla') {
    const key = { fabric: 'fabric-loader', quilt: 'quilt-loader', forge: 'forge', neoforge: 'neoforge' }[inst.loader];
    deps[key] = await loaderVersion(inst);
  }
  zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', versionId: '1.0.0', name: inst.name, files, dependencies: deps })));
  zip.writeZip(r.filePath);
  return r.filePath;
});

ipcMain.handle('worlds', (_, id) => worldsOf(id));

let cats = null;
ipcMain.handle('categories', async (_, type) => {
  if (!cats) cats = await getJson(`${API}/tag/category`);
  return [...new Set(cats.filter(c => c.project_type === type).map(c => c.name))];
});

let gvers = null;
ipcMain.handle('gameVersions', async () => {
  if (!gvers) gvers = await getJson(`${API}/tag/game_version`);
  return gvers.filter(v => v.version_type === 'release').map(v => v.version);
});

const SEARCH_LOADERS = ['fabric', 'forge', 'neoforge', 'quilt'];
ipcMain.handle('search', async (_, { query, type, instId, sort, category, categories, loaders, env, versions, offset }) => {
  const facets = [[`project_type:${type}`]];
  const ld = (loaders || []).filter(Boolean);
  const vs = (versions || []).filter(Boolean);
  const cs = [...(categories || []), ...(category ? [category] : [])].filter(Boolean);
  const inst = type !== 'modpack' ? getInst(instId) : null;
  if (type !== 'modpack') {
    if (!inst) return { items: [], total: 0 };
    facets.push((vs.length ? vs : [inst.mc]).map(v => `versions:${v}`));
    if (type === 'mod' && !ld.length) {
      if (inst.loader === 'quilt') facets.push(['categories:quilt', 'categories:fabric']);
      else if (inst.loader !== 'vanilla') facets.push([`categories:${inst.loader}`]);
    }
  } else if (vs.length) facets.push(vs.map(v => `versions:${v}`));
  if (ld.length) facets.push(ld.map(l => `categories:${l}`));
  cs.forEach(c => facets.push([`categories:${c}`]));
  const ev = env || [];
  if (ev.includes('client')) facets.push(['client_side:required', 'client_side:optional']);
  if (ev.includes('server')) facets.push(['server_side:required', 'server_side:optional']);
  const url = `${API}/search?limit=30&offset=${+offset || 0}&index=${sort || 'downloads'}&query=${encodeURIComponent(query || '')}&facets=${encodeURIComponent(JSON.stringify(facets))}`;
  const r = await getJson(url);
  return {
    total: r.total_hits,
    items: r.hits.map(h => ({
      id: h.project_id,
      title: h.title,
      description: h.description,
      icon: h.icon_url,
      author: h.author,
      downloads: h.downloads,
      updated: h.date_modified,
      loaders: (h.categories || []).filter(c => SEARCH_LOADERS.includes(c)),
      cats: (h.display_categories || h.categories || []).filter(c => !SEARCH_LOADERS.includes(c)).slice(0, 2)
    }))
  };
});

/* Projekt-Details für die Entdecken-Detailseite: Beschreibung, Team, Galerie, alle Versionen (mit Kompatibilitäts-Flag) */
const projCache = new Map();
ipcMain.handle('project', async (_, { id, type, instId }) => {
  const key = id;
  let base = projCache.get(key);
  if (!base || Date.now() - base.t > 5 * 60e3) {
    const [p, vs, team] = await Promise.all([
      getJson(`${API}/project/${id}`),
      getJson(`${API}/project/${id}/version`),
      getJson(`${API}/project/${id}/members`).catch(() => [])
    ]);
    base = { t: Date.now(), p, vs, team };
    projCache.set(key, base);
    if (projCache.size > 40) projCache.delete(projCache.keys().next().value);
  }
  const { p, vs, team } = base;
  const inst = instId && type !== 'modpack' ? getInst(instId) : null;
  const lds = inst && type === 'mod' && inst.loader !== 'vanilla' ? loadersFor(inst) : null;
  const fits = v => !inst || (v.game_versions.includes(inst.mc) && (!lds || v.loaders.some(l => lds.includes(l))));
  const links = { Quellcode: p.source_url, Issues: p.issues_url, Wiki: p.wiki_url, Discord: p.discord_url };
  for (const d of p.donation_urls || []) if (d.url) links[d.platform || 'Spenden'] = d.url;
  return {
    id: p.id,
    slug: p.slug,
    type: p.project_type,
    title: p.title,
    description: p.description,
    body: p.body || '',
    icon: p.icon_url,
    color: p.color,
    categories: p.categories || [],
    extraCats: p.additional_categories || [],
    loaders: p.loaders || [],
    gameVersions: p.game_versions || [],
    client: p.client_side,
    server: p.server_side,
    downloads: p.downloads,
    followers: p.followers,
    published: p.published,
    updated: p.updated,
    license: p.license ? { id: p.license.id, name: p.license.name, url: p.license.url } : null,
    links,
    gallery: (p.gallery || []).slice().sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || (a.ordering || 0) - (b.ordering || 0)).slice(0, 24)
      .map(g => ({ url: g.url, raw: g.raw_url || g.url, title: g.title || '', desc: g.description || '', featured: !!g.featured })),
    team: team.map(m => ({ name: (m.user && m.user.username) || '', avatar: m.user && m.user.avatar_url, role: m.role || '', owner: !!m.is_owner || /owner/i.test(m.role || '') }))
      .sort((a, b) => (b.owner ? 1 : 0) - (a.owner ? 1 : 0)),
    target: inst ? { mc: inst.mc, loader: inst.loader, name: inst.name } : null,
    /* Neueste 200 Versionen + alle, die zum gewählten Modpack passen (auch ältere) */
    versions: vs.filter((v, i) => i < 200 || fits(v)).map(v => {
      const f = v.files.find(x => x.primary) || v.files[0] || {};
      return { id: v.id, name: v.name, number: v.version_number, type: v.version_type, date: v.date_published, mc: v.game_versions, loaders: v.loaders, downloads: v.downloads, changelog: (v.changelog || '').slice(0, 20000), size: f.size || 0, file: f.filename || '', fits: fits(v) };
    }),
    totalVersions: vs.length
  };
});

ipcMain.handle('installed', async (_, { instId, kind, world }) => {
  const meta = Object.values(readMeta(instId));
  const dirs = kind === 'datapack'
    ? (world ? [relDir(kind, world)] : worldsOf(instId).map(w => relDir(kind, w)))
    : [relDir(kind)];
  const items = [];
  const byFile = new Map(meta.map(x => [(x.dir || 'mods') + '|' + x.file, x]));
  for (const rel of dirs) {
    const abs = path.join(idir(instId), rel);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs)) {
      if (f.startsWith('.') || (kind === 'mod' && !/\.jar(\.disabled)?$/.test(f))) continue;
      const m = byFile.get(rel + '|' + f);
      let st = { mtimeMs: 0, size: 0 };
      try { st = fs.statSync(path.join(abs, f)); } catch {}
      items.push({
        id: f,
        file: f,
        dir: rel,
        disabled: f.endsWith('.disabled'),
        title: m ? m.title : f.replace(/\.disabled$/, ''),
        description: kind === 'datapack' ? 'Welt: ' + rel.split(path.sep)[1] : m ? m.description : 'Manuell oder aus Modpack hinzugefügt',
        icon: m && m.icon,
        author: m ? m.author : '',
        projectId: m && m.id,
        mtime: st.mtimeMs,
        size: st.size
      });
    }
  }
  /* Mods ohne Icon/Metadaten (z. B. aus Prism importiert): per Datei-Hash bei Modrinth nachschlagen,
     Icon/Titel/Beschreibung holen und in saphirmod-mods.json speichern */
  if (kind === 'mod') {
    const missing = items.filter(i => !i.icon && !i.projectId && !(byFile.get(i.dir + '|' + i.file) || {}).nomatch);
    if (missing.length) {
      try {
        const hashes = {};
        for (const it of missing) {
          try { hashes[hashFile(path.join(idir(instId), it.dir, it.file), 'sha1')] = it; } catch {}
        }
        const list = Object.keys(hashes);
        if (list.length) {
          const vers = await postJson(`${API}/version_files`, { hashes: list, algorithm: 'sha1' });
          const projIds = [...new Set(Object.values(vers || {}).map(v => v.project_id).filter(Boolean))];
          const projects = {};
          for (let n = 0; n < projIds.length; n += 50) {
            const ps = await getJson(`${API}/projects?ids=${enc(projIds.slice(n, n + 50))}`).catch(() => []);
            for (const p of ps || []) projects[p.id] = p;
          }
          const all = readMeta(instId);
          let changed = false;
          for (const [h, v] of Object.entries(vers || {})) {
            const it = hashes[h];
            if (!it || !v.project_id) continue;
            const p = projects[v.project_id];
            if (!p) continue;
            all[`${p.id}|${it.dir}`] = { title: p.title, description: p.description || '', icon: p.icon_url || null, author: '', id: p.id, file: it.file, dir: it.dir, versionId: v.id };
            it.title = p.title;
            if (p.description) it.description = p.description;
            it.icon = p.icon_url || it.icon;
            it.projectId = p.id;
            changed = true;
          }
          /* Nicht bei Modrinth gefunden: merken, damit nicht bei jedem Öffnen erneut gesucht wird */
          for (const it of missing) {
            if (it.icon || it.projectId) continue;
            if (!Object.values(all).some(x => x.file === it.file && (x.dir || 'mods') === it.dir)) {
              all[`${it.file}|${it.dir}`] = { title: it.title, description: it.description, icon: null, author: '', id: '', file: it.file, dir: it.dir, nomatch: true };
              changed = true;
            }
          }
          if (changed) writeMeta(instId, all);
        }
      } catch {}
    }
  }
  return { ids: items.filter(i => i.projectId).map(i => i.projectId), items };
});

ipcMain.handle('install', async (_, { mod, instId, kind, world, versionId }) => {
  const inst = getInst(instId);
  if (!inst) throw new Error('Modpack nicht gefunden');
  const rel = relDir(kind, world);
  const v = await pickVersion(inst, mod.id, kind, versionId);
  const seen = new Set();
  await installVersion(instId, v, { title: mod.title, description: mod.description, icon: mod.icon, author: mod.author }, kind, rel, inst, seen);
  return seen.size - 1;
});

ipcMain.handle('remove', (_, { instId, file, dir, projectId, kind, world }) => {
  const meta = readMeta(instId);
  let f = file;
  let rel = dir;
  if (projectId) {
    rel = relDir(kind, world);
    const e = meta[`${projectId}|${rel}`] || meta[projectId];
    if (!e) return true;
    f = e.file;
  }
  fs.rmSync(safe(instId, rel, f), { recursive: true, force: true });
  for (const k of Object.keys(meta)) if (meta[k].file === f && (meta[k].dir || 'mods') === rel) delete meta[k];
  writeMeta(instId, meta);
  return true;
});

ipcMain.handle('toggle', (_, { instId, dir, file }) => {
  const from = safe(instId, dir, file);
  const nf = file.endsWith('.disabled') ? file.slice(0, -9) : file + '.disabled';
  fs.renameSync(from, safe(instId, dir, nf));
  const meta = readMeta(instId);
  for (const k of Object.keys(meta)) if (meta[k].file === file && (meta[k].dir || 'mods') === dir) meta[k].file = nf;
  writeMeta(instId, meta);
  return true;
});

ipcMain.handle('checkUpdates', async (_, instId) => {
  const inst = getInst(instId);
  const dir = path.join(idir(instId), 'mods');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.jar')) : [];
  if (!files.length) return [];
  const hashes = {};
  for (const f of files) hashes[hashFile(path.join(dir, f), 'sha1')] = f;
  const res = await postJson(`${API}/version_files/update`, {
    hashes: Object.keys(hashes),
    algorithm: 'sha1',
    loaders: inst.loader === 'vanilla' ? ['fabric', 'forge', 'neoforge', 'quilt'] : loadersFor(inst),
    game_versions: [inst.mc]
  });
  const out = [];
  const pins = new Set(inst.pins || []);
  for (const [h, v] of Object.entries(res)) {
    if (v.files.some(f => f.hashes.sha1 === h)) continue;
    if (pins.has(v.project_id) || pins.has(hashes[h])) continue;
    out.push({ file: hashes[h], projectId: v.project_id, versionId: v.id });
  }
  if (!out.length) return [];
  const ps = await getJson(`${API}/projects?ids=${enc(out.map(o => o.projectId))}`);
  return out.map(o => ({ ...o, title: (ps.find(p => p.id === o.projectId) || {}).title || o.file }));
});

ipcMain.handle('applyUpdates', async (_, { instId, updates }) => {
  const dir = path.join(idir(instId), 'mods');
  if (updates.length && getSettings().snapAuto !== false) {
    send('status', 'Erstelle Sicherungspunkt…');
    try { await createSnap(instId, `Vor ${updates.length} Mod-Update${updates.length > 1 ? 's' : ''}`, true); } catch {}
  }
  let n = 0;
  /* 4 Downloads parallel statt nacheinander; Meta-Schreiben bleibt synchron und damit konfliktfrei */
  const queue = [...updates];
  const one = async u => {
    const [v, p] = await Promise.all([getJson(`${API}/version/${u.versionId}`), getJson(`${API}/project/${u.projectId}`)]);
    const file = v.files.find(f => f.primary) || v.files[0];
    await download(file.url, path.join(dir, file.filename));
    if (file.filename !== u.file) fs.rmSync(safe(instId, 'mods', u.file), { force: true });
    const meta = readMeta(instId);
    for (const k of Object.keys(meta)) if (meta[k].file === u.file && (meta[k].dir || 'mods') === 'mods') delete meta[k];
    meta[`${u.projectId}|mods`] = { title: p.title, description: p.description, icon: p.icon_url, author: '', id: u.projectId, file: file.filename, dir: 'mods', versionId: v.id };
    writeMeta(instId, meta);
    send('status', `Aktualisiert ${++n}/${updates.length}`);
  };
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) await one(queue.shift());
  }));
  return n;
});

ipcMain.handle('updateInstance', (_, { id, patch }) => {
  idir(id);
  const clean = {};
  if (typeof patch.name === 'string' && patch.name.trim()) clean.name = patch.name.trim();
  if ('ram' in patch) clean.ram = patch.ram ? Math.min(64, Math.max(1, +patch.ram)) : undefined;
  if (typeof patch.jvmArgs === 'string') clean.jvmArgs = patch.jvmArgs.trim();
  if (typeof patch.javaPath === 'string') clean.javaPath = patch.javaPath.trim().replace(/^"|"$/g, '');
  if ('fav' in patch) clean.fav = !!patch.fav;
  if (typeof patch.server === 'string') {
    const v = patch.server.trim().replace(/\s+/g, '');
    if (v && !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(v)) throw new Error('Ungültige Serveradresse (z. B. play.example.net:25565)');
    clean.server = v;
  }
  if (typeof patch.notes === 'string') clean.notes = patch.notes.slice(0, 4000);
  if ('win' in patch) clean.win = patch.win ? { w: Math.min(7680, Math.max(320, Math.round(+patch.win.w) || 854)), h: Math.min(4320, Math.max(240, Math.round(+patch.win.h) || 480)), fs: !!patch.win.fs } : undefined;
  if (patch.resetPlaytime) clean.playtime = 0;
  if (Array.isArray(patch.pins)) clean.pins = [...new Set(patch.pins.filter(x => typeof x === 'string' && x.length < 300))].slice(0, 500);
  saveInst(loadInst().map(i => (i.id === id ? { ...i, ...clean } : i)));
  return true;
});
ipcMain.handle('openInstFolder', (_, id) => shell.openPath(idir(id)));

// MH3-Update: Mods direkt von mods.lachscloud.de synchronisieren (wie MH3-Installer)
ipcMain.handle('mh3:update:start', async (_e, { instId, variant }) => {
  const v = (variant === 'lowend' || variant === 'highend') ? variant : 'highend';
  const modsDir = path.join(idir(instId), 'mods');
  mh3Ctx = new Mh3Context();
  const emit = (ev) => { if (win && !win.isDestroyed()) win.webContents.send('mh3:update:event', ev); };
  try {
    await mh3Install({ modsDir, variant: v }, mh3Ctx, emit);
    return { ok: true };
  } catch (e) {
    if (e instanceof Mh3Cancelled || (mh3Ctx && mh3Ctx.cancelled)) return { ok: false, cancelled: true, error: 'Abgebrochen.' };
    return { ok: false, error: e && e.message ? e.message : String(e) };
  } finally {
    mh3Ctx = null;
  }
});
ipcMain.on('mh3:update:cancel', () => { if (mh3Ctx) mh3Ctx.cancel(); });
ipcMain.handle('getSettings', () => getSettings());
ipcMain.handle('setSettings', (_, s) => {
  const n = { ...getSettings(), ...s };
  if (!['v1', 'v2', 'v3', 'v4', 'v5'].includes(n.ui)) n.ui = 'v1';
  if (!['auto', 'v1', 'v2', 'v3', 'v4'].includes(n.soundPack)) n.soundPack = 'auto';
  n.logFont = Math.min(18, Math.max(10, +n.logFont || 12));
  n.backupKeep = Math.min(30, Math.max(1, Math.round(+n.backupKeep) || 5));
  n.breakMin = [0, 30, 45, 60, 90, 120].includes(+n.breakMin) ? +n.breakMin : 0;
  n.snapKeep = Math.min(20, Math.max(1, Math.round(+n.snapKeep) || 5));
  if ('logTop' in s) for (const w of logWins.values()) if (!w.isDestroyed()) w.setAlwaysOnTop(!!n.logTop);
  if (typeof n.cfKey === 'string') n.cfKey = cf.cleanKey(n.cfKey);
  fs.writeFileSync(settingsFile(), JSON.stringify(n));
  settingsCache = n;
  presence();
  return { ...n };
});
ipcMain.handle('mcpStatus', () => mcp.status());
ipcMain.handle('mcpConnect', (_, id) => mcp.connect(id));
ipcMain.handle('mcpDisconnect', (_, id) => mcp.disconnect(id));
ipcMain.handle('mcpCopy', () => require('electron').clipboard.writeText(mcp.snippet()));
ipcMain.handle('openFolder', () => shell.openPath(instRoot));
ipcMain.handle('getFolder', () => path.dirname(root));
ipcMain.handle('moveFolder', async () => {
  if (running.size) throw new Error('Bitte zuerst Minecraft beenden');
  const r = await openDialog({ properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled) return null;
  const oldBase = path.resolve(path.dirname(root));
  const target = path.resolve(r.filePaths[0], 'SaphirMod');
  if (target === oldBase) return null;
  if (target.startsWith(oldBase + path.sep) || oldBase.startsWith(target + path.sep)) throw new Error('Zielordner darf nicht im alten Ordner liegen');
  const names = ['minecraft', 'instances', 'backups', 'snapshots'];
  for (const n of names) {
    const dst = path.join(target, n);
    if (fs.existsSync(dst) && fs.readdirSync(dst).length) throw new Error('Zielordner enthält bereits Daten');
  }
  fs.mkdirSync(target, { recursive: true });
  send('status', 'Verschiebe Dateien…');
  for (const n of names) {
    const src = path.join(oldBase, n);
    const dst = path.join(target, n);
    if (!fs.existsSync(src)) continue;
    try {
      await fs.promises.rename(src, dst);
    } catch {
      await fs.promises.cp(src, dst, { recursive: true });
      await fs.promises.rm(src, { recursive: true, force: true });
    }
  }
  fs.writeFileSync(locFile(), JSON.stringify({ dir: target }));
  applyBase(target);
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(instRoot, { recursive: true });
  relinkAll();
  return target;
});
ipcMain.handle('running', () => [...running]);
ipcMain.handle('kill', (_, instId) => {
  if (!running.has(instId)) return false;
  const c = procs.get(instId);
  if (!c) {
    killReq.add(instId); // Start läuft noch (Download/Java) – wird beendet, sobald der Prozess existiert
    send('status', 'Start wird abgebrochen…');
    return 'pending';
  }
  killed.add(instId);
  killProc(c);
  return true;
});
ipcMain.handle('killAll', () => {
  let n = 0;
  for (const id of running) {
    const c = procs.get(id);
    if (c) {
      killed.add(id);
      killProc(c);
    } else killReq.add(id);
    n++;
  }
  return n;
});

ipcMain.handle('login', async () => {
  try {
    const a = new Auth('select_account');
    return await new Promise((resolve, reject) => {
      a.setServer(async xbox => {
        try {
          const name = await finishAuth(xbox);
          resolve(name);
        } catch (e) { reject(e); }
        finally { try { a.app.close(); } catch {} }
      }).then(info => {
        shell.openExternal(info.link);
      }).catch(reject);
    });
  } finally {
    refocus();
  }
});
ipcMain.handle('session', async () => {
  try { return await refreshAuth(); } catch { return null; }
});
const removeAccount = async id => {
  const s = loadAccounts();
  s.list = s.list.filter(a => a.id !== id);
  const wasActive = s.active === id;
  if (wasActive) {
    s.active = s.list.length ? s.list[0].id : null;
    auth = null;
  }
  saveAccounts(s);
  try { fs.unlinkSync(authFile()); } catch {}
  if (wasActive && s.active) {
    try { await refreshAuth(); } catch {}
  }
  const cur = loadAccounts();
  const a = auth && cur.list.find(x => x.id === cur.active);
  return a ? a.name : null;
};
ipcMain.handle('logout', () => removeAccount(loadAccounts().active));
ipcMain.handle('accountRemove', (_, id) => removeAccount(id));
ipcMain.handle('accounts', () => {
  const s = loadAccounts();
  return s.list.map(a => ({ id: a.id, name: a.name, skin: a.skin, active: a.id === s.active }));
});
ipcMain.handle('accountSwitch', async (_, id) => {
  const acc = loadAccounts().list.find(a => a.id === id);
  if (!acc) throw new Error('Konto nicht gefunden');
  return finishAuth(await new Auth('select_account').refresh(acc.token));
});

ipcMain.handle('launch', async (_, { instId, world, server }) => {
  if (running.has(instId)) throw new Error('Modpack läuft bereits');
  if (!auth || Date.now() - authAt > 36e5) {
    try { await refreshAuth(); } catch {}
  }
  if (!auth) throw new Error('Bitte zuerst anmelden');
  const inst = getInst(instId);
  if (!inst) throw new Error('Modpack nicht gefunden');
  running.add(instId);
  send('running', [...running]);
  playing.set(instId, { name: inst.name, mc: inst.mc, loader: inst.loader, since: Date.now() });
  presence();
  const stop = msg => {
    running.delete(instId);
    procs.delete(instId);
    killReq.delete(instId);
    killed.delete(instId);
    playing.delete(instId);
    clearInterval(breakTimers.get(instId));
    breakTimers.delete(instId);
    presence();
    send('running', [...running]);
    if (msg) send('status', msg);
  };
  try {
    saveInst(loadInst().map(i => (i.id === instId ? { ...i, lastPlayed: Date.now() } : i)));
    send('status', 'Bereite Loader vor');
    send('status', 'Prüfe Java…');
    const custom = await ensureLoader(inst);
    liveLogs[instId] = [];
    const javaBin = await resolveJava(inst);
    const javaVer = await javaMajor(javaBin);
    const need = await requiredJava(inst.mc);
    pushLog(instId, `[Launcher] Java: ${javaBin} (Java ${javaVer || '?'}, benötigt: Java ${need} für Minecraft ${inst.mc})`);
    const version = { number: inst.mc, type: 'release' };
    if (custom) version.custom = custom;
    const s = getSettings();
    const ram = +inst.ram || +s.ram;
    const mb = Math.round(ram * 1024);
    const opts = {
      authorization: auth,
      root,
      version,
      memory: { max: mb + 'M', min: Math.min(2048, mb) + 'M' },
      overrides: { gameDirectory: instDir(instId) },
      window: inst.win ? { width: +inst.win.w || 854, height: +inst.win.h || 480, fullscreen: !!inst.win.fs } : { width: +s.width || 854, height: +s.height || 480, fullscreen: !!s.fullscreen }
    };
    opts.javaPath = javaBin;
    const jvmArgs = (inst.jvmArgs || s.jvmArgs || '').trim().split(/\s+/).filter(Boolean);
    if (custom && (inst.loader === 'forge' || inst.loader === 'neoforge')) {
      const la = loaderJvmArgs(custom);
      jvmArgs.unshift(...la);
      pushLog(instId, `[Launcher] Loader-JVM-Argumente: ${la.length}`);
    }
    const jm = javaVer;
    if (jm && jm !== need) {
      pushLog(instId, `[Launcher] Warnung: Java ${jm} statt Java ${need}`);
      send('status', `Warnung: Java ${jm} statt Java ${need}`);
      if (need >= 17 && jm > need) for (const p of OPENS) jvmArgs.unshift(`--add-opens=java.base/${p}=ALL-UNNAMED`);
    }
    if (jvmArgs.length) opts.customArgs = jvmArgs;
    const ov = String(server || '').trim();
    const srv = /^[a-z0-9.-]+(:\d{1,5})?$/i.test(ov) ? ov : String(inst.server || '').trim();
    const mcParts = String(inst.mc).split('.').map(n => +n || 0);
    const modernMc = mcParts[0] > 1 || mcParts[1] >= 20;
    if (srv) {
      const [host, port] = srv.split(':');
      const modern = modernMc;
      opts.customLaunchArgs = modern ? ['--quickPlayMultiplayer', host + ':' + (port || 25565)] : ['--server', host, '--port', String(port || 25565)];
      pushLog(instId, `[Launcher] Direkt verbinden mit ${host}:${port || 25565}`);
    }
    if (world && okName(world) && fs.existsSync(path.join(instDir(instId), 'saves', world))) {
      if (modernMc) {
        opts.customLaunchArgs = ['--quickPlaySingleplayer', world];
        pushLog(instId, `[Launcher] Starte direkt in Welt „${world}“`);
      }
    }
    if (s.logAuto) openLogWindow(instId);
    const launcher = new Client();
    const hookEnv = { INST_NAME: inst.name, INST_ID: instId, INST_DIR: instDir(instId), INST_MC_DIR: instDir(instId), INST_JAVA: javaBin, INST_JAVA_ARGS: jvmArgs.join(' ') };
    opts.overrides.maxSockets = Math.min(10, Math.max(1, +s.maxDownloads || 2));
    if (s.preHook.trim()) {
      send('status', 'Führe Start-Hook aus…');
      await runHook(s.preHook, hookEnv, instId, c => procs.set(instId, c));
      procs.delete(instId);
    }
    if (killed.has(instId) || killReq.has(instId)) {
      stop('Start abgebrochen');
      return true;
    }
    const wrap = splitCmd(s.wrapperHook, hookEnv);
    if (wrap.length) {
      launcher.startMinecraft = function (args) {
        const c = spawn(wrap[0], [...wrap.slice(1), javaBin, ...args], { cwd: this.options.overrides.cwd || this.options.root });
        c.stdout.on('data', d => this.emit('data', d.toString('utf-8')));
        c.stderr.on('data', d => this.emit('data', d.toString('utf-8')));
        c.on('error', e => pushLog(instId, '[Hook] Wrapper: ' + e.message));
        c.on('close', code => this.emit('close', code));
        return c;
      };
    }
    let started = false;
    const t0 = Date.now();
    launcher.on('debug', d => pushLog(instId, '[Launcher] ' + d));
    launcher.on('progress', p => send('status', `Lade ${p.type} ${p.task}/${p.total}`));
    launcher.on('package-extract', () => send('status', 'Entpacke Dateien'));
    launcher.on('data', d => {
      pushLog(instId, d);
      if (!started) {
        started = true;
        send('status', 'Minecraft läuft');
        if (s.minimize && win && !win.isDestroyed()) win.minimize();
        startBreakTimer(instId, inst.name, s.breakMin);
      }
    });
    launcher.on('close', code => {
      if (started) addPlaytime(instId, Date.now() - t0);
      if (started && s.postHook.trim()) runHook(s.postHook, hookEnv, instId).catch(e => pushLog(instId, '[Hook] ' + e.message));
      if (started && s.autoBackup) autoBackupAfter(instId, t0);
      if (s.minimize && win && !win.isDestroyed()) {
        win.restore();
        win.show();
        refocus();
      }
      const wasKilled = killed.has(instId);
      if (code && started && !wasKilled) {
        send('crashed', { id: instId, code });
        notify(`${inst.name} ist abgestürzt`, `Exit-Code ${code}. Klicke, um die Logs zu öffnen.`, () => openLogWindow(instId));
      } else if (started && (!win || !win.isFocused())) {
        notify('Minecraft beendet', `${inst.name} · ${Math.max(1, Math.round((Date.now() - t0) / 6e4))} Min gespielt`, showMain);
      }
      stop(wasKilled ? 'Minecraft beendet' : code ? `Minecraft beendet (Code ${code})` : 'Minecraft beendet');
    });
    send('status', 'Starte…');
    launcher.launch(opts).then(c => {
      if (!c) return stop('Start fehlgeschlagen, bitte Java prüfen');
      procs.set(instId, c);
      if (killReq.delete(instId)) {
        killed.add(instId);
        killProc(c);
      }
    }).catch(e => stop('Fehler: ' + e.message));
  } catch (e) {
    pushLog(instId, '[Launcher] Fehler: ' + e.message);
    stop();
    throw e;
  }
  return true;
});

/* Start-Hooks: laufen im Ordner der Instanz mit den $INST_*-Variablen */
const HOOK_VAR = /\$\{?(INST_(?:NAME|ID|DIR|MC_DIR|JAVA_ARGS|JAVA))\b\}?/g;
function runHook(cmd, env, instId, onChild) {
  return new Promise((res, rej) => {
    const win32 = process.platform === 'win32';
    // Windows: !VAR! wird erst nach dem Parsen ersetzt, ein Instanzname kann so keine Befehle einschleusen
    const c = win32
      ? spawn('cmd.exe', ['/v:on', '/d', '/s', '/c', `"${cmd.replace(HOOK_VAR, '!$1!')}"`], { cwd: env.INST_DIR, env: { ...process.env, ...env }, windowsVerbatimArguments: true, windowsHide: true })
      : spawn('sh', ['-c', cmd], { cwd: env.INST_DIR, env: { ...process.env, ...env } });
    if (onChild) onChild(c);
    c.stdout.on('data', d => pushLog(instId, '[Hook] ' + d));
    c.stderr.on('data', d => pushLog(instId, '[Hook] ' + d));
    c.on('error', rej);
    c.on('close', code => (code ? rej(new Error('Hook beendet mit Code ' + code)) : res()));
  });
}
/* Wrapper: "programm --arg" wird vor die Java-Zeile gesetzt, ohne Shell */
const splitCmd = (cmd, env) => (cmd.match(/(?:[^\s"]+|"[^"]*")+/g) || []).map(t => t.replace(/"/g, '').replace(HOOK_VAR, (_, k) => env[k]));

const skinsDir = () => path.join(app.getPath('userData'), 'skins');
const skinsFile = () => path.join(skinsDir(), 'skins.json');
const loadSkins = () => {
  try { return JSON.parse(fs.readFileSync(skinsFile(), 'utf8')); } catch { return []; }
};
const saveSkins = l => {
  fs.mkdirSync(skinsDir(), { recursive: true });
  fs.writeFileSync(skinsFile(), JSON.stringify(l));
};
const toDataUrl = buf => 'data:image/png;base64,' + buf.toString('base64');
const pngOk = b => b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(16) === 64 && [32, 64].includes(b.readUInt32BE(20));
const withSkinData = s => ({ ...s, dataUrl: toDataUrl(fs.readFileSync(path.join(skinsDir(), s.file))) });
const needAuth = async () => {
  if (!auth || Date.now() - authAt > 36e5) {
    try { await refreshAuth(); } catch {}
  }
  if (!auth) throw new Error('Bitte zuerst anmelden');
  return { Authorization: 'Bearer ' + auth.access_token };
};
const mcProfile = async () => {
  const h = await needAuth();
  const r = await fetch('https://api.minecraftservices.com/minecraft/profile', { headers: { ...UA, ...h } });
  if (!r.ok) throw new Error('Profil konnte nicht geladen werden (HTTP ' + r.status + ')');
  return r.json();
};
const activeSkin = async p => {
  const s = (p.skins || []).find(x => x.state === 'ACTIVE') || (p.skins || [])[0];
  if (!s) return null;
  return { variant: String(s.variant || '').toUpperCase() === 'SLIM' ? 'slim' : 'classic', buf: await getBuffer(s.url) };
};
const addSkin = (name, variant, buf) => {
  if (!pngOk(buf)) throw new Error('Ungültige Skin-Datei (PNG mit 64x64 oder 64x32)');
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  fs.mkdirSync(skinsDir(), { recursive: true });
  fs.writeFileSync(path.join(skinsDir(), id + '.png'), buf);
  const e = { id, name: String(name).slice(0, 32), variant, file: id + '.png' };
  saveSkins([...loadSkins(), e]);
  return withSkinData(e);
};

ipcMain.handle('skinProfile', async () => {
  const p = await mcProfile();
  const sk = await activeSkin(p);
  return {
    name: p.name,
    id: p.id,
    skin: sk ? { dataUrl: toDataUrl(sk.buf), variant: sk.variant } : null,
    capes: (p.capes || []).map(c => ({ id: c.id, alias: c.alias, active: c.state === 'ACTIVE' }))
  };
});
ipcMain.handle('skinLibrary', () => loadSkins().filter(s => fs.existsSync(path.join(skinsDir(), s.file))).map(withSkinData));
ipcMain.handle('skinAdd', async () => {
  const r = await openDialog({ filters: [{ name: 'Skin (PNG)', extensions: ['png'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  const f = r.filePaths[0];
  return addSkin(path.basename(f, path.extname(f)), 'classic', fs.readFileSync(f));
});
/* Mojang-Abfrage: null = nicht gefunden, Fehler mit klarer Meldung sonst */
const mcGet = async url => {
  let r;
  try { r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) }); } catch { throw new Error('Mojang nicht erreichbar'); }
  if (r.status === 404 || r.status === 204) return null;
  if (r.status === 429) throw new Error('Mojang Rate-Limit – bitte in einer Minute erneut versuchen');
  if (!r.ok) throw new Error('Mojang nicht erreichbar (HTTP ' + r.status + ')');
  const t = await r.text();
  return t ? JSON.parse(t) : null;
};
async function fetchPlayerSkin(name) {
  const n = String(name || '').trim();
  let id;
  if (/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(n)) {
    id = n.replace(/-/g, '').toLowerCase();
  } else if (/^\w{1,16}$/.test(n)) {
    const u = await mcGet('https://api.mojang.com/users/profiles/minecraft/' + encodeURIComponent(n));
    if (!u || !u.id) throw new Error('Spieler "' + n + '" existiert nicht');
    id = u.id;
  } else {
    throw new Error('Ungültiger Spielername');
  }
  let prof = null;
  let lastErr = null;
  for (const url of [`https://sessionserver.mojang.com/session/minecraft/profile/${id}`, `https://api.minecraftservices.com/minecraft/profile/lookup/${id}`]) {
    try {
      prof = await mcGet(url);
      if (prof) break;
    } catch (e) { lastErr = e; }
  }
  if (!prof) throw lastErr || new Error('Spieler nicht gefunden');
  let skinUrl = null;
  let slim = false;
  const prop = (prof.properties || []).find(x => x.name === 'textures');
  if (prop) {
    const t = (JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8')).textures || {}).SKIN;
    if (t) {
      skinUrl = t.url;
      slim = !!(t.metadata && t.metadata.model === 'slim');
    }
  } else if (Array.isArray(prof.skins)) {
    const s = prof.skins.find(x => x.state === 'ACTIVE') || prof.skins[0];
    if (s) {
      skinUrl = s.url;
      slim = String(s.variant || '').toUpperCase() === 'SLIM';
    }
  }
  if (!skinUrl) throw new Error('Spieler hat keinen eigenen Skin');
  return { name: prof.name || n, variant: slim ? 'slim' : 'classic', buf: await getBuffer(String(skinUrl).replace(/^http:/, 'https:')) };
}
ipcMain.handle('skinImport', async (_, name) => {
  const p = await fetchPlayerSkin(name);
  return addSkin(p.name, p.variant, p.buf);
});
/* Skin eines Spielers nur laden (für Pixler / Freunde), ohne ihn zu speichern */
ipcMain.handle('skinFetch', async (_, name) => {
  const p = await fetchPlayerSkin(name);
  return { name: p.name, variant: p.variant, dataUrl: toDataUrl(p.buf) };
});
const pngFromDataUrl = d => {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(d || ''));
  if (!m) throw new Error('Ungültige Bilddaten');
  const b = Buffer.from(m[1], 'base64');
  if (!pngOk(b)) throw new Error('Skin muss 64x64 Pixel groß sein');
  return b;
};
/* Pixler: Skin speichern (überschreiben, wenn id existiert, sonst neu anlegen) */
ipcMain.handle('skinSaveData', (_, { id, name, variant, dataUrl }) => {
  const buf = pngFromDataUrl(dataUrl);
  const v = variant === 'slim' ? 'slim' : 'classic';
  const nm = String(name || 'Mein Skin').trim().slice(0, 32) || 'Mein Skin';
  const l = loadSkins();
  const e = id && l.find(s => s.id === id);
  if (!e) return addSkin(nm, v, buf);
  fs.writeFileSync(path.join(skinsDir(), e.file), buf);
  const ne = { ...e, name: nm, variant: v };
  saveSkins(l.map(s => (s.id === id ? ne : s)));
  return withSkinData(ne);
});
ipcMain.handle('skinExport', async (_, { name, dataUrl }) => {
  const buf = pngFromDataUrl(dataUrl);
  const safe = String(name || 'skin').replace(/[^\w\- ]+/g, '').trim() || 'skin';
  const r = await saveDialog({ defaultPath: safe + '.png', filters: [{ name: 'Skin (PNG)', extensions: ['png'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, buf);
  return path.basename(r.filePath);
});
ipcMain.handle('skinSaveCurrent', async () => {
  const p = await mcProfile();
  const sk = await activeSkin(p);
  if (!sk) throw new Error('Kein aktiver Skin vorhanden');
  return addSkin(p.name, sk.variant, sk.buf);
});
ipcMain.handle('skinApply', async (_, id) => {
  const e = loadSkins().find(s => s.id === id);
  if (!e) throw new Error('Skin nicht gefunden');
  const h = await needAuth();
  const fd = new FormData();
  fd.append('variant', e.variant);
  fd.append('file', new Blob([fs.readFileSync(path.join(skinsDir(), e.file))], { type: 'image/png' }), 'skin.png');
  const r = await fetch('https://api.minecraftservices.com/minecraft/profile/skins', { method: 'POST', headers: { ...UA, ...h }, body: fd });
  if (!r.ok) throw new Error('Skin konnte nicht gesetzt werden (HTTP ' + r.status + ')');
  return true;
});
ipcMain.handle('skinDelete', (_, id) => {
  const l = loadSkins();
  const e = l.find(s => s.id === id);
  if (e) {
    try { fs.unlinkSync(path.join(skinsDir(), e.file)); } catch {}
    saveSkins(l.filter(s => s.id !== id));
  }
  return true;
});
ipcMain.handle('skinUpdate', (_, { id, variant }) => {
  if (variant === 'slim' || variant === 'classic') saveSkins(loadSkins().map(s => (s.id === id ? { ...s, variant } : s)));
  return true;
});
ipcMain.handle('capeSet', async (_, capeId) => {
  const h = await needAuth();
  const url = 'https://api.minecraftservices.com/minecraft/profile/capes/active';
  const r = capeId
    ? await fetch(url, { method: 'PUT', headers: { ...UA, ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ capeId }) })
    : await fetch(url, { method: 'DELETE', headers: { ...UA, ...h } });
  if (!r.ok) throw new Error('Cape konnte nicht gesetzt werden (HTTP ' + r.status + ')');
  return true;
});

const BG = /^background\.(png|jpe?g|webp|gif)$/i;
const clearBg = () => {
  const d = app.getPath('userData');
  for (const f of fs.readdirSync(d)) if (BG.test(f)) fs.unlinkSync(path.join(d, f));
};
const bgUrl = () => {
  const d = app.getPath('userData');
  const f = fs.readdirSync(d).find(x => BG.test(x));
  if (!f) return null;
  const p = path.join(d, f);
  return pathToFileURL(p).href + '?v=' + Math.round(fs.statSync(p).mtimeMs);
};
ipcMain.handle('getBackground', () => bgUrl());
ipcMain.handle('pickBackground', async () => {
  const r = await openDialog({ filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  clearBg();
  fs.copyFileSync(r.filePaths[0], path.join(app.getPath('userData'), 'background' + path.extname(r.filePaths[0]).toLowerCase()));
  return bgUrl();
});
ipcMain.handle('clearBackground', () => {
  clearBg();
  return true;
});

/* ───────── Freundesliste (lokal) ───────── */
const friendsFile = () => path.join(app.getPath('userData'), 'friends.json');
const friendsAvDir = () => path.join(app.getPath('userData'), 'friends');
const loadFriends = () => { try { return JSON.parse(fs.readFileSync(friendsFile(), 'utf8')); } catch { return []; } };
const saveFriends = l => fs.writeFileSync(friendsFile(), JSON.stringify(l));
const avPath = id => path.join(friendsAvDir(), id + '.png');
async function fetchAvatar(f) {
  for (const url of [`https://crafatar.com/avatars/${f.id}?size=64&overlay`, `https://minotar.net/helm/${f.name}/64.png`]) {
    try {
      const b = await getBuffer(url);
      fs.mkdirSync(friendsAvDir(), { recursive: true });
      fs.writeFileSync(avPath(f.id), b);
      return;
    } catch {}
  }
}
const withAvatar = f => ({ ...f, avatar: fs.existsSync(avPath(f.id)) ? 'data:image/png;base64,' + fs.readFileSync(avPath(f.id)).toString('base64') : null });
ipcMain.handle('friendsList', async () => {
  const l = loadFriends();
  await Promise.all(l.filter(f => !fs.existsSync(avPath(f.id))).map(fetchAvatar));
  return l.map(withAvatar);
});
ipcMain.handle('friendAdd', async (_, name) => {
  name = String(name || '').trim();
  if (!/^\w{3,16}$/.test(name)) throw new Error('Ungültiger Minecraft-Name');
  const r = await fetch('https://api.mojang.com/users/profiles/minecraft/' + encodeURIComponent(name), { headers: UA });
  if (r.status === 404 || r.status === 204) throw new Error('Spieler "' + name + '" existiert nicht');
  if (!r.ok) throw new Error('Mojang nicht erreichbar (HTTP ' + r.status + ')');
  const p = await r.json();
  const l = loadFriends();
  if (l.some(f => f.id === p.id)) throw new Error(p.name + ' ist bereits in deiner Liste');
  const f = { id: p.id, name: p.name, fav: false, blocked: false, note: '', server: '', added: Date.now() };
  saveFriends([...l, f]);
  await fetchAvatar(f);
  return withAvatar(f);
});
ipcMain.handle('friendUpdate', (_, { id, patch }) => {
  const clean = {};
  if ('fav' in patch) clean.fav = !!patch.fav;
  if ('blocked' in patch) clean.blocked = !!patch.blocked;
  if ('note' in patch) clean.note = String(patch.note || '').slice(0, 300);
  if ('server' in patch) {
    const v = String(patch.server || '').trim().replace(/\s+/g, '').toLowerCase();
    if (v && !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(v)) throw new Error('Ungültige Serveradresse');
    clean.server = v;
  }
  saveFriends(loadFriends().map(f => (f.id === id ? { ...f, ...clean } : f)));
  return true;
});
/* Namen (per UUID) und Köpfe aktualisieren – erkennt Namensänderungen */
ipcMain.handle('friendsRefresh', async () => {
  const l = loadFriends();
  const changed = [];
  let i = 0;
  const work = async () => {
    while (i < l.length) {
      const f = l[i++];
      try {
        const r = await fetch('https://sessionserver.mojang.com/session/minecraft/profile/' + f.id, { headers: UA, signal: AbortSignal.timeout(8000) });
        if (r.ok) {
          const p = await r.json();
          if (p.name && p.name !== f.name) {
            changed.push({ from: f.name, to: p.name });
            f.prev = f.name;
            f.name = p.name;
          }
        }
      } catch {}
      try { fs.unlinkSync(avPath(f.id)); } catch {}
      await fetchAvatar(f);
    }
  };
  await Promise.all([work(), work(), work()]);
  saveFriends(l);
  return { list: l.map(withAvatar), changed };
});
ipcMain.handle('friendRemove', (_, id) => {
  saveFriends(loadFriends().filter(f => f.id !== id));
  try { fs.unlinkSync(avPath(id)); } catch {}
  return true;
});

/* ───────── Spielersuche ───────── */
const dashUuid = h => h.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
const offlineUuid = name => {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  return dashUuid(h.toString('hex'));
};
const fetchT = (url, ms = 8000) => fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
const imgData = async url => { try { return toDataUrl(await getBuffer(url)); } catch { return null; } };
const texImg = async hash => {
  if (!/^[0-9a-f]{16,128}$/i.test(String(hash || ''))) return null;
  try {
    const b = Buffer.from(await (await fetchT('https://textures.minecraft.net/texture/' + hash)).arrayBuffer());
    return b.length > 8 && b.readUInt32BE(0) === 0x89504e47 ? toDataUrl(b) : null;
  } catch { return null; }
};
const asTime = v => {
  if (v == null || v === '') return null;
  const t = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

ipcMain.handle('playerLookup', async (_, query) => {
  const q = String(query || '').trim();
  let id, name;
  if (/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(q)) {
    id = q.replace(/-/g, '').toLowerCase();
  } else if (/^\w{1,16}$/.test(q)) {
    let r;
    try { r = await fetchT('https://api.mojang.com/users/profiles/minecraft/' + encodeURIComponent(q)); } catch { throw new Error('Mojang nicht erreichbar'); }
    if (r.status === 404 || r.status === 204) throw new Error('Spieler "' + q + '" existiert nicht');
    if (!r.ok) throw new Error('Mojang nicht erreichbar (HTTP ' + r.status + ')');
    const p = await r.json();
    id = p.id;
    name = p.name;
  } else {
    throw new Error('Bitte einen gültigen Minecraft-Namen oder eine UUID eingeben');
  }

  /* Mojang: aktueller Skin + Cape */
  let prof = null;
  try {
    const r = await fetchT('https://sessionserver.mojang.com/session/minecraft/profile/' + id);
    if (r.ok) prof = await r.json();
  } catch {}
  if (!name && !prof) throw new Error('Spieler nicht gefunden');
  name = (prof && prof.name) || name;

  let tex = {};
  try {
    const prop = prof && (prof.properties || []).find(x => x.name === 'textures');
    if (prop) tex = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8')).textures || {};
  } catch {}
  const hashOf = u => (u ? String(u).split('/').pop() : null);
  const [skinUrl, capeUrl] = [tex.SKIN && tex.SKIN.url, tex.CAPE && tex.CAPE.url];
  const skin = skinUrl ? await imgData(skinUrl) : null;
  const cape = capeUrl ? await imgData(capeUrl) : null;

  /* laby.net: Namensverlauf + Skin-/Cape-Verlauf (optional, kann ausfallen) */
  let laby = null;
  try {
    const r = await fetchT('https://laby.net/api/v3/user/' + id + '/profile', 8000);
    if (r.ok) laby = await r.json();
  } catch {}

  const names = laby && Array.isArray(laby.name_history)
    ? laby.name_history.map(n => ({ name: n.name || n.username, changedAt: asTime(n.changed_at), accurate: n.accurate !== false })).filter(n => n.name)
    : [];
  const hist = key => {
    const l = laby && laby.textures && Array.isArray(laby.textures[key]) ? laby.textures[key] : [];
    return l
      .map(t => ({ hash: t.image_hash || t.hash, first: asTime(t.first_seen_at), last: asTime(t.last_seen_at) }))
      .filter(t => t.hash)
      .sort((a, b) => (b.first || 0) - (a.first || 0))
      .slice(0, 12);
  };
  const curSkinHash = hashOf(skinUrl);
  const curCapeHash = hashOf(capeUrl);
  const skins = (await Promise.all(hist('SKIN').filter(t => t.hash !== curSkinHash).map(async t => ({ ...t, dataUrl: await texImg(t.hash) })))).filter(t => t.dataUrl);
  const capes = (await Promise.all(hist('CAPE').filter(t => t.hash !== curCapeHash).map(async t => ({ ...t, dataUrl: await texImg(t.hash) })))).filter(t => t.dataUrl);

  return {
    id,
    dashed: dashUuid(id),
    name,
    offline: offlineUuid(name),
    skin: skin ? { dataUrl: skin, variant: tex.SKIN.metadata && tex.SKIN.metadata.model === 'slim' ? 'slim' : 'classic', hash: curSkinHash } : null,
    cape: cape ? { dataUrl: cape, hash: curCapeHash } : null,
    names,
    skins,
    capes,
    labyOk: !!laby,
    limited: !prof
  };
});

/* ───────── App-Logo ───────── */
const LOGO = /^applogo\.(png|jpe?g|webp|ico|gif)$/i;
function logoFile() {
  try {
    const d = app.getPath('userData');
    const f = fs.readdirSync(d).find(x => LOGO.test(x));
    return f ? path.join(d, f) : null;
  } catch { return null; }
}
const logoUrl = () => {
  const p = logoFile();
  return p ? pathToFileURL(p).href + '?v=' + Math.round(fs.statSync(p).mtimeMs) : null;
};
const clearLogoFiles = () => {
  const d = app.getPath('userData');
  for (const f of fs.readdirSync(d)) if (LOGO.test(f)) fs.unlinkSync(path.join(d, f));
};
ipcMain.handle('getLogo', () => logoUrl());
ipcMain.handle('pickLogo', async () => {
  const r = await openDialog({ filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp', 'ico', 'gif'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  const src = r.filePaths[0];
  const img = nativeImage.createFromPath(src);
  if (img.isEmpty()) throw new Error('Diese Bilddatei konnte nicht gelesen werden');
  clearLogoFiles();
  fs.copyFileSync(src, path.join(app.getPath('userData'), 'applogo' + path.extname(src).toLowerCase()));
  if (win && !win.isDestroyed()) win.setIcon(img);
  return logoUrl();
});
ipcMain.handle('clearLogo', () => {
  clearLogoFiles();
  return true;
});

/* ───────── Discord Rich Presence ───────── */
const rpc = new Rpc();
const launcherStart = Date.now();
const playing = new Map();
function presence() {
  const s = getSettings();
  if (!s.discord) return rpc.stop();
  rpc.start(s.discordId);
  const assets = s.discordImage ? { large_image: s.discordImage, large_text: 'SaphirMod' } : undefined;
  const p = [...playing.values()][0];
  rpc.setActivity(p
    ? { details: s.discordPack ? 'Spielt ' + p.name : 'Spielt Minecraft', state: `${LABEL[p.loader] || 'Vanilla'} ${p.mc}`, timestamps: { start: p.since }, assets }
    : { details: 'Im Launcher', state: loadInst().length + ' Modpacks', timestamps: { start: launcherStart }, assets });
}
ipcMain.handle('discordStatus', () => rpc.status());
ipcMain.handle('discordApply', async () => {
  rpc.stop();
  presence();
  await new Promise(r => setTimeout(r, 1500));
  return rpc.status();
});

ipcMain.handle('logFiles', (_, id) => {
  const base = idir(id);
  const out = [];
  for (const [dir, re] of [['logs', /\.(log|txt|gz)$/], ['crash-reports', /\.txt$/]]) {
    const d = path.join(base, dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      if (!re.test(f)) continue;
      out.push({ id: dir + '/' + f, label: (dir === 'crash-reports' ? 'Crash: ' : '') + f, t: fs.statSync(path.join(d, f)).mtimeMs, latest: f === 'latest.log' });
    }
  }
  out.sort((a, b) => (b.latest - a.latest) || (b.t - a.t));
  return [{ id: 'live', label: 'Launcher-Ausgabe (live)' }, ...out.map(({ id: i, label }) => ({ id: i, label }))];
});
ipcMain.handle('readLog', (_, { instId, file }) => {
  if (file === 'live') return (liveLogs[instId] || []).join('\n');
  const [dir, ...rest] = String(file).split('/');
  const name = rest.join('/');
  if (!['logs', 'crash-reports'].includes(dir) || !name) throw new Error('Ungültige Log-Datei');
  let buf = fs.readFileSync(safe(instId, dir, name));
  if (name.endsWith('.gz')) buf = zlib.gunzipSync(buf);
  const max = 400 * 1024;
  if (buf.length > max) buf = buf.subarray(buf.length - max);
  return buf.toString('utf8');
});
ipcMain.handle('openLogs', (_, id) => {
  const d = path.join(idir(id), 'logs');
  fs.mkdirSync(d, { recursive: true });
  return shell.openPath(d);
});
ipcMain.handle('logsDir', (_, id) => {
  const d = path.join(idir(id), 'crash-reports');
  fs.mkdirSync(d, { recursive: true });
  return shell.openPath(d);
});
ipcMain.handle('copyText', (_, t) => {
  clipboard.writeText(String(t).slice(0, 2e6));
  return true;
});


/* ───────── Welten, Backups, Screenshots, Server-Status, Verknüpfungen ───────── */
const okName = n => typeof n === 'string' && !!n && n.length < 260 && !/[\\/]|\.\./.test(n);
const backupRoot = id => path.join(path.dirname(root), 'backups', id);
const pad2 = n => String(n).padStart(2, '0');
const stamp = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
};
const dirSize = async dir => {
  let total = 0;
  const walk = async p => {
    const list = await fs.promises.readdir(p, { withFileTypes: true }).catch(() => []);
    for (const e of list) {
      const f = path.join(p, e.name);
      if (e.isDirectory()) await walk(f);
      else total += (await fs.promises.stat(f).catch(() => ({ size: 0 }))).size;
    }
  };
  await walk(dir);
  return total;
};
const thumbOf = (file, w) => {
  try {
    const im = nativeImage.createFromPath(file);
    if (im.isEmpty()) return null;
    return (im.getSize().width > w ? im.resize({ width: w, quality: 'good' }) : im).toDataURL();
  } catch { return null; }
};
const listBackups = id => {
  const d = backupRoot(id);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(f => f.endsWith('.zip')).map(f => {
    const st = fs.statSync(path.join(d, f));
    const auto = f.endsWith('.auto.zip');
    const base = f.replace(/(\.auto)?\.zip$/, '');
    const k = base.lastIndexOf('__');
    return { file: f, world: k > 0 ? base.slice(0, k) : base, at: st.mtimeMs, size: st.size, auto };
  }).sort((a, b) => b.at - a.at);
};
async function backupWorld(id, world, auto) {
  if (!okName(world)) throw new Error('Ungültiger Weltname');
  const src = safe(id, 'saves', world);
  if (!fs.existsSync(path.join(src, 'level.dat'))) throw new Error('Welt nicht gefunden');
  const d = backupRoot(id);
  fs.mkdirSync(d, { recursive: true });
  const file = `${world}__${stamp()}${auto ? '.auto' : ''}.zip`;
  const zip = new AdmZip();
  zip.addLocalFolder(src, world, f => !/session\.lock$/.test(f));
  const buf = typeof zip.toBufferPromise === 'function' ? await zip.toBufferPromise() : zip.toBuffer();
  await fs.promises.writeFile(path.join(d, file), buf);
  if (auto) {
    const keep = getSettings().backupKeep || 5;
    for (const b of listBackups(id).filter(b => b.auto && b.world === world).slice(keep)) {
      try { fs.unlinkSync(path.join(d, b.file)); } catch {}
    }
  }
  return file;
}
async function autoBackupAfter(id, since) {
  try {
    const dir = path.join(instDir(id), 'saves');
    const changed = worldsOf(id).filter(w => {
      try { return fs.statSync(path.join(dir, w, 'level.dat')).mtimeMs >= since - 1000; } catch { return false; }
    });
    if (!changed.length) return;
    send('status', `Sichere ${changed.length} Welt${changed.length > 1 ? 'en' : ''}…`);
    for (const w of changed) await backupWorld(id, w, true);
    send('status', `Backup erstellt: ${changed.join(', ')}`);
    send('backupsChanged', id);
  } catch (e) {
    send('status', 'Backup fehlgeschlagen: ' + e.message);
  }
}
ipcMain.handle('worldList', async (_, id) => {
  const dir = path.join(idir(id), 'saves');
  const bks = listBackups(id);
  const out = [];
  for (const name of worldsOf(id)) {
    const p = path.join(dir, name);
    const lvl = path.join(p, 'level.dat');
    if (!fs.existsSync(lvl)) continue;
    const icon = path.join(p, 'icon.png');
    out.push({
      name,
      played: fs.statSync(lvl).mtimeMs,
      size: await dirSize(p),
      icon: fs.existsSync(icon) ? thumbOf(icon, 64) : null,
      backups: bks.filter(b => b.world === name).length
    });
  }
  return out.sort((a, b) => b.played - a.played);
});
ipcMain.handle('backupList', (_, id) => {
  idir(id);
  return listBackups(id);
});
ipcMain.handle('backupWorld', async (_, { id, world }) => {
  if (running.has(id)) send('status', 'Hinweis: Minecraft läuft, das Backup kann unvollständig sein');
  return backupWorld(id, world, false);
});
ipcMain.handle('restoreBackup', async (_, { id, file }) => {
  if (running.has(id)) throw new Error('Bitte zuerst Minecraft beenden');
  if (!okName(file) || !file.endsWith('.zip')) throw new Error('Ungültiges Backup');
  const zp = path.join(backupRoot(id), file);
  if (!fs.existsSync(zp)) throw new Error('Backup nicht gefunden');
  const b = listBackups(id).find(x => x.file === file);
  const saves = path.join(idir(id), 'saves');
  fs.mkdirSync(saves, { recursive: true });
  let name = b.world;
  if (fs.existsSync(path.join(saves, name))) {
    const d = new Date(b.at);
    const base = `${b.world} (Backup ${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}. ${pad2(d.getHours())}-${pad2(d.getMinutes())})`;
    name = base;
    for (let n = 2; fs.existsSync(path.join(saves, name)); n++) name = `${base} ${n}`;
  }
  const tmp = path.join(saves, '.saphir-restore-' + Date.now());
  try {
    new AdmZip(zp).extractAllTo(tmp, true);
    const top = fs.readdirSync(tmp, { withFileTypes: true }).filter(e => e.isDirectory());
    const src = top.length === 1 && fs.existsSync(path.join(tmp, top[0].name, 'level.dat')) ? path.join(tmp, top[0].name) : tmp;
    if (!fs.existsSync(path.join(src, 'level.dat'))) throw new Error('Backup enthält keine Welt');
    await fs.promises.rename(src, path.join(saves, name));
  } finally {
    await fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
  return name;
});
ipcMain.handle('deleteBackup', (_, { id, file }) => {
  if (!okName(file) || !file.endsWith('.zip')) throw new Error('Ungültiges Backup');
  idir(id);
  fs.unlinkSync(path.join(backupRoot(id), file));
  return true;
});
ipcMain.handle('openBackups', (_, id) => {
  idir(id);
  fs.mkdirSync(backupRoot(id), { recursive: true });
  return shell.openPath(backupRoot(id));
});
ipcMain.handle('openWorld', (_, { id, world }) => {
  if (!okName(world)) throw new Error('Ungültiger Weltname');
  return shell.openPath(safe(id, 'saves', world));
});
ipcMain.handle('deleteWorld', async (_, { id, world }) => {
  if (running.has(id)) throw new Error('Bitte zuerst Minecraft beenden');
  if (!okName(world)) throw new Error('Ungültiger Weltname');
  await shell.trashItem(safe(id, 'saves', world));
  return true;
});

const SHOT = /\.(png|jpe?g)$/i;
const shotPath = (id, file) => {
  if (!okName(file) || !SHOT.test(file)) throw new Error('Ungültige Datei');
  return safe(id, 'screenshots', file);
};
ipcMain.handle('shotList', (_, id) => {
  const d = path.join(idir(id), 'screenshots');
  if (!fs.existsSync(d)) return { items: [], total: 0 };
  const all = fs.readdirSync(d).filter(f => SHOT.test(f)).map(f => ({ file: f, at: fs.statSync(path.join(d, f)).mtimeMs })).sort((a, b) => b.at - a.at);
  return { total: all.length, items: all.slice(0, 120).map(x => ({ ...x, thumb: thumbOf(path.join(d, x.file), 360) })) };
});
ipcMain.handle('shotUrl', (_, { id, file }) => pathToFileURL(shotPath(id, file)).href);
ipcMain.handle('shotCopy', (_, { id, file }) => {
  clipboard.writeImage(nativeImage.createFromPath(shotPath(id, file)));
  return true;
});
ipcMain.handle('shotShow', (_, { id, file }) => shell.showItemInFolder(shotPath(id, file)));
ipcMain.handle('shotDelete', async (_, { id, file }) => {
  await shell.trashItem(shotPath(id, file));
  return true;
});
ipcMain.handle('openShots', (_, id) => {
  const d = path.join(idir(id), 'screenshots');
  fs.mkdirSync(d, { recursive: true });
  return shell.openPath(d);
});

/* Server List Ping (Minecraft 1.7+) */
const varint = n => {
  const b = [];
  do {
    let x = n & 0x7f;
    n >>>= 7;
    if (n) x |= 0x80;
    b.push(x);
  } while (n);
  return Buffer.from(b);
};
const readVarint = (buf, off) => {
  let v = 0, shift = 0;
  for (;;) {
    if (off >= buf.length) return null;
    const b = buf[off++];
    v |= (b & 0x7f) << shift;
    if (!(b & 0x80)) return [v, off];
    shift += 7;
    if (shift > 35) throw new Error('Ungültige Antwort');
  }
};
const motdText = d => {
  if (!d) return '';
  if (typeof d === 'string') return d;
  return (d.text || '') + (Array.isArray(d.extra) ? d.extra.map(motdText).join('') : '');
};
const slp = (host, port, ms) => new Promise((resolve, reject) => {
  const s = require('net').createConnection({ host, port });
  let buf = Buffer.alloc(0), done = false;
  const t0 = Date.now();
  const timer = setTimeout(() => fin(new Error('Zeitüberschreitung')), ms);
  const fin = (e, v) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    s.destroy();
    e ? reject(e) : resolve(v);
  };
  s.on('error', e => fin(new Error(e.code === 'ENOTFOUND' ? 'Server nicht gefunden' : e.code === 'ECONNREFUSED' ? 'Verbindung abgelehnt' : e.code === 'ETIMEDOUT' ? 'Zeitüberschreitung' : e.message)));
  s.on('connect', () => {
    const h = Buffer.from(host, 'utf8');
    const pb = Buffer.alloc(2);
    pb.writeUInt16BE(port);
    const hs = Buffer.concat([varint(0), varint(-1), varint(h.length), h, pb, varint(1)]);
    s.write(Buffer.concat([varint(hs.length), hs, Buffer.from([1, 0])]));
  });
  s.on('data', d => {
    buf = Buffer.concat([buf, d]);
    if (buf.length > 1 << 21) return fin(new Error('Antwort zu groß'));
    try {
      const a = readVarint(buf, 0);
      if (!a || buf.length < a[1] + a[0]) return;
      const b = readVarint(buf, a[1]);
      const c = readVarint(buf, b[1]);
      const j = JSON.parse(buf.slice(c[1], c[1] + c[0]).toString('utf8'));
      fin(null, {
        online: true,
        players: (j.players && j.players.online) || 0,
        max: (j.players && j.players.max) || 0,
        sample: ((j.players && j.players.sample) || []).map(p => String(p.name || '').replace(/§./g, '').trim()).filter(Boolean).slice(0, 12),
        version: String((j.version && j.version.name) || '').replace(/§./g, '').trim(),
        motd: motdText(j.description).replace(/§./g, '').trim(),
        favicon: typeof j.favicon === 'string' && j.favicon.startsWith('data:image/') ? j.favicon : null,
        ms: Date.now() - t0
      });
    } catch (e) {
      fin(e);
    }
  });
});
const pingCache = new Map();
ipcMain.handle('pingServer', async (_, addr) => {
  const v = String(addr || '').trim();
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(v)) throw new Error('Ungültige Serveradresse');
  const hit = pingCache.get(v);
  if (hit && Date.now() - hit.at < 15e3) return hit.r;
  let [host, port] = v.split(':');
  port = +port || 0;
  if (!port) {
    try {
      const srv = await require('dns').promises.resolveSrv('_minecraft._tcp.' + host);
      if (srv.length) [host, port] = [srv[0].name, srv[0].port];
    } catch {}
  }
  let r;
  try {
    r = await slp(host, port || 25565, 5000);
  } catch (e) {
    r = { online: false, error: e.message };
  }
  pingCache.set(v, { at: Date.now(), r });
  return r;
});

/* Pausen-Erinnerung */
const breakTimers = new Map();
function startBreakTimer(id, name, min) {
  clearInterval(breakTimers.get(id));
  breakTimers.delete(id);
  if (!+min) return;
  let n = 0;
  breakTimers.set(id, setInterval(() => {
    n++;
    const total = n * min;
    const txt = total >= 60 ? `${Math.floor(total / 60)} Std${total % 60 ? ' ' + (total % 60) + ' Min' : ''}` : `${total} Min`;
    notify('Zeit für eine Pause', `Du spielst ${name} seit ${txt}.`, null, true);
    send('status', `Pausen-Erinnerung: seit ${txt} im Spiel`);
  }, min * 6e4));
}

ipcMain.handle('shortcut', (_, id) => {
  const inst = getInst(id);
  if (!inst) throw new Error('Modpack nicht gefunden');
  if (process.platform !== 'win32') throw new Error('Verknüpfungen gibt es nur unter Windows');
  const name = inst.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'Modpack';
  const lnk = path.join(app.getPath('desktop'), `${name} (SaphirMod).lnk`);
  const args = (app.isPackaged ? '' : `"${app.getAppPath()}" `) + `--launch=${id}`;
  const ok = shell.writeShortcutLink(lnk, { target: process.execPath, args, description: `${inst.name} mit SaphirMod starten`, icon: process.execPath, iconIndex: 0 });
  if (!ok) throw new Error('Verknüpfung konnte nicht erstellt werden');
  return lnk;
});


/* ───────── Modpack-Werkzeuge: Sicherungspunkte, Abhängigkeiten, Aufräumen ───────── */
const snapRoot = id => path.join(path.dirname(root), 'snapshots', id);
const SNAP_PARTS = ['mods', 'config', 'saphirmod-mods.json'];
const listSnaps = id => {
  const d = snapRoot(id);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => {
    let m = {};
    try { m = JSON.parse(fs.readFileSync(path.join(d, e.name, 'snap.json'), 'utf8')); } catch {}
    return { id: e.name, label: m.label || 'Sicherungspunkt', at: m.at || fs.statSync(path.join(d, e.name)).mtimeMs, mods: m.mods || 0, size: m.size || 0, auto: !!m.auto };
  }).sort((a, b) => b.at - a.at);
};
async function createSnap(id, label, auto) {
  const base = idir(id);
  let sid = stamp() + (auto ? '-auto' : '');
  for (let n = 2; fs.existsSync(path.join(snapRoot(id), sid)); n++) sid = stamp() + (auto ? '-auto' : '') + '-' + n;
  const dst = path.join(snapRoot(id), sid);
  fs.mkdirSync(dst, { recursive: true });
  for (const p of SNAP_PARTS) {
    const src = path.join(base, p);
    if (fs.existsSync(src)) await fs.promises.cp(src, path.join(dst, p), { recursive: true });
  }
  const modsDir = path.join(dst, 'mods');
  const mods = fs.existsSync(modsDir) ? fs.readdirSync(modsDir).filter(f => /\.jar(\.disabled)?$/.test(f)).length : 0;
  const size = await dirSize(dst);
  fs.writeFileSync(path.join(dst, 'snap.json'), JSON.stringify({ label: String(label || 'Sicherungspunkt').slice(0, 80), at: Date.now(), mods, size, auto: !!auto }));
  if (auto) {
    const keep = getSettings().snapKeep || 5;
    for (const x of listSnaps(id).filter(x => x.auto).slice(keep)) await fs.promises.rm(path.join(snapRoot(id), x.id), { recursive: true, force: true }).catch(() => {});
  }
  send('snapsChanged', id);
  return sid;
}
const okSnap = sid => typeof sid === 'string' && /^[\w-]+$/.test(sid);
ipcMain.handle('snapList', (_, id) => {
  idir(id);
  return listSnaps(id);
});
ipcMain.handle('snapCreate', (_, { id, label, auto }) => createSnap(id, label, auto));
ipcMain.handle('snapRestore', async (_, { id, sid }) => {
  if (running.has(id)) throw new Error('Bitte zuerst Minecraft beenden');
  if (!okSnap(sid)) throw new Error('Ungültiger Sicherungspunkt');
  const src = path.join(snapRoot(id), sid);
  if (!fs.existsSync(path.join(src, 'snap.json'))) throw new Error('Sicherungspunkt nicht gefunden');
  await createSnap(id, 'Vor Wiederherstellung', true);
  const base = idir(id);
  for (const p of SNAP_PARTS) {
    const from = path.join(src, p), to = path.join(base, p);
    if (!fs.existsSync(from) && p === 'config') continue;
    await fs.promises.rm(to, { recursive: true, force: true });
    if (fs.existsSync(from)) await fs.promises.cp(from, to, { recursive: true });
  }
  fs.mkdirSync(path.join(base, 'mods'), { recursive: true });
  return true;
});
ipcMain.handle('snapDelete', async (_, { id, sid }) => {
  idir(id);
  if (!okSnap(sid)) throw new Error('Ungültiger Sicherungspunkt');
  await fs.promises.rm(path.join(snapRoot(id), sid), { recursive: true, force: true });
  return true;
});

const QSL = 'qvIfYCYJ', FAPI = 'P7dR8mSH';
ipcMain.handle('checkDeps', async (_, instId) => {
  const inst = getInst(instId);
  const dir = path.join(idir(instId), 'mods');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.jar(\.disabled)?$/.test(f)) : [];
  if (!files.length) return { checked: 0, unknown: 0, missing: [], disabled: [], conflicts: [] };
  const byHash = {};
  for (const f of files) byHash[hashFile(path.join(dir, f), 'sha1')] = f;
  const vers = await postJson(`${API}/version_files`, { hashes: Object.keys(byHash), algorithm: 'sha1' });
  const have = new Map();
  for (const [h, v] of Object.entries(vers)) have.set(v.project_id, { file: byHash[h], disabled: byHash[h].endsWith('.disabled'), v });
  /* Abhängigkeiten, die nur per Versions-ID angegeben sind, auf Projekte auflösen */
  const vOnly = new Set();
  for (const { v, disabled } of have.values()) if (!disabled) for (const d of v.dependencies || []) if (!d.project_id && d.version_id) vOnly.add(d.version_id);
  const v2p = {};
  if (vOnly.size) {
    try { for (const x of await getJson(`${API}/versions?ids=${enc([...vOnly])}`)) v2p[x.id] = x.project_id; } catch {}
  }
  const need = new Map();
  const conflicts = [];
  for (const [pid, { v, disabled }] of have) {
    if (disabled) continue;
    for (const d of v.dependencies || []) {
      const dp = d.project_id || v2p[d.version_id];
      if (!dp || dp === pid) continue;
      if (d.dependency_type === 'required') {
        if (dp === FAPI && inst.loader === 'quilt' && have.has(QSL)) continue;
        if (!need.has(dp)) need.set(dp, new Set());
        need.get(dp).add(pid);
      } else if (d.dependency_type === 'incompatible' && have.has(dp) && !have.get(dp).disabled) {
        if (!conflicts.some(c => (c.a === dp && c.b === pid))) conflicts.push({ a: pid, b: dp });
      }
    }
  }
  const missing = [...need.keys()].filter(p => !have.has(p));
  const disabled = [...need.keys()].filter(p => have.has(p) && have.get(p).disabled);
  const ids = new Set([...missing, ...disabled, ...[...need.values()].flatMap(s => [...s]), ...conflicts.flatMap(c => [c.a, c.b])]);
  const info = {};
  if (ids.size) {
    try { for (const p of await getJson(`${API}/projects?ids=${enc([...ids])}`)) info[p.id] = p; } catch {}
  }
  const t = p => (info[p] && info[p].title) || p;
  return {
    checked: have.size,
    unknown: files.length - have.size,
    missing: missing.map(p => ({ id: p, title: t(p), icon: info[p] && info[p].icon_url, description: (info[p] && info[p].description) || '', by: [...need.get(p)].map(t) })),
    disabled: disabled.map(p => ({ id: p, title: t(p), file: have.get(p).file, by: [...need.get(p)].map(t) })),
    conflicts: conflicts.map(c => ({ a: t(c.a), b: t(c.b), fileA: have.get(c.a).file, fileB: have.get(c.b).file }))
  };
});

const CLEAN = [['logs', 'Logs'], ['crash-reports', 'Crash-Reports'], ['debug', 'Debug-Dateien'], ['.fabric/processedMods', 'Fabric-Cache'], ['.cache', 'Mod-Cache']];
/* Ressourcen: Speicher aller Instanzen und Aufräumen */
const tempDirs = () => loadInst().filter(i => !running.has(i.id)).flatMap(i => CLEAN.map(([rel]) => path.join(idir(i.id), rel)));
const sumDirs = async l => (await Promise.all(l.map(dirSize))).reduce((a, b) => a + b, 0);
ipcMain.handle('storageInfo', async () => {
  const base = path.dirname(root);
  const [inst, game, back, temp] = await Promise.all([dirSize(instRoot), dirSize(root), sumDirs([path.join(base, 'backups'), path.join(base, 'snapshots')]), sumDirs(tempDirs())]);
  return { inst, game, back, temp };
});
ipcMain.handle('storageClean', async () => {
  const dirs = tempDirs();
  const freed = await sumDirs(dirs);
  await Promise.all(dirs.map(d => fs.promises.rm(d, { recursive: true, force: true }).catch(() => {})));
  return freed;
});
ipcMain.handle('cleanInfo', async (_, id) => {
  const base = idir(id);
  const out = [];
  for (const [rel, label] of CLEAN) {
    const p = path.join(base, rel);
    if (fs.existsSync(p)) out.push({ rel, label, size: await dirSize(p) });
  }
  return out;
});
ipcMain.handle('cleanRun', async (_, { id, parts }) => {
  if (running.has(id)) throw new Error('Bitte zuerst Minecraft beenden');
  const base = idir(id);
  let freed = 0;
  for (const [rel] of CLEAN) {
    if (Array.isArray(parts) && !parts.includes(rel)) continue;
    const p = path.join(base, rel);
    if (!fs.existsSync(p)) continue;
    freed += await dirSize(p);
    await fs.promises.rm(p, { recursive: true, force: true }).catch(() => {});
  }
  return freed;
});

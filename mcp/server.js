const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const API = 'https://api.modrinth.com/v2';
const UA = { 'User-Agent': 'SaphirMod-MCP/1.0' };
const userData = process.env.SAPHIRMOD_DATA || path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'SaphirMod');

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
};
const base = () => {
  const dir = readJson(path.join(userData, 'location.json'), {}).dir;
  return dir && fs.existsSync(dir) ? dir : userData;
};
const instances = () => {
  const list = readJson(path.join(userData, 'instances.json'), []);
  return Array.isArray(list) ? list : [];
};
const find = ref => {
  const list = instances();
  const q = String(ref || '').toLowerCase();
  const hit = list.find(i => i.id === ref) || list.find(i => i.name.toLowerCase() === q);
  if (!hit) throw new Error('Modpack nicht gefunden: ' + ref);
  return hit;
};
const dirOf = inst => path.join(base(), 'instances', inst.id);
const inside = (root, ...parts) => {
  const full = path.resolve(root, ...parts);
  if (!full.startsWith(path.resolve(root) + path.sep)) throw new Error('Ungültiger Pfad');
  return full;
};
const metaFile = inst => path.join(dirOf(inst), 'saphirmod-mods.json');
const listDir = dir => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
const modFiles = inst => listDir(path.join(dirOf(inst), 'mods')).filter(f => /\.jar(\.disabled)?$/i.test(f));

const get = async url => {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`Modrinth ${res.status}`);
  return res;
};
const getJson = async url => (await get(url)).json();
const loadersFor = inst => (inst.loader === 'quilt' ? ['quilt', 'fabric'] : [inst.loader]);

const installProject = async (inst, projectId, versionId, seen, done) => {
  if (seen.has(projectId || versionId)) return;
  seen.add(projectId || versionId);
  let version;
  if (versionId) version = await getJson(`${API}/version/${encodeURIComponent(versionId)}`);
  else {
    const query = new URLSearchParams({ loaders: JSON.stringify(loadersFor(inst)), game_versions: JSON.stringify([inst.mc]) });
    version = (await getJson(`${API}/project/${encodeURIComponent(projectId)}/version?${query}`))[0];
  }
  if (!version) throw new Error(`Keine passende Version für ${inst.loader} ${inst.mc}: ${projectId}`);
  const project = await getJson(`${API}/project/${version.project_id}`);
  seen.add(project.id);
  seen.add(project.slug);
  const known = readJson(metaFile(inst), {})[`${project.id}|mods`];
  if (known && modFiles(inst).includes(known.file)) return;
  const file = version.files.find(f => f.primary) || version.files[0];
  const url = new URL(file.url);
  if (url.hostname !== 'cdn.modrinth.com' || !file.filename.endsWith('.jar') || path.basename(file.filename) !== file.filename) throw new Error('Datei nicht erlaubt: ' + file.filename);
  const data = Buffer.from(await (await get(file.url)).arrayBuffer());
  if (crypto.createHash('sha1').update(data).digest('hex') !== file.hashes.sha1) throw new Error('Prüfsumme falsch: ' + file.filename);
  const mods = path.join(dirOf(inst), 'mods');
  fs.mkdirSync(mods, { recursive: true });
  fs.writeFileSync(inside(mods, file.filename), data);
  const meta = readJson(metaFile(inst), {});
  meta[`${project.id}|mods`] = { title: project.title, description: project.description, icon: project.icon_url, author: '', id: project.id, file: file.filename, dir: 'mods', versionId: version.id };
  fs.writeFileSync(metaFile(inst), JSON.stringify(meta));
  done.push(file.filename);
  for (const dep of version.dependencies || []) {
    if (dep.dependency_type === 'required' && (dep.project_id || dep.version_id)) await installProject(inst, dep.project_id, dep.version_id, seen, done);
  }
};

const str = description => ({ type: 'string', description });
const instanceArg = str('ID oder Name des Modpacks');
const tool = (description, properties, run) => ({ description, properties, run });

const tools = {
  list_instances: tool('Alle SaphirMod-Modpacks auflisten', {}, () =>
    instances().map(i => ({ id: i.id, name: i.name, mc: i.mc, loader: i.loader, ram: i.ram, lastPlayed: i.lastPlayed ? new Date(i.lastPlayed).toISOString() : null, mods: modFiles(i).length }))),

  list_mods: tool('Mods eines Modpacks auflisten', { instance: instanceArg }, ({ instance }) => {
    const inst = find(instance);
    const meta = Object.values(readJson(metaFile(inst), {}));
    return modFiles(inst).map(file => ({ file, title: (meta.find(m => m.file === file) || {}).title, enabled: !file.endsWith('.disabled') }));
  }),

  set_mod_enabled: tool('Mod aktivieren oder deaktivieren', { instance: instanceArg, file: str('Dateiname aus list_mods'), enabled: { type: 'boolean' } }, ({ instance, file, enabled }) => {
    const inst = find(instance);
    if (!modFiles(inst).includes(file)) throw new Error('Mod nicht gefunden: ' + file);
    const next = file.replace(/\.disabled$/i, '') + (enabled ? '' : '.disabled');
    if (next === file) return { file };
    const mods = path.join(dirOf(inst), 'mods');
    fs.renameSync(inside(mods, file), inside(mods, next));
    const meta = readJson(metaFile(inst), {});
    for (const m of Object.values(meta)) if (m.file === file && (m.dir || 'mods') === 'mods') m.file = next;
    fs.writeFileSync(metaFile(inst), JSON.stringify(meta));
    return { file: next };
  }),

  search_mods: tool('Passende Mods für ein Modpack auf Modrinth suchen', { instance: instanceArg, query: str('Suchbegriff') }, async ({ instance, query }) => {
    const inst = find(instance);
    if (inst.loader === 'vanilla') throw new Error('Vanilla-Modpacks unterstützen keine Mods');
    const facets = [['project_type:mod'], [`versions:${inst.mc}`], loadersFor(inst).map(l => `categories:${l}`)];
    const res = await getJson(`${API}/search?${new URLSearchParams({ query, limit: '10', facets: JSON.stringify(facets) })}`);
    return res.hits.map(h => ({ projectId: h.project_id, title: h.title, description: h.description, downloads: h.downloads }));
  }),

  install_mod: tool('Mod samt Pflicht-Abhängigkeiten von Modrinth installieren', { instance: instanceArg, projectId: str('Modrinth projectId oder Slug') }, async ({ instance, projectId }) => {
    const inst = find(instance);
    if (inst.loader === 'vanilla') throw new Error('Vanilla-Modpacks unterstützen keine Mods');
    const done = [];
    await installProject(inst, projectId, null, new Set(), done);
    return { installed: done };
  }),

  read_log: tool('Letztes Spiel-Log oder letzten Crash-Report lesen', { instance: instanceArg, crash: { type: 'boolean' } }, ({ instance, crash }) => {
    const inst = find(instance);
    const dir = path.join(dirOf(inst), crash ? 'crash-reports' : 'logs');
    const names = listDir(dir).filter(f => (crash ? f.endsWith('.txt') : f === 'latest.log'));
    if (!names.length) return 'Keine Datei vorhanden';
    const newest = names.map(f => path.join(dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    const text = fs.readFileSync(newest, 'utf8').replace(/(--accessToken[\s,]+)[^\s,\]]+/g, '$1***');
    return crash ? text.slice(0, 30000) : text.slice(-30000);
  }),

  launch_instance: tool('Modpack in SaphirMod starten', { instance: instanceArg }, ({ instance }) => {
    const inst = find(instance);
    const exe = process.env.SAPHIRMOD_EXE;
    if (!exe || !fs.existsSync(exe)) throw new Error('SaphirMod nicht gefunden. Im Launcher unter Einstellungen > KI (MCP) neu verbinden.');
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const args = [...(process.env.SAPHIRMOD_APP ? [process.env.SAPHIRMOD_APP] : []), `--launch=${inst.id}`];
    return new Promise((resolve, reject) => {
      const child = spawn(exe, args, { detached: true, stdio: 'ignore', env });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve(`Startbefehl gesendet: ${inst.name}`);
      });
    });
  })
};

const send = msg => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');

const handle = async ({ id, method, params }) => {
  if (id === undefined) return;
  if (method === 'initialize') return send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'saphirmod', version: '1.0.0' } } });
  if (method === 'ping') return send({ id, result: {} });
  if (method === 'tools/list') {
    return send({ id, result: { tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: { type: 'object', properties: t.properties, required: Object.keys(t.properties).filter(k => k !== 'crash') } })) } });
  }
  if (method === 'tools/call') {
    try {
      if (!Object.hasOwn(tools, params.name)) throw new Error('Unbekanntes Tool');
      const out = await tools[params.name].run(params.arguments || {});
      return send({ id, result: { content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 2) }] } });
    } catch (e) {
      return send({ id, result: { content: [{ type: 'text', text: e.message }], isError: true } });
    }
  }
  send({ id, error: { code: -32601, message: 'Method not found' } });
};

require('readline').createInterface({ input: process.stdin }).on('line', line => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  handle(msg);
});

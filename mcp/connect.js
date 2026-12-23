const fs = require('fs');
const path = require('path');
const os = require('os');

const NAME = 'saphirmod';

module.exports = app => {
  const home = () => os.homedir();
  const appData = () => app.getPath('appData');

  const entry = () => ({
    command: process.execPath,
    args: [path.join(__dirname, 'server.js').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked')],
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      SAPHIRMOD_DATA: app.getPath('userData'),
      SAPHIRMOD_EXE: process.execPath,
      ...(app.isPackaged ? {} : { SAPHIRMOD_APP: app.getAppPath() })
    }
  });

  const exists = p => fs.existsSync(p);
  const text = file => (exists(file) ? fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : '');

  const readJson = file => {
    const raw = text(file).trim();
    if (!raw) return {};
    try { return JSON.parse(raw); } catch { throw new Error('Konfiguration ist kein reines JSON und wurde nicht verändert: ' + file); }
  };

  const save = (file, content) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (exists(file)) fs.copyFileSync(file, file + '.bak');
    fs.writeFileSync(file, content);
  };

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // JSON-Konfigurationen: key(config) liefert den Pfad bis zur Serverliste
  const jsonClient = (files, key, make) => {
    const get = config => key(config).reduce((o, k) => (o || {})[k], config);
    return {
      files,
      read: file => {
        const config = readJson(file);
        const have = (get(config) || {})[NAME];
        return have === undefined ? 'none' : same(have, make(entry(), config)) ? 'connected' : 'outdated';
      },
      plan: (file, on) => {
        const config = readJson(file);
        if (!on && !(get(config) || {})[NAME]) return null;
        let node = config;
        for (const k of key(config)) node = node[k] = node[k] || {};
        if (on) node[NAME] = make(entry(), config);
        else delete node[NAME];
        return JSON.stringify(config, null, 2);
      }
    };
  };

  const standard = files => jsonClient(files, () => ['mcpServers'], e => e);

  // Codex-Konfiguration (TOML), wird auch von der ChatGPT Desktop-App gelesen
  const tomlBlock = () => {
    const e = entry();
    const s = JSON.stringify;
    return [
      `[mcp_servers.${NAME}]`,
      `command = ${s(e.command)}`,
      `args = [${e.args.map(a => s(a)).join(', ')}]`,
      '',
      `[mcp_servers.${NAME}.env]`,
      ...Object.entries(e.env).map(([k, v]) => `${k} = ${s(v)}`)
    ].join('\n');
  };

  const tomlSplit = raw => {
    const own = [], rest = [];
    let mine = false;
    for (const line of raw.split(/\r?\n/)) {
      if (/^\s*\[/.test(line)) mine = /^\s*\[\s*mcp_servers\s*\.\s*(saphirmod|"saphirmod"|'saphirmod')\s*(\.[^\]]*)?\]\s*(#.*)?$/.test(line);
      (mine ? own : rest).push(line);
    }
    return { own: own.join('\n').trim(), rest: rest.join('\n').trimEnd() };
  };

  const tomlClient = files => ({
    files,
    read: file => {
      const { own } = tomlSplit(text(file));
      return !own ? 'none' : own === tomlBlock() ? 'connected' : 'outdated';
    },
    plan: (file, on) => {
      const { own, rest } = tomlSplit(text(file));
      if (!on && !own) return null;
      return [rest, on ? tomlBlock() : ''].filter(Boolean).join('\n\n') + '\n';
    }
  });

  const claudeDirs = () => {
    const list = [path.join(appData(), 'Claude')];
    const packages = process.platform === 'win32' && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Packages') : '';
    if (packages && exists(packages)) {
      for (const name of fs.readdirSync(packages)) {
        if (/^(Claude|AnthropicPBC\.Claude)_/i.test(name)) list.push(path.join(packages, name, 'LocalCache', 'Roaming', 'Claude'));
      }
    }
    return list.filter(exists);
  };

  // Jede Funktion liefert [] wenn das Programm nicht installiert ist
  const inDir = (dir, file) => () => (exists(dir()) ? [path.join(dir(), file)] : []);

  const codexDir = () => process.env.CODEX_HOME || path.join(home(), '.codex');
  const opencodeDir = () => path.join(process.env.XDG_CONFIG_HOME || path.join(home(), '.config'), 'opencode');
  const opencodeFiles = () => {
    const dir = opencodeDir();
    if (!exists(dir)) return [];
    const found = ['opencode.json', 'opencode.jsonc'].map(f => path.join(dir, f)).filter(exists);
    return [found[found.length - 1] || path.join(dir, 'opencode.json')];
  };
  const antigravityFiles = () => {
    const gemini = path.join(home(), '.gemini');
    const installed = ['config', 'antigravity', 'antigravity-cli', 'antigravity-ide'].some(d => exists(path.join(gemini, d)));
    return installed ? [path.join(gemini, 'config', 'mcp_config.json')] : [];
  };

  // OpenCode: V1-Format (auch von V2 gelesen), V2 nur wenn die Datei es schon nutzt
  const isV2 = c => Boolean(c.mcp && c.mcp.servers);
  const opencode = jsonClient(
    opencodeFiles,
    c => (isV2(c) ? ['mcp', 'servers'] : ['mcp']),
    (e, c) => ({ type: 'local', command: [e.command, ...e.args], environment: e.env, ...(isV2(c) ? {} : { enabled: true }) })
  );

  const clients = [
    { id: 'claude', name: 'Claude Desktop', ...standard(() => claudeDirs().map(d => path.join(d, 'claude_desktop_config.json'))) },
    { id: 'chatgpt', name: 'ChatGPT Desktop / Codex', ...tomlClient(inDir(codexDir, 'config.toml')) },
    { id: 'opencode', name: 'OpenCode', ...opencode },
    { id: 'antigravity', name: 'Google Antigravity', ...standard(antigravityFiles) },
    { id: 'gemini', name: 'Gemini CLI', ...standard(() => {
      const file = path.join(home(), '.gemini', 'settings.json');
      return exists(file) ? [file] : [];
    }) },
    { id: 'cursor', name: 'Cursor', ...standard(inDir(() => path.join(home(), '.cursor'), 'mcp.json')) },
    { id: 'vscode', name: 'VS Code (Copilot)', ...jsonClient(inDir(() => path.join(appData(), 'Code', 'User'), 'mcp.json'), () => ['servers'], e => ({ type: 'stdio', ...e })) },
    { id: 'lmstudio', name: 'LM Studio', ...standard(inDir(() => path.join(home(), '.lmstudio'), 'mcp.json')) }
  ];

  const stateOf = client => {
    const files = client.files();
    if (!files.length) return 'missing';
    const have = files.map(f => {
      try { return client.read(f); } catch { return 'none'; }
    });
    if (have.every(h => h === 'connected')) return 'connected';
    return have.some(h => h !== 'none') ? 'outdated' : 'none';
  };

  const status = () => clients.map(c => ({ id: c.id, name: c.name, status: stateOf(c) }));

  const change = (id, on) => {
    const client = clients.find(c => c.id === id);
    if (!client) throw new Error('Unbekanntes Programm');
    const files = client.files();
    if (!files.length) throw new Error('Programm nicht gefunden');
    // erst alle Dateien prüfen, dann schreiben
    const plans = files.map(f => [f, client.plan(f, on)]);
    for (const [file, content] of plans) if (content !== null) save(file, content);
    return status();
  };

  // Für alle anderen MCP-fähigen Programme zum selbst Einfügen
  const snippet = () => JSON.stringify({ mcpServers: { [NAME]: entry() } }, null, 2);

  return { status, connect: id => change(id, true), disconnect: id => change(id, false), snippet };
};

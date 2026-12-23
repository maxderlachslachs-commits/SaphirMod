/* Sanfte UI-Sounds (WebAudio-Synth, keine Audiodateien) + Ripple + Karten-Spotlight */
const sfx = (() => {
  let ctx = null, master = null, wet = null, hallIn = null;
  const last = {};

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.12;
    master = ctx.createGain();
    master.connect(comp);
    comp.connect(ctx.destination);
    /* dezenter Raumklang: Delay mit Feedback + Tiefpass */
    const d = ctx.createDelay(), fb = ctx.createGain(), lp = ctx.createBiquadFilter();
    d.delayTime.value = 0.06;
    fb.gain.value = 0.28;
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    wet = ctx.createGain();
    wet.gain.value = 0.22;
    wet.connect(d);
    d.connect(lp);
    lp.connect(fb);
    fb.connect(d);
    lp.connect(master);
    /* V4: kurzer, heller Glas-Hall (erzeugter Impuls, ~0,9 s, nach hinten abfallend, Tiefen weggefiltert) */
    const len = Math.floor(ctx.sampleRate * 0.9), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    const cv = ctx.createConvolver(), hp = ctx.createBiquadFilter(), hg = ctx.createGain();
    cv.buffer = ir;
    hp.type = 'highpass';
    hp.frequency.value = 700;
    hg.gain.value = 0.42;
    hallIn = ctx.createGain();
    hallIn.connect(hp);
    hp.connect(cv);
    cv.connect(hg);
    hg.connect(master);
    return ctx;
  }

  let noiseBuf = null;
  /* Gefiltertes Rauschen für weiche „Tap“-Transienten (Soundpaket V2) */
  function noise({ t = 0.03, g = 0.1, at = 0, f = 2400, q = 1.2, type = 'bandpass', to, wet: w = 0, hall = 0, a = 0.002 }) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t0 = ctx.currentTime + at + 0.005;
    const src = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), v = ctx.createGain();
    src.buffer = noiseBuf;
    fl.type = type;
    fl.Q.value = q;
    fl.frequency.setValueAtTime(f, t0);
    if (to) fl.frequency.exponentialRampToValueAtTime(to, t0 + t);
    v.gain.setValueAtTime(0.0001, t0);
    v.gain.exponentialRampToValueAtTime(g, t0 + a);
    v.gain.exponentialRampToValueAtTime(0.0001, t0 + t);
    src.connect(fl);
    fl.connect(v);
    v.connect(master);
    if (w) v.connect(wet);
    if (hall) v.connect(hallIn);
    src.start(t0, Math.random() * 0.4);
    src.stop(t0 + t + 0.03);
  }

  function tone({ f, to, t = 0.12, g = 0.2, type = 'sine', at = 0, a = 0.008, lp = 4200, dry = false, hall = 0 }) {
    const t0 = ctx.currentTime + at + 0.005;
    const o = ctx.createOscillator(), v = ctx.createGain(), fl = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.setValueAtTime(f, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + t);
    fl.type = 'lowpass';
    fl.frequency.value = lp;
    v.gain.setValueAtTime(0.0001, t0);
    v.gain.exponentialRampToValueAtTime(g, t0 + a);
    v.gain.exponentialRampToValueAtTime(0.0001, t0 + t);
    o.connect(fl);
    fl.connect(v);
    v.connect(master);
    if (!dry) v.connect(wet);
    if (hall) v.connect(hallIn);
    o.start(t0);
    o.stop(t0 + t + 0.05);
  }

  const P = {
    click: () => { tone({ f: 760, to: 560, t: 0.075 }); tone({ f: 1520, to: 1100, t: 0.05, g: 0.06 }); },
    nav: () => tone({ f: 520, to: 700, t: 0.1 }),
    tab: () => tone({ f: 640, to: 760, t: 0.07, g: 0.16 }),
    on: () => { tone({ f: 600, t: 0.09, g: 0.18 }); tone({ f: 900, t: 0.14, g: 0.18, at: 0.055 }); },
    off: () => { tone({ f: 820, t: 0.09, g: 0.16 }); tone({ f: 560, t: 0.14, g: 0.16, at: 0.055 }); },
    menu: () => tone({ f: 380, to: 540, t: 0.1, g: 0.16 }),
    open: () => { tone({ f: 420, to: 640, t: 0.16, g: 0.18 }); tone({ f: 900, to: 1100, t: 0.14, g: 0.07, at: 0.03 }); },
    close: () => tone({ f: 560, to: 340, t: 0.12, g: 0.15 }),
    ok: () => [659, 831, 988].forEach((f, i) => { tone({ f, t: 0.34, g: 0.15, at: i * 0.07 }); tone({ f: f * 2, t: 0.2, g: 0.04, at: i * 0.07, type: 'triangle' }); }),
    err: () => { tone({ f: 240, to: 190, t: 0.2, g: 0.2, type: 'triangle', lp: 1200 }); tone({ f: 240, to: 170, t: 0.26, g: 0.18, type: 'triangle', lp: 1200, at: 0.11 }); },
    info: () => tone({ f: 700, to: 760, t: 0.12, g: 0.14 }),
    play: () => { tone({ f: 330, to: 660, t: 0.4 }); tone({ f: 495, to: 990, t: 0.4, g: 0.12, at: 0.04 }); tone({ f: 1318, t: 0.3, g: 0.08, at: 0.22 }); },
    fav: () => { tone({ f: 1047, t: 0.14, g: 0.16 }); tone({ f: 1568, t: 0.24, g: 0.14, at: 0.06 }); },
    del: () => tone({ f: 200, to: 80, t: 0.22, g: 0.28 }),
    tick: v => tone({ f: 700 + (v || 0) * 700, t: 0.035, g: 0.12, a: 0.003 })
  };

  /* Soundpaket V2: kurz, trocken und hell – leise Taps + Marimba-artige Plucks statt Synth-Glides */
  const pl = (f, o = {}) => {
    tone({ f, t: o.t || 0.16, g: o.g || 0.13, at: o.at || 0, a: 0.002, lp: o.lp || 6000, dry: !o.wet });
    tone({ f: f * 4, t: (o.t || 0.16) * 0.28, g: (o.g || 0.13) * 0.22, at: o.at || 0, a: 0.001, lp: 9000, dry: true });
  };
  const P2 = {
    click: () => { noise({ t: 0.018, g: 0.09, f: 3200, q: 0.9 }); tone({ f: 1250, to: 950, t: 0.03, g: 0.05, a: 0.001, dry: true }); },
    nav: () => { noise({ t: 0.02, g: 0.06, f: 2600 }); pl(880, { t: 0.12, g: 0.1 }); },
    tab: () => { noise({ t: 0.016, g: 0.07, f: 3600, q: 1.4 }); tone({ f: 1046, t: 0.045, g: 0.07, a: 0.001, dry: true }); },
    on: () => { pl(784, { t: 0.08, g: 0.1 }); pl(1175, { t: 0.12, g: 0.11, at: 0.045 }); },
    off: () => { pl(1175, { t: 0.08, g: 0.09 }); pl(784, { t: 0.12, g: 0.09, at: 0.045 }); },
    menu: () => { noise({ t: 0.07, g: 0.045, f: 700, to: 2600, type: 'lowpass', q: 0.7 }); pl(660, { t: 0.09, g: 0.07, at: 0.012 }); },
    open: () => { noise({ t: 0.1, g: 0.04, f: 900, to: 3200, type: 'lowpass', q: 0.6 }); pl(523, { t: 0.2, g: 0.08, at: 0.01 }); pl(784, { t: 0.22, g: 0.07, at: 0.04 }); },
    close: () => { noise({ t: 0.08, g: 0.035, f: 2600, to: 700, type: 'lowpass', q: 0.6 }); pl(784, { t: 0.1, g: 0.07 }); pl(523, { t: 0.14, g: 0.07, at: 0.04 }); },
    ok: () => [1047, 1319, 1568].forEach((f, i) => pl(f, { t: 0.3, g: 0.1, at: i * 0.06, wet: true })),
    err: () => { tone({ f: 330, t: 0.18, g: 0.14, type: 'triangle', lp: 900, a: 0.002, dry: true }); tone({ f: 262, t: 0.26, g: 0.14, type: 'triangle', lp: 900, a: 0.002, at: 0.1, dry: true }); },
    info: () => pl(988, { t: 0.18, g: 0.09 }),
    play: () => { [523, 659, 784, 1047].forEach((f, i) => pl(f, { t: 0.32, g: 0.1, at: i * 0.05, wet: true })); noise({ t: 0.3, g: 0.025, f: 6000, type: 'highpass', q: 0.5, at: 0.15, wet: 1 }); },
    fav: () => { pl(1319, { t: 0.16, g: 0.09 }); pl(1976, { t: 0.26, g: 0.08, at: 0.05, wet: true }); },
    del: () => { tone({ f: 150, to: 70, t: 0.16, g: 0.24, a: 0.002, dry: true }); noise({ t: 0.06, g: 0.05, f: 500, type: 'lowpass', q: 0.7 }); },
    tick: v => noise({ t: 0.012, g: 0.07, f: 1500 + (v || 0) * 2500, q: 2.5 })
  };

  /* Soundpaket V3 „Pixel“: weiche 8-Bit-Blips (gefilterte Rechteck-/Pulswellen) und kurze Arpeggios –
     passend zum Pixel-Look von V3, aber deutlich leiser und runder als klassische Chiptune-Sounds */
  const px = (f, o = {}) => tone({ f, to: o.to, t: o.t || 0.07, g: o.g || 0.07, at: o.at || 0, a: 0.002, type: o.type || 'square', lp: o.lp || 2400, dry: !o.wet });
  const arp = (fs, o = {}) => fs.forEach((f, i) => px(f, { ...o, at: (o.at || 0) + i * (o.step || 0.045) }));
  const P3 = {
    click: () => { px(1320, { t: 0.028, g: 0.05, lp: 3000 }); noise({ t: 0.01, g: 0.04, f: 4200, q: 1.6 }); },
    nav: () => arp([660, 990], { t: 0.06, g: 0.055, step: 0.04 }),
    tab: () => px(880, { to: 990, t: 0.045, g: 0.055 }),
    on: () => arp([523, 784], { t: 0.07, g: 0.06, step: 0.05 }),
    off: () => arp([784, 523], { t: 0.07, g: 0.055, step: 0.05 }),
    menu: () => px(587, { to: 880, t: 0.07, g: 0.05, type: 'triangle', lp: 3200 }),
    open: () => { arp([523, 659, 784], { t: 0.07, g: 0.05, step: 0.035 }); px(1568, { t: 0.09, g: 0.025, at: 0.11, type: 'triangle', lp: 5000, wet: true }); },
    close: () => arp([784, 587, 440], { t: 0.06, g: 0.045, step: 0.032 }),
    ok: () => { arp([523, 659, 784, 1047], { t: 0.1, g: 0.055, step: 0.06, wet: true }); px(2093, { t: 0.18, g: 0.02, at: 0.24, type: 'triangle', lp: 6000, wet: true }); },
    err: () => { px(220, { to: 196, t: 0.12, g: 0.07, lp: 1100 }); px(185, { to: 147, t: 0.18, g: 0.07, lp: 1000, at: 0.12 }); },
    info: () => arp([880, 1175], { t: 0.07, g: 0.045, step: 0.05, type: 'triangle', lp: 4000 }),
    play: () => { arp([392, 523, 659, 784, 1047], { t: 0.11, g: 0.055, step: 0.055, wet: true }); noise({ t: 0.25, g: 0.018, f: 7000, type: 'highpass', q: 0.4, at: 0.25, wet: 1 }); },
    fav: () => { arp([1047, 1319, 1568], { t: 0.07, g: 0.045, step: 0.04, type: 'triangle', lp: 5000 }); px(2093, { t: 0.14, g: 0.02, at: 0.12, type: 'triangle', lp: 7000, wet: true }); },
    del: () => { px(330, { to: 110, t: 0.16, g: 0.08, lp: 900 }); noise({ t: 0.05, g: 0.04, f: 600, type: 'lowpass', q: 0.7 }); },
    tick: v => px(600 + (v || 0) * 900, { t: 0.02, g: 0.04, lp: 3200 })
  };


  /* Soundpaket V4 „Glass“ (passend zu Liquid Glass) – nach den Kategorien des UI-Sound-Design-Skills:
     Click = gefilterter Rauschimpuls (30–100 ms) · Toggle = auf-/absteigender Pitch · Hover = fast unhörbar ·
     Success = aufsteigende große Terz · Error = absteigend, leicht rau · Notification = glockenartig (FM, unharmonisch) ·
     Whoosh = gefilterter Rausch-Sweep · Pop = Sinus mit Pitch-Drop.
     „Professionell/warm“ = Sinus/Dreieck, kurz, leise; „gläsern“ = unharmonische Obertöne (×2,76 / ×5,4) mit schnellem Abklang */
  const tink = (f, o = {}) => {
    const t = o.t || 0.22, g = o.g || 0.1, at = o.at || 0, h = o.hall == null ? 0.55 : o.hall;
    tone({ f, t, g, at, a: 0.0015, lp: 9000, dry: true, hall: h });
    tone({ f: f * 2.76, t: t * 0.42, g: g * 0.34, at, a: 0.001, lp: 11000, dry: true, hall: h * 0.6 });
    tone({ f: f * 5.4, t: t * 0.2, g: g * 0.1, at, a: 0.001, lp: 12000, dry: true });
  };
  const pop = (f, to, o = {}) => tone({ f, to, t: o.t || 0.05, g: o.g || 0.12, at: o.at || 0, a: 0.002, lp: 3600, dry: true, hall: o.hall || 0 });
  const whoosh = (o = {}) => noise({ t: o.t || 0.11, g: o.g || 0.035, at: o.at || 0, f: o.f || 500, to: o.to || 3200, type: 'bandpass', q: 0.8, a: o.a || 0.02, hall: o.hall == null ? 0.4 : o.hall });
  const P4 = {
    click: () => { noise({ t: 0.014, g: 0.07, f: 4200, q: 1.1 }); pop(1500, 880, { t: 0.045, g: 0.09 }); },
    hover: () => { noise({ t: 0.012, g: 0.02, f: 5200, q: 1.4 }); tink(3136, { t: 0.05, g: 0.014, hall: 0.2 }); },
    nav: () => { whoosh({ t: 0.09, g: 0.028, f: 700, to: 2800 }); tink(1318, { t: 0.18, g: 0.07, at: 0.012 }); },
    tab: () => { noise({ t: 0.012, g: 0.05, f: 4800, q: 1.4 }); tink(1760, { t: 0.1, g: 0.06, hall: 0.3 }); },
    on: () => { pop(740, 990, { t: 0.07, g: 0.1 }); tink(1480, { t: 0.14, g: 0.07, at: 0.05 }); },
    off: () => { pop(990, 700, { t: 0.07, g: 0.09 }); tink(1108, { t: 0.12, g: 0.055, at: 0.045, hall: 0.3 }); },
    menu: () => { whoosh({ t: 0.08, g: 0.026, f: 600, to: 2400 }); pop(640, 820, { t: 0.06, g: 0.06, at: 0.01 }); },
    open: () => { whoosh({ t: 0.16, g: 0.034, f: 400, to: 3600, a: 0.04 }); tink(1046, { t: 0.3, g: 0.07, at: 0.03 }); tink(1568, { t: 0.34, g: 0.06, at: 0.075 }); },
    close: () => { whoosh({ t: 0.13, g: 0.028, f: 3400, to: 450, a: 0.015 }); tink(1568, { t: 0.14, g: 0.055 }); tink(1046, { t: 0.2, g: 0.055, at: 0.045, hall: 0.3 }); },
    ok: () => [1046, 1318, 1568].forEach((f, i) => tink(f, { t: 0.42, g: 0.085, at: i * 0.075, hall: 0.7 })),
    err: () => { tone({ f: 311, to: 262, t: 0.16, g: 0.12, type: 'triangle', lp: 1100, a: 0.003, dry: true }); tone({ f: 233, to: 196, t: 0.24, g: 0.12, type: 'triangle', lp: 1000, a: 0.003, at: 0.11, dry: true }); noise({ t: 0.05, g: 0.03, f: 900, type: 'lowpass', q: 0.7 }); },
    info: () => { tink(1175, { t: 0.46, g: 0.08, hall: 0.8 }); tink(1760, { t: 0.3, g: 0.05, at: 0.09, hall: 0.8 }); },
    play: () => { whoosh({ t: 0.34, g: 0.04, f: 300, to: 5200, a: 0.12, hall: 0.6 }); [523, 659, 784, 1046, 1318].forEach((f, i) => tink(f, { t: 0.45, g: 0.07, at: 0.05 + i * 0.055, hall: 0.75 })); },
    fav: () => { tink(2093, { t: 0.18, g: 0.07 }); tink(3136, { t: 0.3, g: 0.06, at: 0.055, hall: 0.8 }); },
    del: () => { pop(420, 110, { t: 0.16, g: 0.16 }); noise({ t: 0.07, g: 0.04, f: 500, type: 'lowpass', q: 0.7 }); },
    tick: v => { noise({ t: 0.01, g: 0.05, f: 2600 + (v || 0) * 3200, q: 2.2 }); tink(1800 + (v || 0) * 1800, { t: 0.04, g: 0.02, hall: 0 }); }
  };

  return function sfx(name, arg) {
    try {
      const sp = sfxPack();
      const pack = sp === 'v4' ? P4 : sp === 'v3' ? P3 : sp === 'v2' ? P2 : P;
      if (CFG.sound === false || !(CFG.soundVol > 0) || !pack[name]) return;
      const now = performance.now();
      if (last[name] && now - last[name] < (name === 'tick' ? 60 : name === 'hover' ? 70 : 45)) return;
      last[name] = now;
      if (!init()) return;
      master.gain.value = Math.pow(CFG.soundVol / 100, 1.6);
      pack[name](arg);
    } catch {}
  };
})();

function sfxKind(e) {
  const el = e.target.closest('button,a,.card,.scard,.row-i .clk,[data-open],[data-go],.sw');
  if (!el || el.disabled || el.closest('.switch,.chk')) return null;
  if (el.matches('[data-play]')) return 'play';
  if (el.matches('[data-detail]')) return 'open';
  if (el.matches('[data-pdback]')) return 'close';
  if (el.matches('[data-pdtab],[data-pdvfit]')) return 'tab';
  if (el.matches('[data-fav]')) return 'fav';
  if (el.matches('.nav,[data-go],.card,[data-open]')) return 'nav';
  if (el.matches('[data-itab],.seg button,[data-dtype],[data-ikind],[data-lf]')) return 'tab';
  return 'click';
}

document.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const k = sfxKind(e);
  if (k) sfx(k);
  /* Ripple */
  if (CFG.anim === false) return;
  const el = e.target.closest('.chip,.act,.fab,.launch,.launch-dd,.seg button,.mi');
  if (!el || el.disabled) return;
  const r = el.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2;
  const rip = document.createElement('span');
  rip.className = 'rip';
  rip.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
  el.appendChild(rip);
  rip.addEventListener('animationend', () => rip.remove());
  setTimeout(() => rip.remove(), 900);
}, true);

let hovEl = null;
document.addEventListener('pointerover', e => {
  if (sfxPack() !== 'v4' || CFG.hoverSound === false || e.pointerType === 'touch') return;
  if (!(e.movementX || e.movementY)) return;
  const el = e.target.closest && e.target.closest('.tn,.hbtn,.chip,.act,.seg button,.mi,.card,.pcard,.row-i,.uicard,.pill2,.bigplay');
  if (!el || el === hovEl || el.disabled || el.closest('.hide')) return;
  hovEl = el;
  sfx('hover');
}, true);
document.addEventListener('pointerout', e => {
  if (hovEl && !hovEl.contains(e.relatedTarget)) hovEl = null;
}, true);

document.addEventListener('change', e => {
  const i = e.target;
  if (i && i.type === 'checkbox') sfx(i.checked ? 'on' : 'off');
}, true);

document.addEventListener('input', e => {
  const i = e.target;
  if (!i || i.type !== 'range') return;
  if (i.dataset.set === 'soundVol') CFG.soundVol = +i.value;
  sfx('tick', (i.value - i.min) / ((i.max - i.min) || 1));
}, true);

/* Spotlight, das der Maus auf Karten/Zeilen folgt */
let spotRaf = 0;
document.addEventListener('pointermove', e => {
  if (spotRaf) return;
  const x = e.clientX, y = e.clientY, tg = e.target;
  spotRaf = requestAnimationFrame(() => {
    spotRaf = 0;
    const c = tg.closest && tg.closest('.card,.row-i');
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', x - r.left + 'px');
    c.style.setProperty('--my', y - r.top + 'px');
  });
}, { passive: true });

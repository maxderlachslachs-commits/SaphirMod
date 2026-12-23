/* Schriftwahl. „Standard“ lässt jedem Design seine eigene Schrift */
const FONTS = [
  ['auto', 'Standard', ''],
  ['rajdhani', 'Rajdhani', 'Rajdhani'],
  ['space', 'Space Grotesk', '"Space Grotesk"'],
  ['pixel', 'Pixelify Sans', '"Pixelify Sans"'],
  ['segoe', 'Segoe UI', '"Segoe UI"'],
  ['minecraft', 'Minecraft', '"SM Minecraft","Pixelify Sans"'], // Ersatz für Umlaute und Sonderzeichen
  ['burbank', 'Burbank', '"SM Burbank"']
];
function setFont(id) {
  const f = FONTS.find(x => x[0] === id) || FONTS[0];
  const h = document.documentElement;
  h.classList.toggle('userfont', !!f[2]);
  h.style.setProperty('--uf', f[2] + ',"Segoe UI",sans-serif');
  localStorage.setItem('font', f[0]);
}
setFont(localStorage.getItem('font'));
api.getSettings().then(s => s && s.font && setFont(s.font));
document.addEventListener('click', e => {
  const b = e.target.closest('[data-font]');
  if (!b) return;
  setFont(b.dataset.font);
  api.setSettings({ font: b.dataset.font });
  b.parentElement.querySelectorAll('[data-font]').forEach(x => x.classList.toggle('on', x === b));
});

/* ───────── Account-Switcher („Du spielst als“) ───────── */
let accPop = null;

const ACC_ICON = {
  chev: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
};

/* Nach Login, Wechsel oder Entfernen alles neu zeichnen, was am Konto hängt */
function accountChanged(name) {
  clearSkin();
  setAccount(name);
  if (inSettings()) renderSettings();
  else if (view === 'home') refreshHome();
  else if (view === 'skins') renderSkins();
}

async function accHead(canvas, skin) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  if (!skin) return;
  const img = await loadImg(skin);
  ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 32, 32);
  ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 32, 32);
}

function closeAccounts() {
  if (!accPop) return;
  accPop.remove();
  accPop = null;
  $('#acct').removeAttribute('aria-expanded');
  document.removeEventListener('pointerdown', accOutside, true);
  document.removeEventListener('keydown', accKey, true);
}
function accOutside(e) {
  if (!accPop.contains(e.target) && !e.target.closest('#acct')) closeAccounts();
}
function accKey(e) {
  if (e.key !== 'Escape') return;
  e.stopPropagation();
  closeAccounts();
  $('#acct').focus();
}

async function accountMenu() {
  if (accPop) return closeAccounts();
  closeMenu();
  const list = await api.accounts();
  if (!list.length) return login();
  if (accPop) return;
  accPop = document.createElement('div');
  accPop.className = 'accpop';
  document.body.appendChild(accPop);
  const r = $('#acct').getBoundingClientRect();
  accPop.style.top = r.bottom + 8 + 'px';
  accPop.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
  $('#acct').setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', accOutside, true);
  document.addEventListener('keydown', accKey, true);
  paintAccounts(list);
}

function paintAccounts(list, open = true, box = accPop) {
  const cur = account && list.find(a => a.active);
  box.innerHTML = `<h4>Du spielst als</h4>
    <div class="accbox">
      <button type="button" class="acchead" aria-expanded="${open}">
        <canvas width="32" height="32"></canvas>
        <span><b>${esc(cur ? cur.name : 'Kein Konto aktiv')}</b><small>Minecraft-Konto</small></span>${ACC_ICON.chev}
      </button>
      <div class="acclist"${open ? '' : ' hidden'}>
        ${list.map(a => `<div class="accrow${cur === a ? ' on' : ''}" data-id="${esc(a.id)}">
          <button type="button" class="accpick" aria-pressed="${cur === a}"><i></i><canvas width="32" height="32"></canvas><span>${esc(a.name)}</span></button>
          <button type="button" class="accdel" title="${esc(a.name)} entfernen" aria-label="${esc(a.name)} entfernen">${ACC_ICON.trash}</button>
        </div>`).join('')}
        <button type="button" class="accadd">${ACC_ICON.plus}<span>Konto hinzufügen</span></button>
      </div>
    </div>`;
  if (cur) accHead(box.querySelector('.acchead canvas'), cur.skin);
  box.querySelector('.acchead').onclick = () => paintAccounts(list, !open, box);
  box.querySelector('.accadd').onclick = () => {
    closeAccounts();
    login();
  };
  box.querySelectorAll('.accrow').forEach(row => {
    const a = list.find(x => x.id === row.dataset.id);
    accHead(row.querySelector('canvas'), a.skin);
    row.querySelector('.accpick').onclick = async () => {
      if (cur === a) return;
      closeAccounts();
      try {
        status('Wechsle zu ' + a.name);
        accountChanged(await api.accountSwitch(a.id));
        status('Angemeldet als ' + account);
      } catch {
        status('Wechsel fehlgeschlagen');
        toast(`${a.name} konnte nicht angemeldet werden. Füge das Konto erneut hinzu.`, 'error', 6000);
      }
    };
    const del = row.querySelector('.accdel');
    del.onclick = async () => {
      // Erster Klick fragt nach, zweiter Klick entfernt
      if (!del.classList.contains('sure')) {
        del.classList.add('sure');
        del.title = 'Nochmal klicken zum Entfernen';
        setTimeout(() => del.classList.remove('sure'), 3000);
        return;
      }
      closeAccounts();
      accountChanged(await api.accountRemove(a.id));
      status(a.name + ' entfernt');
      if (CFG.ui !== 'v5' && (await api.accounts()).length) accountMenu();
    };
  });
}

/* V5: fester Bereich rechts mit Konten und zuletzt gespielten Packs */
async function paintDock() {
  if (CFG.ui !== 'v5') return;
  const last = [...insts].sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0)).slice(0, 4);
  $('#dock-last').innerHTML = last.length ? '<h4>Zuletzt gespielt</h4>' + last.map(i => `<button type="button" class="dockpack" data-open="${esc(i.id)}">${tile(i, '')}<span><b>${esc(i.name)}</b><small>${esc(i.mc)}</small></span></button>`).join('') : '';
  const list = await api.accounts();
  paintAccounts(list, true, $('#dock-acc'));
}

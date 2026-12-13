// Liga Cabezones: minijuego de fútbol con los personajes de las cartas.
// Progreso propio en localStorage (no entra en la copia de seguridad de la colección).

const W = 800, H = 440, GROUND = H - 30, GOAL_H = 130, R = 44, BR = 16, FOOT = R * 1.4;
const LS = 'sampiece.liga';
const TEAM_YOU = '#3a7bd5', TEAM_CPU = '#d54a3a';
const sprites = new Map();

let ctx0 = null;   // contexto que pasa app.js: { S, islas, shell, toast, sfx, haptic, go }
let m = null;      // partido en curso
let raf = 0, last = 0;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = () => { try { return { conquistadas: [], vencidos: [], equipo: null, ...JSON.parse(localStorage.getItem(LS) || '{}') }; } catch { return { conquistadas: [], vencidos: [], equipo: null }; } };
const save = d => { try { localStorage.setItem(LS, JSON.stringify(d)); } catch { } };

function sprite(card) {
  if (!card?.miniatura) return null;
  if (!sprites.has(card.num)) { const i = new Image(); i.src = '/' + card.miniatura; sprites.set(card.num, i); }
  return sprites.get(card.num);
}
function pool(S) { return S.cards.filter(c => c.miniatura); }
function rivalOf(S, n) { const p = pool(S); return p.length ? p[(n * 5) % p.length] : null; }
function playable(S, d) {
  const map = new Map();
  S.cards.forEach(c => { if (c.miniatura && S.unlocked[c.num]) map.set(c.num, c); });
  d.vencidos.forEach(num => { const c = S.byNum.get(num); if (c?.miniatura) map.set(num, c); });
  return [...map.values()];
}
const dificultad = n => (n <= 4 ? 1 : n <= 8 ? 2 : 3);
const disponible = (n, d) => n === 1 || d.conquistadas.includes(n - 1);

// ---------- menú: equipo e islas ----------
export function viewLiga(c) {
  ctx0 = c;
  stopMatch();
  const { S, islas } = c;
  const d = load();
  const jugables = playable(S, d);

  if (!jugables.length) {
    c.shell('liga', `<div class="h"><h1 class="gold-text">Liga Cabezones</h1></div>
      <p class="lig-sub">Todavía no tienes personajes para jugar. Desbloquea alguna carta para empezar.</p>`);
    return;
  }
  const equipo = jugables.find(x => x.num === d.equipo) || jugables[0];

  const picks = jugables.map(x => `<button class="lig-pick ${x.num === equipo.num ? 'on' : ''}" data-num="${esc(x.num)}">
      <img src="/${esc(x.miniatura)}" alt=""><small>#${esc(x.num)}</small><small>${esc(x.nombre)}</small></button>`).join('');

  const isles = islas.map(is => {
    const r = rivalOf(S, is.n);
    const ok = d.conquistadas.includes(is.n);
    const av = disponible(is.n, d);
    const btn = av ? `<button class="btn small" data-isla="${is.n}">${ok ? 'Repetir' : 'Jugar'}</button>` : `<em>Bloqueada</em>`;
    return `<div class="lig-isle ${ok ? 'ok' : av ? '' : 'lock'}">
      <span class="lig-th">${r?.miniatura ? `<img src="/${esc(r.miniatura)}" alt="">` : ''}</span>
      <span class="lig-tx"><b>${is.n}. ${esc(is.nombre)}</b><small>Rival: ${esc(r?.nombre || '?')} · ${'★'.repeat(dificultad(is.n))}${ok ? ' · Conquistada' : ''}</small></span>
      ${btn}</div>`;
  }).join('');

  c.shell('liga', `<div class="h"><h1 class="gold-text">Liga Cabezones</h1></div>
    <p class="lig-sub">Gana cada isla para desbloquear a su rival como jugador. Elige a tu cabezón:</p>
    <div class="lig-picks">${picks}</div>
    <div class="lig-list">${isles}</div>`);

  document.querySelectorAll('.lig-pick').forEach(b => b.onclick = () => { d.equipo = b.dataset.num; save(d); viewLiga(c); });
  document.querySelectorAll('[data-isla]').forEach(b => b.onclick = () => startMatch(+b.dataset.isla));
}

// ---------- partido ----------
function crea(card, side) { return { card, side, x: 0, y: 0, vx: 0, vy: 0, onGround: true, jumpQ: false }; }

function resetPos() {
  m.you.x = 170; m.you.y = GROUND - FOOT; m.you.vx = m.you.vy = 0; m.you.onGround = true;
  m.cpu.x = W - 170; m.cpu.y = GROUND - FOOT; m.cpu.vx = m.cpu.vy = 0; m.cpu.onGround = true;
  m.ball = { x: W / 2, y: 120, vx: (Math.random() < .5 ? -1 : 1) * 2, vy: 0 };
}

function startMatch(n) {
  const d = load();
  const { S, islas } = ctx0;
  const jug = playable(S, d);
  const you = jug.find(x => x.num === d.equipo) || jug[0];
  const rival = rivalOf(S, n);
  if (!you || !rival) return;
  stopMatch();
  m = {
    n, rival, diff: dificultad(n),
    isla: islas.find(i => i.n === n)?.nombre || '',
    you: crea(you, 'you'), cpu: crea(rival, 'cpu'), ball: null,
    score: { tu: 0, cpu: 0 }, time: 90, gold: false,
    phase: 'play', msg: '', msgT: 0, keys: { l: false, r: false },
  };
  resetPos();
  ctx0.shell('liga', `<div class="lig-m">
    <div class="lig-hud"><span class="lig-score" id="lg-s"></span><span>${esc(m.isla)}</span><span id="lg-t"></span></div>
    <div class="lig-stage"><canvas id="lg-c" width="${W * 2}" height="${H * 2}"></canvas>
      <div class="lig-msg" id="lg-msg"></div><div class="lig-end" id="lg-end" hidden></div></div>
    <div class="lig-pad">
      <button data-k="l" aria-label="Izquierda">◀</button>
      <button data-k="j" class="jump" aria-label="Saltar">▲</button>
      <button data-k="r" aria-label="Derecha">▶</button></div>
    <div class="lig-bar"><button class="btn ghost small" id="lg-exit">Salir</button></div></div>`);

  document.querySelectorAll('.lig-pad button').forEach(b => {
    const k = b.dataset.k;
    b.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (!m) return;
      if (k === 'j') m.you.jumpQ = true; else m.keys[k] = true;
      ctx0.haptic?.('light');
    });
    const up = () => { if (m && k !== 'j') m.keys[k] = false; };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointerleave', up);
    b.addEventListener('pointercancel', up);
  });
  document.getElementById('lg-exit').onclick = () => { stopMatch(); viewLiga(ctx0); };

  last = performance.now();
  raf = requestAnimationFrame(tick);
}

function stopMatch() {
  cancelAnimationFrame(raf); raf = 0;
  m = null;
}

function tick(t) {
  if (!m) return;
  const dt = Math.min(.033, Math.max(0, (t - last) / 1000)); last = t;
  if (m.msgT > 0) { m.msgT -= dt; if (m.msgT <= 0 && m.phase === 'play') m.msg = ''; }

  if (m.phase === 'play') {
    if (!m.gold) {
      m.time -= dt;
      if (m.time <= 0) {
        m.time = 0;
        if (m.score.tu === m.score.cpu) { m.gold = true; m.msg = '¡Gol de oro!'; m.msgT = 1.6; }
        else { endMatch(); return; }
      }
    }
    fisica(dt * 60);
  } else if (m.phase === 'goal') {
    if (m.msgT <= 0) { m.phase = 'play'; m.msg = ''; resetPos(); }
  }
  if (!m) return;
  dibuja();
  hud();
  if (m.phase !== 'end') raf = requestAnimationFrame(tick);
}

function fisica(k) {
  m.you.vx = ((m.keys.r ? 1 : 0) - (m.keys.l ? 1 : 0)) * 6.2;
  ia(k);
  integra(m.you, k);
  integra(m.cpu, k);
  empuja(m.you, m.cpu);
  golpea(m.you, m.ball);
  golpea(m.cpu, m.ball);
  balon(k);
}

function integra(p, k) {
  p.x = Math.max(R, Math.min(W - R, p.x + p.vx * k));
  if (p.jumpQ && p.onGround) { p.vy = -14.5; p.onGround = false; }
  p.jumpQ = false;
  p.vy += .75 * k;
  p.y += p.vy * k;
  if (p.y >= GROUND - FOOT) { p.y = GROUND - FOOT; p.vy = 0; p.onGround = true; }
}

// La CPU ataca la portería izquierda y defiende la derecha.
function ia(k) {
  const c = m.cpu, b = m.ball, d = m.diff;
  const sp = 3 + d * 1.25;
  const tx = b.x < W * .55 ? b.x + 18 : W - 150;
  c.vx = Math.max(-sp, Math.min(sp, (tx - c.x) * .12));
  if (c.onGround && b.y < c.y - 20 && Math.abs(b.x - c.x) < 60 && Math.random() < .03 + d * .02) c.jumpQ = true;
}

function empuja(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy), min = R * 2;
  if (dist > 0 && dist < min) {
    const nx = dx / dist, ny = dy / dist, o = (min - dist) / 2;
    a.x -= nx * o; b.x += nx * o; a.y -= ny * o * .3; b.y += ny * o * .3;
  }
}

function golpea(p, b) {
  const dx = b.x - p.x, dy = b.y - p.y, dist = Math.hypot(dx, dy), min = R + BR;
  if (dist <= 0 || dist >= min) return;
  const nx = dx / dist, ny = dy / dist;
  b.x = p.x + nx * min; b.y = p.y + ny * min;
  const rvn = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
  if (rvn < 0) { b.vx -= 1.8 * rvn * nx; b.vy -= 1.8 * rvn * ny; }
  b.vx += nx * 2.2 + p.vx * .35;
  b.vy += ny * 1.6 + p.vy * .25;
  const s = Math.hypot(b.vx, b.vy);
  if (s > 21) { b.vx *= 21 / s; b.vy *= 21 / s; }
}

function balon(k) {
  const b = m.ball;
  b.vy += .42 * k;
  b.vx *= Math.pow(.993, k);
  b.x += b.vx * k;
  b.y += b.vy * k;
  if (b.y < BR) { b.y = BR; b.vy = Math.abs(b.vy) * .7; }
  if (b.y > GROUND - BR) {
    b.y = GROUND - BR; b.vy = -Math.abs(b.vy) * .72;
    b.vx *= Math.pow(.985, k);
    if (Math.abs(b.vy) < .6) b.vy = 0;
  }
  const enPorteria = b.y > GROUND - GOAL_H + BR;
  if (b.x < BR) {
    if (!enPorteria) { b.x = BR; b.vx = Math.abs(b.vx) * .7; }
    else if (b.x < 0) return gol(false);     // entra en la portería izquierda: marca la CPU
  }
  if (b.x > W - BR) {
    if (!enPorteria) { b.x = W - BR; b.vx = -Math.abs(b.vx) * .7; }
    else if (b.x > W) return gol(true);      // entra en la portería derecha: marcas tú
  }
}

function gol(tuGol) {
  if (tuGol) m.score.tu++; else m.score.cpu++;
  ctx0.sfx?.('tap');
  ctx0.haptic?.('medium');
  if (m.gold) { endMatch(); return; }
  m.phase = 'goal';
  m.msg = tuGol ? '¡GOOOL!' : 'Gol del rival';
  m.msgT = 1.4;
}

function endMatch() {
  m.phase = 'end';
  const gana = m.score.tu > m.score.cpu;
  const d = load();
  const n = m.n, rivalNum = m.rival.num, rivalNombre = m.rival.nombre;
  if (gana) {
    if (!d.conquistadas.includes(n)) d.conquistadas.push(n);
    if (!d.vencidos.includes(rivalNum)) d.vencidos.push(rivalNum);
    save(d);
    ctx0.toast?.(`¡${rivalNombre} se une a tu equipo!`, 3200);
  }
  const box = document.getElementById('lg-end');
  if (box) {
    box.hidden = false;
    box.innerHTML = `<h2 class="gold-text">${gana ? '¡Isla conquistada!' : 'Derrota'}</h2>
      <p>${m.score.tu} – ${m.score.cpu}</p>
      ${gana ? `<p>${esc(rivalNombre)} ya puedes jugarlo.</p>` : '<p>Inténtalo otra vez.</p>'}
      <div class="lig-endbtn"><button class="btn small" id="lg-again">${gana ? 'Repetir' : 'Reintentar'}</button>
      <button class="btn ghost small" id="lg-map">Mapa</button></div>`;
    document.getElementById('lg-again').onclick = () => startMatch(n);
    document.getElementById('lg-map').onclick = () => { stopMatch(); viewLiga(ctx0); };
  }
}

// ---------- dibujo ----------
function dibuja() {
  const cv = document.getElementById('lg-c');
  if (!cv) return;
  const g = cv.getContext('2d');
  g.setTransform(2, 0, 0, 2, 0, 0);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#2e9a48'); gr.addColorStop(1, '#1d6e33');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.04)';
  for (let i = 0; i < 8; i += 2) g.fillRect(i * W / 8, 0, W / 8, GROUND);
  g.fillStyle = '#14502a'; g.fillRect(0, GROUND, W, H - GROUND);
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, GROUND); g.stroke();

  // porterías
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1;
  for (const x0 of [0, W - 40]) {
    for (let x = x0; x <= x0 + 40; x += 8) { g.beginPath(); g.moveTo(x, GROUND - GOAL_H); g.lineTo(x, GROUND); g.stroke(); }
    for (let y = GROUND - GOAL_H; y <= GROUND; y += 8) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + 40, y); g.stroke(); }
  }
  g.fillStyle = '#fff';
  g.fillRect(0, GROUND - GOAL_H, 6, GOAL_H + 2); g.fillRect(0, GROUND - GOAL_H, 40, 6);
  g.fillRect(W - 6, GROUND - GOAL_H, 6, GOAL_H + 2); g.fillRect(W - 40, GROUND - GOAL_H, 40, 6);

  // balón
  const b = m.ball;
  g.beginPath(); g.arc(b.x, b.y, BR, 0, Math.PI * 2);
  g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 2; g.stroke();
  g.fillStyle = '#111'; g.beginPath(); g.arc(b.x, b.y, BR * .38, 0, Math.PI * 2); g.fill();

  pinta(m.cpu, TEAM_CPU, m.cpu.card);
  pinta(m.you, TEAM_YOU, m.you.card);
}

function pinta(p, col, card) {
  const g = document.getElementById('lg-c').getContext('2d');
  g.fillStyle = col;
  g.fillRect(p.x - R * .5, p.y + R * .55, R, FOOT - R * .55);
  g.strokeStyle = '#1a1a1a'; g.lineWidth = 5;
  g.beginPath();
  g.moveTo(p.x - 6, p.y + FOOT); g.lineTo(p.x - 10, GROUND + 4);
  g.moveTo(p.x + 6, p.y + FOOT); g.lineTo(p.x + 10, GROUND + 4);
  g.stroke();
  g.save();
  g.beginPath(); g.arc(p.x, p.y, R, 0, Math.PI * 2); g.clip();
  const im = sprite(card);
  if (im && im.complete && im.naturalWidth) {
    const iw = im.naturalWidth, ih = im.naturalHeight;
    const sh = ih * .45, sw = Math.min(iw, sh), sx = (iw - sw) / 2;
    g.drawImage(im, sx, 0, sw, sh, p.x - R, p.y - R, 2 * R, 2 * R);
  } else {
    g.fillStyle = col; g.fillRect(p.x - R, p.y - R, 2 * R, 2 * R);
    g.fillStyle = '#fff'; g.font = 'bold 28px sans-serif'; g.textAlign = 'center';
    g.fillText((card?.nombre || '?')[0], p.x, p.y + 10);
  }
  g.restore();
  g.strokeStyle = col; g.lineWidth = 4;
  g.beginPath(); g.arc(p.x, p.y, R, 0, Math.PI * 2); g.stroke();
}

function hud() {
  const s = document.getElementById('lg-s'), t = document.getElementById('lg-t'), mg = document.getElementById('lg-msg');
  if (!s || !t || !mg) return;
  const txt = `${m.score.tu} – ${m.score.cpu}`;
  if (s.textContent !== txt) s.textContent = txt;
  let tt = 'Gol de oro';
  if (!m.gold) { const sec = Math.ceil(m.time); tt = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }
  if (t.textContent !== tt) t.textContent = tt;
  if (mg.textContent !== (m.msg || '')) mg.textContent = m.msg || '';
}

// ---------- teclado (escritorio) y salida de la vista ----------
addEventListener('keydown', e => {
  if (!m) return;
  const k = e.key;
  if (['ArrowLeft', 'a', 'A'].includes(k)) m.keys.l = true;
  if (['ArrowRight', 'd', 'D'].includes(k)) m.keys.r = true;
  if ([' ', 'ArrowUp', 'w', 'W'].includes(k)) { m.you.jumpQ = true; e.preventDefault(); }
});
addEventListener('keyup', e => {
  if (!m) return;
  const k = e.key;
  if (['ArrowLeft', 'a', 'A'].includes(k)) m.keys.l = false;
  if (['ArrowRight', 'd', 'D'].includes(k)) m.keys.r = false;
});
addEventListener('hashchange', () => { if (location.hash !== '#liga') stopMatch(); });

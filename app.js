'use strict';
/* Adivíname — juego completo (un celular o varios conectados) + solo cartas.
   La palabra secreta y el número mágico nunca se incluyen en el estado que
   se comparte entre celulares: viven solo en el dispositivo anfitrión y se
   revelan al terminar la ronda. */

const CARDS = window.ADIVINAME_CARDS || [];
const PAWN_COLORS = ['#ef4444', '#eab308', '#22c55e', '#3b82f6', '#a855f7', '#f97316'];
const BOARD_LABELS = ['Inicio', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'Final'];
const LS_CARDS = 'adiviname-solo-cartas-v1';
const LS_GAME = 'adiviname-partida-v1';
const LS_SECRET = 'adiviname-secreto-v1';
const LS_ROOM = 'adiviname-sala-v1';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function shuffled(n) {
  const a = Array.from({length: n}, (_, i) => i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function show(viewId) {
  ['viewHome', 'viewCards', 'viewSetup', 'viewGame'].forEach((v) => $(v).classList.toggle('hidden', v !== viewId));
  window.scrollTo({top: 0});
}

/* ================= Solo cartas ================= */
let solo = loadSolo();
function loadSolo() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_CARDS));
    if (raw && Array.isArray(raw.order) && raw.order.length === CARDS.length) return raw;
  } catch (e) { /* empezar de cero */ }
  return {order: shuffled(CARDS.length), pos: 0};
}
function saveSolo() { localStorage.setItem(LS_CARDS, JSON.stringify(solo)); }
function cardHTML(card, opts = {}) {
  const side = (color, label, theme) => `
    <button type="button" class="card-side side-${color} ${opts.chosen === color ? 'chosen' : ''} ${opts.chosen && opts.chosen !== color ? 'dimmed' : ''}"
      ${opts.clickable ? `data-choose="${color}"` : 'disabled'}>
      <span class="side-label">${label}</span>
      <span class="side-theme">${esc(theme)}</span>
      <span class="side-logo">Adivíname 💡</span>
    </button>`;
  return side('yellow', 'Amarillo · Infantil', card.amarillo) + side('blue', 'Azul · Adulto', card.azul);
}
function renderSolo(animate) {
  const card = CARDS[solo.order[solo.pos]];
  $('soloCard').innerHTML = cardHTML(card);
  $('soloCard').classList.toggle('flip-in', !!animate);
  $('cardsCounter').textContent = `Carta ${solo.pos + 1} de ${CARDS.length} · Quedan ${CARDS.length - solo.pos - 1}`;
  $('btnPrevCard').disabled = solo.pos === 0;
  $('btnNextCard').textContent = solo.pos >= CARDS.length - 1 ? 'Barajar y seguir 🔀' : 'Siguiente carta →';
  saveSolo();
}
$('btnNextCard').addEventListener('click', () => {
  if (solo.pos >= CARDS.length - 1) { solo = {order: shuffled(CARDS.length), pos: 0}; }
  else solo.pos++;
  renderSolo(true);
});
$('btnPrevCard').addEventListener('click', () => { if (solo.pos > 0) solo.pos--; renderSolo(true); });
$('btnShuffleCards').addEventListener('click', () => { solo = {order: shuffled(CARDS.length), pos: 0}; renderSolo(true); });

/* ================= Juego completo: estado ================= */
function freshGame(players) {
  return {
    players: players.map((name, i) => ({name, color: PAWN_COLORS[i], pos: 0})),
    deck: shuffled(CARDS.length), deckPos: 0,
    thinker: 0, round: 1, phase: 'draw', // draw | choose | think | guessing | reveal | winner
    cardIndex: null, themeColor: null, themeText: null,
    timerEndsAt: null, incorrect: 0, guesser: null,
    result: null, // {guessed, guesser, answers, word, magic, moves:[{player, steps, why}]}
    winners: []
  };
}
let game = null;              // estado compartido (sin secreto)
let secret = null;            // {word, magic} solo en anfitrión / un celular
let myMagic = null;           // selección temporal en pantalla del Pensador

function saveGame() {
  if (net.role === 'guest') return;
  if (game) localStorage.setItem(LS_GAME, JSON.stringify(game));
  if (secret) localStorage.setItem(LS_SECRET, JSON.stringify(secret));
  else localStorage.removeItem(LS_SECRET);
}
function loadSavedGame() {
  try {
    const g = JSON.parse(localStorage.getItem(LS_GAME));
    if (g && Array.isArray(g.players) && g.players.length >= 3) return g;
  } catch (e) { /* sin partida */ }
  return null;
}

/* ================= Red (varios celulares con PeerJS) ================= */
const net = {role: 'solo', peer: null, conns: new Set(), hostConn: null, code: null};
function setBadge(text) {
  const b = $('connBadge');
  b.textContent = text || '';
  b.classList.toggle('hidden', !text);
}
function roomId(code) { return 'adiviname-bernardo-' + code.toLowerCase(); }
function makeCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from({length: 5}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}
function broadcast() {
  if (net.role !== 'host') return;
  const msg = {type: 'state', game};
  net.conns.forEach((c) => { try { c.send(msg); } catch (e) { /* conexión caída */ } });
}
function dispatch(action) {
  if (net.role === 'guest') {
    if (net.hostConn && net.hostConn.open) net.hostConn.send({type: 'action', action});
    else alert('Sin conexión con la sala. Revisa tu internet o vuelve a unirte con el código.');
    return;
  }
  applyAction(action);
}
function createRoom() {
  if (typeof Peer === 'undefined') { alert('No se pudo cargar la conexión entre celulares. Revisa tu internet.'); return; }
  leaveRoom(false);
  const code = makeCode();
  net.peer = new Peer(roomId(code));
  net.role = 'host'; net.code = code;
  setBadge('Creando sala…');
  net.peer.on('open', () => {
    localStorage.setItem(LS_ROOM, JSON.stringify({role: 'host', code}));
    setBadge('Sala ' + code + ' · anfitrión');
    renderRoomInfo();
  });
  net.peer.on('connection', (conn) => {
    net.conns.add(conn);
    conn.on('open', () => { conn.send({type: 'state', game}); renderRoomInfo(); });
    conn.on('data', (data) => { if (data && data.type === 'action') applyAction(data.action); });
    conn.on('close', () => { net.conns.delete(conn); renderRoomInfo(); });
    conn.on('error', () => { net.conns.delete(conn); renderRoomInfo(); });
  });
  net.peer.on('error', (err) => {
    if (err && err.type === 'unavailable-id') { createRoom(); return; }
    setBadge('Error de sala');
    alert('No se pudo crear la sala. Inténtalo de nuevo.');
  });
  renderRoomInfo();
}
function joinRoom(code) {
  code = String(code || '').trim().toUpperCase();
  if (code.length !== 5) { alert('Escribe el código de 5 letras de la sala.'); return; }
  if (typeof Peer === 'undefined') { alert('No se pudo cargar la conexión entre celulares. Revisa tu internet.'); return; }
  leaveRoom(false);
  net.peer = new Peer();
  net.role = 'guest'; net.code = code;
  setBadge('Conectando a ' + code + '…');
  net.peer.on('open', () => {
    const conn = net.peer.connect(roomId(code), {reliable: true});
    net.hostConn = conn;
    conn.on('open', () => {
      localStorage.setItem(LS_ROOM, JSON.stringify({role: 'guest', code}));
      setBadge('Sala ' + code + ' · conectado');
      renderRoomInfo();
    });
    conn.on('data', (data) => {
      if (data && data.type === 'state') {
        game = data.game;
        if (game) { show('viewGame'); renderGame(); }
        else { show('viewSetup'); }
        renderRoomInfo();
      }
    });
    conn.on('close', () => setBadge('Sala ' + code + ' · desconectado'));
    conn.on('error', () => setBadge('Sala ' + code + ' · sin conexión'));
  });
  net.peer.on('error', () => {
    setBadge('No se encontró la sala');
    alert('No se encontró la sala ' + code + '. Revisa el código y que el anfitrión tenga la página abierta.');
  });
  renderRoomInfo();
}
function leaveRoom(clearSaved = true) {
  try { if (net.peer) net.peer.destroy(); } catch (e) { /* ya cerrado */ }
  net.role = 'solo'; net.peer = null; net.conns = new Set(); net.hostConn = null; net.code = null;
  if (clearSaved) localStorage.removeItem(LS_ROOM);
  setBadge('');
  renderRoomInfo();
}
function renderRoomInfo() {
  const info = $('roomInfo'), actions = $('roomActions');
  if (!info) return;
  if (net.role === 'solo') { info.classList.add('hidden'); actions.classList.add('hidden'); return; }
  info.classList.remove('hidden'); actions.classList.remove('hidden');
  const link = location.origin + location.pathname + '?sala=' + net.code;
  info.innerHTML = net.role === 'host'
    ? `Código de la sala: <strong style="font-size:26px;letter-spacing:.2em">${esc(net.code)}</strong><br>` +
      `Celulares conectados: ${net.conns.size + 1} (contigo)<br><span style="font-weight:600">${esc(link)}</span>`
    : `Estás en la sala <strong>${esc(net.code)}</strong>. El anfitrión configura la partida y todos la verán aquí.`;
  $('setupPanel').classList.toggle('hidden', net.role === 'guest');
}
$('btnCreateRoom').addEventListener('click', createRoom);
$('btnJoinRoom').addEventListener('click', () => joinRoom($('joinCode').value));
$('btnLeaveRoom').addEventListener('click', () => { leaveRoom(); show('viewSetup'); });
$('btnCopyLink').addEventListener('click', async () => {
  const link = location.origin + location.pathname + '?sala=' + net.code;
  try { await navigator.clipboard.writeText(link); $('btnCopyLink').textContent = '¡Enlace copiado!'; }
  catch (e) { prompt('Copia el enlace de la sala:', link); }
  setTimeout(() => { $('btnCopyLink').textContent = 'Copiar enlace de la sala'; }, 2200);
});

/* ================= Configuración de jugadores ================= */
let setupCount = 4;
function renderSetup() {
  const wrap = $('playerInputs');
  const prev = [...wrap.querySelectorAll('input')].map((i) => i.value);
  wrap.innerHTML = '';
  for (let i = 0; i < setupCount; i++) {
    const row = document.createElement('div');
    row.className = 'player-row';
    row.innerHTML = `<span class="pawn-dot" style="background:${PAWN_COLORS[i]}"></span>
      <input type="text" maxlength="20" placeholder="Jugador ${i + 1}" value="${esc(prev[i] || '')}" aria-label="Nombre del jugador ${i + 1}">`;
    wrap.appendChild(row);
  }
  $('btnAddPlayer').disabled = setupCount >= 6;
  $('btnRemovePlayer').disabled = setupCount <= 3;
  $('btnResumeGame').classList.toggle('hidden', !loadSavedGame() || net.role === 'guest');
}
$('btnAddPlayer').addEventListener('click', () => { if (setupCount < 6) setupCount++; renderSetup(); });
$('btnRemovePlayer').addEventListener('click', () => { if (setupCount > 3) setupCount--; renderSetup(); });
$('btnStartGame').addEventListener('click', () => {
  const names = [...$('playerInputs').querySelectorAll('input')]
    .map((i, idx) => i.value.trim() || ('Jugador ' + (idx + 1)));
  game = freshGame(names);
  secret = null;
  saveGame(); broadcast();
  show('viewGame'); renderGame();
});
$('btnResumeGame').addEventListener('click', () => {
  const g = loadSavedGame();
  if (!g) return;
  game = g;
  try { secret = JSON.parse(localStorage.getItem(LS_SECRET)); } catch (e) { secret = null; }
  broadcast();
  show('viewGame'); renderGame();
});
$('btnEndGame').addEventListener('click', () => {
  if (!confirm('¿Terminar la partida? Se borrará el avance guardado en este celular.')) return;
  if (net.role === 'guest') { alert('Solo el anfitrión puede terminar la partida.'); return; }
  game = null; secret = null;
  localStorage.removeItem(LS_GAME); localStorage.removeItem(LS_SECRET);
  broadcast();
  renderSetup(); show('viewSetup');
});

/* ================= Lógica de la partida ================= */
function nextGuesser(from, thinker, count) {
  let g = (from + 1) % count;
  if (g === thinker) g = (g + 1) % count;
  return g;
}
function applyAction(a) {
  if (!game || !a || !a.type) return;
  const n = game.players.length;
  switch (a.type) {
    case 'draw': {
      if (game.phase !== 'draw') return;
      if (game.deckPos >= game.deck.length) { game.deck = shuffled(CARDS.length); game.deckPos = 0; }
      game.cardIndex = game.deck[game.deckPos++];
      game.phase = 'choose';
      break;
    }
    case 'chooseTheme': {
      if (game.phase !== 'choose') return;
      const card = CARDS[game.cardIndex];
      game.themeColor = a.color;
      game.themeText = a.color === 'blue' ? card.azul : card.amarillo;
      game.phase = 'think';
      game.timerEndsAt = null;
      break;
    }
    case 'startTimer': {
      if (game.phase !== 'think') return;
      game.timerEndsAt = Date.now() + 30000;
      break;
    }
    case 'submitSecret': {
      if (game.phase !== 'think') return;
      const word = String(a.word || '').trim();
      const magic = Number(a.magic);
      if (!word || !(magic >= 4 && magic <= 10)) return;
      secret = {word, magic};           // solo vive aquí (anfitrión / un celular)
      game.phase = 'guessing';
      game.incorrect = 0;
      game.guesser = nextGuesser(game.thinker, game.thinker, n);
      game.timerEndsAt = null;
      break;
    }
    case 'incorrect': {
      if (game.phase !== 'guessing') return;
      game.incorrect++;
      if (game.incorrect >= 10) finishRound(null);
      else game.guesser = nextGuesser(game.guesser, game.thinker, n);
      break;
    }
    case 'guessed': {
      if (game.phase !== 'guessing') return;
      finishRound(game.guesser);
      break;
    }
    case 'nextRound': {
      if (game.phase !== 'reveal') return;
      game.thinker = (game.thinker + 1) % n;
      game.round++;
      game.phase = 'draw';
      game.cardIndex = null; game.themeColor = null; game.themeText = null;
      game.result = null; game.incorrect = 0; game.guesser = null;
      secret = null;
      break;
    }
  }
  saveGame(); broadcast(); renderGame();
}
function finishRound(guesserIdx) {
  const answers = guesserIdx === null ? 10 : game.incorrect + 1;
  const magic = secret ? secret.magic : null;
  const moves = [];
  const move = (player, steps, why) => {
    game.players[player].pos = Math.min(10, game.players[player].pos + steps);
    moves.push({player, steps, why});
  };
  if (guesserIdx === null) {
    game.players.forEach((p, i) => { if (i !== game.thinker) move(i, 1, 'nadie adivinó la palabra'); });
  } else if (answers <= 3) {
    move(guesserIdx, 2, `adivinó en ${answers} respuesta${answers === 1 ? '' : 's'}`);
  } else if (magic !== null && answers === magic) {
    move(guesserIdx, 1, `adivinó justo en el número mágico (${magic})`);
    move(game.thinker, 2, 'su número mágico fue exacto');
  } else {
    move(guesserIdx, 1, `adivinó en ${answers} respuestas`);
    move(game.thinker, 1, 'su palabra fue adivinada');
  }
  game.result = {
    guessed: guesserIdx !== null, guesser: guesserIdx, answers,
    word: secret ? secret.word : '(sin registrar)', magic, moves
  };
  game.winners = game.players.map((p, i) => p.pos >= 10 ? i : -1).filter((i) => i >= 0);
  game.phase = game.winners.length ? 'winner' : 'reveal';
}

/* ================= Render de la partida ================= */
let timerInt = null;
function pawnHTML(color) { return `<span class="mini-pawn" style="background:${color}"></span>`; }
function renderBoard() {
  $('board').innerHTML = BOARD_LABELS.map((label, pos) => {
    const pawns = game.players.filter((p) => p.pos === pos).map((p) => pawnHTML(p.color)).join('');
    return `<div class="cloud ${pos === 10 ? 'final' : ''}"><span class="cloud-label">${label}</span><span class="cloud-pawns">${pawns}</span></div>`;
  }).join('');
  $('playerChips').innerHTML = game.players.map((p, i) => `
    <span class="chip ${i === game.thinker && game.phase !== 'winner' ? 'thinker' : ''}">
      ${pawnHTML(p.color)} ${esc(p.name)}
      ${i === game.thinker && game.phase !== 'winner' ? '<span class="role">Pensador</span>' : ''}
      <span class="role">${BOARD_LABELS[p.pos]}</span>
    </span>`).join('');
}
function themeBanner() {
  if (!game.themeText) return '';
  const label = game.themeColor === 'blue' ? 'Tema azul · Adulto' : 'Tema amarillo · Infantil';
  return `<div class="theme-banner ${game.themeColor}"><div class="t-label">${label}</div><div class="t-text">${esc(game.themeText)}</div></div>`;
}
function renderGame() {
  if (!game) return;
  renderBoard();
  const thinker = game.players[game.thinker];
  const panel = $('roundPanel');
  clearInterval(timerInt);

  if (game.phase === 'draw') {
    panel.innerHTML = `
      <p class="round-title">Ronda ${game.round}</p>
      <p class="round-sub">Le toca ser el <strong>Pensador</strong> a <strong>${esc(thinker.name)}</strong>.<br>
      Saca una carta del mazo (${CARDS.length - game.deckPos} caras restantes).</p>
      <button class="btn btn-primary btn-big" data-act="draw">🃏 Sacar carta</button>`;
  } else if (game.phase === 'choose') {
    const card = CARDS[game.cardIndex];
    panel.innerHTML = `
      <p class="round-title">${esc(thinker.name)}, elige un tema</p>
      <p class="round-sub">Toca el tema que vas a leer en voz alta.</p>
      <div class="game-card flip-in" id="chooseCard">${cardHTML(card, {clickable: true})}</div>`;
    panel.querySelectorAll('[data-choose]').forEach((b) =>
      b.addEventListener('click', () => dispatch({type: 'chooseTheme', color: b.dataset.choose})));
    return bindPanel(panel);
  } else if (game.phase === 'think') {
    panel.innerHTML = `
      <p class="round-title">🤫 Solo ${esc(thinker.name)} debe ver esto</p>
      ${themeBanner()}
      <p class="round-sub">Lee el tema en voz alta. Tienes 30 segundos para pensar una palabra que no se adivine en las primeras 3 respuestas, pero sí antes de la décima.</p>
      <div class="timer" id="timer">30</div>
      <div class="btn-row"><button class="btn btn-secondary" data-act="startTimer">▶ Iniciar 30 segundos</button></div>
      <input id="secretWord" class="secret-input" type="text" maxlength="40" placeholder="Escribe tu palabra secreta" autocomplete="off">
      <p class="round-sub"><strong>Número mágico:</strong> ¿en cuántas respuestas crees que la adivinarán?</p>
      <div class="magic-row">${[4,5,6,7,8,9,10].map((m) =>
        `<button type="button" class="magic-btn ${myMagic === m ? 'selected' : ''}" data-magic="${m}">${m}</button>`).join('')}</div>
      <button class="btn btn-primary btn-big" id="btnSecret">Ocultar y empezar a adivinar</button>`;
    panel.querySelectorAll('[data-magic]').forEach((b) => b.addEventListener('click', () => {
      myMagic = Number(b.dataset.magic);
      panel.querySelectorAll('[data-magic]').forEach((x) => x.classList.toggle('selected', Number(x.dataset.magic) === myMagic));
    }));
    $('btnSecret').addEventListener('click', () => {
      const word = $('secretWord').value.trim();
      if (!word) { alert('Escribe tu palabra secreta.'); return; }
      if (!myMagic) { alert('Elige tu número mágico (del 4 al 10).'); return; }
      dispatch({type: 'submitSecret', word, magic: myMagic});
      myMagic = null;
    });
    const tick = () => {
      const el = $('timer'); if (!el) { clearInterval(timerInt); return; }
      if (!game.timerEndsAt) { el.textContent = '30'; return; }
      const left = Math.max(0, Math.ceil((game.timerEndsAt - Date.now()) / 1000));
      el.textContent = left;
      el.classList.toggle('urgent', left <= 5);
      if (left === 0) {
        clearInterval(timerInt);
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      }
    };
    tick(); timerInt = setInterval(tick, 250);
  } else if (game.phase === 'guessing') {
    const guesser = game.players[game.guesser];
    const dots = Array.from({length: 10}, (_, i) =>
      `<span class="answer-dot ${i < game.incorrect ? 'used' : ''} ${i === game.incorrect ? 'next' : ''}">${i + 1}</span>`).join('');
    panel.innerHTML = `
      <p class="round-title">¡A adivinar!</p>
      ${themeBanner()}
      <p class="round-sub">El Pensador es <strong>${esc(thinker.name)}</strong>. Proponen palabras en voz alta, por turnos.</p>
      <div class="answer-counter">${dots}</div>
      <p class="guesser-now">Turno de proponer: ${esc(guesser.name)}</p>
      <div class="btn-row">
        <button class="btn btn-danger" data-act="incorrect">✖ Incorrecta</button>
        <button class="btn btn-success" data-act="guessed">✔ ¡${esc(guesser.name)} adivinó!</button>
      </div>
      <p class="hint" style="text-align:center">Respuesta ${game.incorrect + 1} de 10</p>`;
  } else if (game.phase === 'reveal' || game.phase === 'winner') {
    const r = game.result;
    const moves = r.moves.map((m) =>
      `<li><strong>${esc(game.players[m.player].name)}</strong> avanza ${m.steps} casilla${m.steps === 1 ? '' : 's'} (${esc(m.why)}).</li>`).join('');
    const winnerHTML = game.phase === 'winner'
      ? `<p class="winner">🏆 ${game.winners.map((i) => esc(game.players[i].name)).join(' y ')}<br>¡Maestro Pensador!</p>` : '';
    panel.innerHTML = `
      <p class="round-title">${r.guessed ? '¡Palabra adivinada!' : 'Nadie adivinó'}</p>
      ${themeBanner()}
      <p class="round-sub">La palabra de ${esc(thinker.name)} era:</p>
      <p class="reveal-word">${esc(r.word)}</p>
      <p class="round-sub">Número mágico: <strong>${r.magic ?? '—'}</strong> · Respuestas usadas: <strong>${r.answers}</strong></p>
      <ul class="move-list">${moves}</ul>
      ${winnerHTML}
      ${game.phase === 'reveal'
        ? '<button class="btn btn-primary btn-big" data-act="nextRound">Siguiente ronda →</button>'
        : '<button class="btn btn-shuffle btn-big" id="btnPlayAgain">🔀 Jugar otra partida</button>'}`;
    const again = $('btnPlayAgain');
    if (again) again.addEventListener('click', () => {
      if (net.role === 'guest') { alert('El anfitrión inicia la nueva partida.'); return; }
      game = freshGame(game.players.map((p) => p.name));
      secret = null; saveGame(); broadcast(); renderGame();
    });
  }
  bindPanel(panel);
}
function bindPanel(panel) {
  panel.querySelectorAll('[data-act]').forEach((b) =>
    b.addEventListener('click', () => dispatch({type: b.dataset.act})));
}

/* ================= Navegación ================= */
$('btnHome').addEventListener('click', () => show('viewHome'));
$('btnModeCards').addEventListener('click', () => { renderSolo(false); show('viewCards'); });
$('btnModeFull').addEventListener('click', () => { renderSetup(); renderRoomInfo(); show('viewSetup'); });

/* Arranque: enlace de sala ?sala=XXXXX */
(function init() {
  renderSolo(false);
  renderSetup();
  const params = new URLSearchParams(location.search);
  const sala = params.get('sala');
  if (sala) {
    show('viewSetup');
    $('joinCode').value = sala.toUpperCase();
    joinRoom(sala);
  }
})();

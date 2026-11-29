// Bloom & Burrow client, v22 "many hands".
// Both players share one grammar on two boards:
//   Send — tap a place to call a hand there (tap its − badge to send it back)
//   Grow — spend what the partner's half made
// The shared strip (pinch, goods, project) is identical on both screens, and a
// small window shows the partner's half live.

'use strict';

const mainCanvas = document.getElementById('view');
const miniCanvas = document.getElementById('mini');
let canvas = mainCanvas;
let ctx = mainCanvas.getContext('2d');
const mainCtx = ctx;
const miniCtx = miniCanvas.getContext('2d');
let drawingMini = false;
let drawingBoard = 'bloom';
const $ = id => document.getElementById(id);

let myRole = null;
let token = null;
let curr = null;
let prev = null;
let currAt = 0;
let prevAt = 0;
let tool = 'send';
let sowGood = 'nectar';
let workKind = 'waystation';
let helpOpen = false;
let portrait = false;
let hoverWorld = null;
let hoverCell = null;
let hoverScreen = null;
let lastBarsH = -1;
let events = null;
let mainBoard = null;

const seenToasts = new Set();
const seenAsks = new Set();
const askGlow = {};       // good -> until (ms) for goods my partner asked for

const GOOD_ICON = { nectar: '🍯', leaves: '🍃', resin: '🟠', fungus: '🍄', honey: '🍯✦', compost: '🟤' };
const GOOD_NAME = { nectar: 'nectar', leaves: 'leaves', resin: 'resin', fungus: 'mushrooms', honey: 'honey', compost: 'compost' };
const ROLE_NAME = { bloom: 'Bloom', burrow: 'Burrow' };
const other = role => (role === 'bloom' ? 'burrow' : 'bloom');

// ---------- soft procedural sound ----------
let audio = null;
let muted = false;
let nextHumAt = 0;

function audioContext() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  return audio;
}

function tone(freq, duration, type = 'sine', volume = 0.04, delay = 0) {
  if (muted) return;
  try {
    const ac = audioContext();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    const start = ac.currentTime + delay;
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(Math.max(.0001, volume), start + Math.min(.4, duration / 4));
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(start);
    osc.stop(start + duration + .05);
  } catch (_) { /* sound unlocks after the first gesture */ }
}

const snd = {
  tap: () => tone(430, .09, 'sine', .025),
  send: () => { tone(330, .1, 'sine', .035); tone(495, .16, 'sine', .025, .07); },
  home: () => { tone(420, .1, 'sine', .03); tone(300, .16, 'sine', .022, .07); },
  grow: () => { tone(390, .1, 'triangle', .035); tone(585, .2, 'sine', .035, .08); },
  birth: () => { tone(523, .14, 'sine', .045); tone(659, .14, 'sine', .045, .1); tone(784, .24, 'sine', .04, .2); },
  ask: () => { tone(660, .12, 'sine', .03); tone(880, .18, 'sine', .025, .1); },
  softBad: () => tone(185, .24, 'triangle', .022),
};

// The hum is literal: each working room and each loaded forager adds a quiet
// voice, so a colony that is running well sounds fuller than one that waits.
const HUM_NOTES = [131, 165, 196, 247, 262, 330, 392];
function ambientHum(now) {
  if (muted || !audio || audio.state !== 'running' || !curr || curr.waiting || curr.paused) return;
  if (now < nextHumAt) return;
  nextHumAt = now + 5200 + Math.random() * 2600;
  const working = curr.rooms.filter(r => r.active && r.present).length;
  const loaded = curr.ants.filter(a => a.s === 1 && a.c).length;
  const voices = Math.max(1, Math.min(HUM_NOTES.length, Math.round(working / 2 + loaded / 4)));
  for (let i = 0; i < voices; i++) tone(HUM_NOTES[i], 2.8, 'sine', .0045, i * .22);
}

$('muteBtn').onclick = () => {
  muted = !muted;
  $('muteBtn').textContent = muted ? '×' : '♪';
};

document.addEventListener('pointerdown', () => {
  try { const ac = audioContext(); if (ac.state === 'suspended') ac.resume(); } catch (_) { /* unsupported */ }
}, { passive: true });

// ---------- seats & connection ----------
// The page remembers its seat, so a reload (or a server restart) slips back
// into the same chair without a trip through the lobby.
function remember() {
  try { localStorage.setItem('bbSeat', JSON.stringify({ token, role: myRole })); } catch (_) { /* private mode */ }
}
function remembered() {
  try { return JSON.parse(localStorage.getItem('bbSeat') || 'null'); } catch (_) { return null; }
}

async function join(role, opts = {}) {
  let response;
  try {
    response = await fetch('/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, token: opts.token || token }),
    });
  } catch (_) {
    if (!opts.quiet) { $(role + 'Taken').textContent = 'The colony could not be reached'; $(role + 'Taken').classList.remove('hidden'); }
    return false;
  }
  if (!response.ok) {
    if (!opts.quiet) {
      $(role + 'Taken').textContent = 'Someone is playing here right now';
      $(role + 'Taken').classList.remove('hidden');
    }
    return false;
  }
  const data = await response.json();
  token = data.token;
  setRole(data.role);
  remember();
  connect();
  $('lobby').classList.add('hidden');
  $('topbar').classList.remove('hidden');
  $('sharedBar').classList.remove('hidden');
  return true;
}

function connect() {
  if (events) events.close();
  events = new EventSource('/events?token=' + encodeURIComponent(token));
  events.onmessage = event => {
    prev = curr;
    prevAt = currAt;
    curr = JSON.parse(event.data);
    currAt = performance.now();
    window.__state = curr;
    if (curr.you && curr.you !== myRole) setRole(curr.you);
    onState();
  };
  events.onerror = () => { setTimeout(heartbeat, 800); };
}

function setRole(role) {
  if (myRole === role) return;
  myRole = role;
  document.body.dataset.role = role;
  $('roleInfo').textContent = role === 'bloom' ? '✿ Bloom' : '⌂ Burrow';
  $('bloomBar').classList.toggle('hidden', role !== 'bloom');
  $('burrowBar').classList.toggle('hidden', role !== 'burrow');
  tool = role === 'bloom' ? 'send' : 'hands';
  syncToolButtons();
  const partnerUrl = new URL(location.origin + location.pathname);
  partnerUrl.searchParams.set('role', other(role));
  $('shareUrl').textContent = partnerUrl.href;
  $('shareUrl').href = partnerUrl.href;
  loadLearning(role);
  remember();
  layoutCanvas();
  setTimeout(layoutCanvas, 250);
}

// A heartbeat keeps the seat alive. If the server no longer knows this page
// (it restarted, or the seat lapsed), quietly take the same seat back.
async function heartbeat() {
  if (!token) return;
  try {
    const r = await fetch('/cmd', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, type: 'ping' }),
    });
    if (r.status === 403) {
      const ok = await join(myRole, { quiet: true, token: null });
      if (!ok) backToLobby('Someone else took this seat while you were away.');
    } else if (r.ok) {
      const d = await r.json();
      if (d.role && d.role !== myRole) setRole(d.role);
    }
  } catch (_) { /* server restarting — try again next beat */ }
}
setInterval(heartbeat, 4000);

function backToLobby(msg) {
  if (events) events.close();
  events = null;
  token = null; myRole = null; curr = null;
  try { localStorage.removeItem('bbSeat'); } catch (_) { /* ignore */ }
  for (const id of ['topbar', 'sharedBar', 'bloomBar', 'burrowBar', 'giftBar', 'partnerWindow']) $(id).classList.add('hidden');
  $('overlay').classList.remove('hidden');
  for (const id of ['waiting', 'pausePanel', 'gameover']) $(id).classList.add('hidden');
  $('lobby').classList.remove('hidden');
  if (msg) showToast(msg, true);
  pollLobby();
}

function cmd(obj) {
  if (!token) return;
  fetch('/cmd', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...obj }),
  }).then(r => (r.ok ? r.json() : null)).then(d => { if (d && d.role && d.role !== myRole) setRole(d.role); }).catch(() => {});
}

$('joinBloom').onclick = () => join('bloom');
$('joinBurrow').onclick = () => join('burrow');

const SPEED_LABEL = { 0.5: '½×', 1: '1×', 1.5: '1½×', 2: '2×', 3: '3×' };
function speedLabel(v) { return SPEED_LABEL[v] || `${v}×`; }
$('speedBtn').onclick = () => {
  if (!curr) return;
  const list = curr.speeds || [0.5, 1, 1.5, 2, 3];
  cmd({ type: 'speed', speed: list[(list.indexOf(curr.speed) + 1) % list.length] });
};
$('pauseBtn').onclick = () => cmd({ type: 'pause' });
$('resumeBtn').onclick = () => cmd({ type: 'pause' });
$('restartBtn').onclick = () => cmd({ type: 'restart' });
$('botBtn').onclick = () => cmd({ type: 'bot' });
$('pauseBotBtn').onclick = () => cmd({ type: 'bot' });

// Seat switching: one tap arms it, a second tap swaps — with a person, the
// bot, or an empty chair. Nothing about the colony changes.
let seatArmed = null;
function armSwap(button, label) {
  if (seatArmed === button) {
    seatArmed = null;
    button.textContent = label;
    cmd({ type: 'swap' });
    snd.tap();
    return;
  }
  seatArmed = button;
  const o = curr && curr.roles ? curr.roles[other(myRole)] : 'free';
  button.textContent = o === 'human' ? `Tap again — swap with your partner` : `Tap again — play ${ROLE_NAME[other(myRole)]}`;
  setTimeout(() => { if (seatArmed === button) { seatArmed = null; button.textContent = label; if (button.id === 'seatBtn') button.innerHTML = `⇄ <span id="roleInfo">${myRole === 'bloom' ? '✿ Bloom' : '⌂ Burrow'}</span>`; } }, 4000);
}
$('seatBtn').onclick = () => armSwap($('seatBtn'), '');
$('swapBtn').onclick = () => armSwap($('swapBtn'), 'Switch seats');
$('waitSwapBtn').onclick = () => armSwap($('waitSwapBtn'), 'Switch to the other seat');

let restartArmed = false;
let restartArmTimer = null;
function resetRestartButton() {
  restartArmed = false;
  clearTimeout(restartArmTimer);
  $('pauseRestartBtn').textContent = 'Restart this colony';
  $('pauseRestartBtn').classList.remove('armed');
}
$('pauseRestartBtn').onclick = () => {
  const button = $('pauseRestartBtn');
  if (!restartArmed) {
    restartArmed = true;
    button.textContent = 'Tap again to begin a new colony';
    button.classList.add('armed');
    clearTimeout(restartArmTimer);
    restartArmTimer = setTimeout(resetRestartButton, 4500);
    return;
  }
  resetRestartButton();
  button.textContent = 'Restarting…';
  cmd({ type: 'restart' });
};
$('copyBtn').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('shareUrl').href);
    $('copyBtn').textContent = 'Copied!';
    setTimeout(() => { $('copyBtn').textContent = 'Copy link'; }, 1500);
  } catch (_) { $('shareUrl').focus(); }
};

// ---------- tools ----------
function syncToolButtons() {
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  syncPickers();
  updatePrompt();
}
for (const button of document.querySelectorAll('.tool')) {
  button.onclick = () => {
    const t = button.dataset.tool;
    tool = (tool === t) ? (myRole === 'bloom' ? 'send' : 'hands') : t;
    syncToolButtons();
    snd.tap();
  };
}
function resetTool() { tool = myRole === 'bloom' ? 'send' : 'hands'; syncToolButtons(); }

// Sow and Build each open a small picker instead of crowding the bar with
// one button per crop or work.
function syncPickers() {
  $('workPick').classList.toggle('hidden', tool !== 'work');
  for (const b of $('workPick').children) b.classList.toggle('on', b.dataset.work === workKind);
}
$('workPick').addEventListener('click', e => { const b = e.target.closest('[data-work]'); if (b) { workKind = b.dataset.work; syncPickers(); updatePrompt(); snd.tap(); } });

$('dockPlus').onclick = () => { cmd({ type: 'send', target: { kind: 'dock' } }); snd.send(); };
$('dockMinus').onclick = () => { cmd({ type: 'recall', target: { kind: 'dock' } }); snd.home(); };

$('goodsRow').addEventListener('click', event => {
  const chip = event.target.closest('[data-good]');
  if (!chip) return;
  cmd({ type: 'ask', good: chip.dataset.good });
  chip.classList.add('asked');
  setTimeout(() => chip.classList.remove('asked'), 900);
  snd.ask();
});
$('projectCard').addEventListener('click', event => {
  const b = event.target.closest('[data-vote]');
  if (!b) return;
  cmd({ type: 'vote', key: b.dataset.vote });
  snd.tap();
});
$('giftChoices').addEventListener('click', event => {
  const b = event.target.closest('[data-gift]');
  if (!b) return;
  cmd({ type: 'gift', key: b.dataset.gift });
  snd.grow();
});

// ---------- lobby ----------
{
  const params = new URLSearchParams(location.search);
  const wanted = params.get('role');
  const seat = remembered();
  if (wanted === 'bloom' || wanted === 'burrow') {
    join(wanted, { token: seat && seat.token }).then(ok => { if (ok && params.get('bot')) cmd({ type: 'bot' }); });
  } else if (seat && seat.role) {
    join(seat.role, { token: seat.token, quiet: true });
  }
}

const STATUS_TEXT = {
  free: null,
  bot: 'The bot is playing here — take over anytime',
  human: 'Someone is playing here right now',
};
async function pollLobby() {
  if (myRole) return;
  try {
    const state = await (await fetch('/state')).json();
    for (const role of ['bloom', 'burrow']) {
      const status = state.roles[role];
      const label = $(role + 'Taken');
      label.classList.toggle('hidden', !STATUS_TEXT[status]);
      label.textContent = STATUS_TEXT[status] || '';
      const button = $(role === 'bloom' ? 'joinBloom' : 'joinBurrow');
      button.disabled = status === 'human';
      button.firstChild.textContent = status === 'bot'
        ? 'Take over from the bot '
        : (role === 'bloom' ? 'Tend the meadow ' : 'Grow the burrow ');
    }
    if (state.colony && (state.colony.year > 1 || state.colony.hands > 8)) {
      $('colonyLine').textContent = `Your colony is waiting: Year ${state.colony.year}, ${state.colony.season}, ${state.colony.hands} hands.`;
      $('colonyLine').classList.remove('hidden');
    }
    const ch = state.chronicle || {};
    if (ch.postcards && ch.postcards.length) {
      $('shelf').classList.remove('hidden');
      $('shelfCards').innerHTML = ch.postcards.slice(-6).reverse().map(pc =>
        `<div class="shelf-card"><b>Year ${pc.year}</b><span>${pc.handsFrom}→${pc.handsTo} 🐜</span><span>${pc.verdict || ''}</span><small>${(pc.landmarks || []).length} landmarks${pc.date ? ' · ' + pc.date : ''}</small></div>`).join('');
    }
  } catch (_) { /* server may be restarting */ }
  setTimeout(pollLobby, 2000);
}
pollLobby();

// ---------- state-driven interface ----------
let lastHands = -1;
let lastTier = -1;
let lastPostcard = -1;
let lastSeasonIdx = -1;
let lastProject = null;

const SEASON_COLORS = { Spring: '#8ead78', Summer: '#d8b45c', Autumn: '#c9824d', Winter: '#91adbb' };

function boardRole(s) { return s && s.winter && myRole === 'bloom' ? 'burrow' : myRole; }

function onState() {
  const s = curr;
  const waiting = s.waiting;
  const paused = s.paused && !waiting;
  if (!paused && restartArmed) resetRestartButton();
  $('overlay').classList.toggle('hidden', !waiting && !paused && !helpOpen);
  $('waiting').classList.toggle('hidden', !waiting || helpOpen);
  $('pausePanel').classList.toggle('hidden', !paused || helpOpen);
  $('helpPanel').classList.toggle('hidden', !helpOpen);
  $('gameover').classList.add('hidden');
  $('lobby').classList.add('hidden');
  $('pauseBotBtn').classList.toggle('hidden', !(s.roles && s.roles[other(myRole)] === 'free'));

  $('pauseBtn').textContent = s.paused ? '▶' : 'Ⅱ';
  $('pauseBtn').disabled = waiting;
  updateSpeed(s);
  if (seatArmed !== $('seatBtn')) $('seatBtn').innerHTML = `⇄ <span id="roleInfo">${myRole === 'bloom' ? '✿ Bloom' : '⌂ Burrow'}</span>`;

  const seasonName = s.seasons[s.seasonIdx].name;
  $('seasonPill').textContent = `${seasonName} · Year ${s.year}`;
  $('seasonFill').style.width = `${100 * s.seasonT / s.seasonLen}%`;
  $('seasonFill').style.background = SEASON_COLORS[seasonName];

  const tierFrom = s.tier === 0 ? 8 : s.tierAt[s.tier - 1];
  $('antInfo').textContent = s.nextTier ? `🐜 ${s.hands} · next at ${s.nextTier}` : `🐜 ${s.hands}`;
  $('growthFill').style.width = `${s.nextTier ? Math.max(0, Math.min(1, (s.hands - tierFrom) / (s.nextTier - tierFrom))) * 100 : 100}%`;
  $('doorInfo').textContent = s.doorstep ? `💤 ${s.doorstep} napping` : '💤 nobody napping';
  $('doorInfo').classList.toggle('waiting-hands', s.doorstep > 0);

  updateShared(s);
  updateGift(s);
  if (myRole === 'bloom') updateBloomBar(s); else updateBurrowBar(s);
  updatePartnerWindow(s);

  if (lastHands >= 0 && s.hands > lastHands && !s.paused) {
    // A birth is good news, not an interruption: a soft chime and a glow on
    // the doorstep counter, nothing over the board.
    snd.birth();
    $('doorInfo').classList.remove('fresh'); void $('doorInfo').offsetWidth; $('doorInfo').classList.add('fresh');
  }
  if (lastTier >= 0 && s.tier > lastTier) { confetti(70); showBanner('✨ The colony opens up', 3.2); }
  if (lastSeasonIdx >= 0 && s.seasonIdx !== lastSeasonIdx && !s.paused) {
    const icon = { Spring: '❀', Summer: '☀', Autumn: '❧', Winter: '❄' }[seasonName];
    showBanner(seasonName === 'Winter' ? `${icon} Winter · everyone comes home` : `${icon} ${seasonName}`, 2.6);
    layoutCanvas();
  }
  if (lastProject && !s.project && s.offers.length) { confetti(40); snd.birth(); }
  for (const ask of s.asks || []) {
    if (seenAsks.has(ask.id)) continue;
    seenAsks.add(ask.id);
    if (ask.from === myRole) continue;
    askGlow[ask.good] = performance.now() + 7000;
    showToast(`${ROLE_NAME[ask.from]} asks for ${GOOD_ICON[ask.good]} ${GOOD_NAME[ask.good]}`);
    snd.ask();
  }

  if (s.postcard && s.postcard.id !== lastPostcard) {
    if (lastPostcard !== -1) showPostcard(s.postcard);
    lastPostcard = s.postcard.id;
  } else if (!s.postcard) lastPostcard = 0;
  showToasts(s.toasts);
  lessonTick(s);
  renderInspector(s);
  updatePrompt();

  lastHands = s.hands;
  lastTier = s.tier;
  lastSeasonIdx = s.seasonIdx;
  lastProject = s.project ? s.project.key : null;
}

let speedRenderKey = '';
function updateSpeed(s) {
  const speed = s.speed || 1;
  $('speedBtn').textContent = speedLabel(speed);
  $('speedBtn').classList.toggle('on', speed !== 1);
  const list = s.speeds || [0.5, 1, 1.5, 2, 3];
  if (speedRenderKey !== list.join(',')) {
    $('speedChoices').innerHTML = list.map(v => `<button type="button" data-speed="${v}">${speedLabel(v)}</button>`).join('');
    speedRenderKey = list.join(',');
  }
  for (const button of $('speedChoices').children) button.classList.toggle('on', +button.dataset.speed === speed);
}
$('speedChoices').addEventListener('click', event => {
  const button = event.target.closest('button[data-speed]');
  if (button) cmd({ type: 'speed', speed: +button.dataset.speed });
});

// The shared strip: identical on both screens. Nodes are kept stable between
// state updates so a tap that lands mid-update is never swallowed.
let goodsKey = '';
let projectKey = '';
function updateShared(s) {
  const pinch = s.pinch || { side: 'none', text: '' };
  const mine = (pinch.side === 'meadow' && myRole === 'bloom') || (pinch.side === 'nest' && myRole === 'burrow');
  const glowing = mine && learned.has('pinch') && pinchTargets(s).length > 0;
  $('pinchLine').textContent = pinch.text.replace(/ — (the meadow's|the nest's|anyone's) move\.$/, '')
    + (pinch.side === 'none' ? '' : (mine ? (glowing ? '  · your move — the glowing spots on your board fix it' : '  · your move') : `  · ${ROLE_NAME[other(myRole)]}'s move`));
  $('pinchLine').className = `pinch side-${pinch.side}${mine ? ' mine' : ''}${learned.has('pinch') ? '' : ' unlearned'}`;
  if (lesson && lesson.el === 'pinchLine') $('pinchLine').classList.add('spotlight');

  const goods = ['nectar', 'leaves', 'resin', 'fungus', 'honey'].filter(g => s.caps[g] > 0);
  goods.push('compost');
  const key = goods.join(',');
  if (key !== goodsKey) {
    $('goodsRow').innerHTML = goods.map(g => `<button type="button" class="good-chip" data-good="${g}" title="Ask for ${GOOD_NAME[g]}">`
      + `<span class="gi">${GOOD_ICON[g]}</span><b></b><small></small></button>`).join('');
    goodsKey = key;
  }
  const now = performance.now();
  for (const chip of $('goodsRow').children) {
    const g = chip.dataset.good;
    const have = g === 'compost' ? s.compost : s.store[g];
    const cap = g === 'compost' ? s.compostCap : s.caps[g];
    const f = s.flows[g] || { in: 0, out: 0 };
    const net = Math.round(f.in - f.out);
    chip.querySelector('b').textContent = `${have}/${cap}`;
    chip.querySelector('small').textContent = net > 0 ? `+${net}/min` : (net < 0 ? `−${-net}/min` : 'steady');
    chip.querySelector('small').className = net > 0 ? 'up' : (net < 0 ? 'down' : '');
    chip.title = `${GOOD_NAME[g]}: ${have} of ${cap} · about ${Math.round(f.in)} in and ${Math.round(f.out)} out a minute · tap to ask your partner for it`;
    chip.classList.toggle('full', have >= cap);
    chip.classList.toggle('low', g !== 'compost' && have <= Math.max(1, cap * 0.15));
    chip.classList.toggle('glow', (askGlow[g] || 0) > now);
  }

  const card = $('projectCard');
  if (s.project) {
    const p = s.project;
    const k = 'p:' + p.key;
    if (projectKey !== k) {
      card.innerHTML = `<div class="pc-head"><span class="pc-icon">${p.icon}</span><span><b>${p.title}</b><small>${p.perk}</small></span></div><div class="pc-bars"></div>`;
      projectKey = k;
    }
    card.querySelector('.pc-bars').innerHTML = Object.keys(p.needs).map(g =>
      `<span class="pc-bar"><i style="width:${Math.round(100 * Math.min(1, p.got[g] / p.needs[g]))}%"></i><em>${GOOD_ICON[g]} ${p.got[g]}/${p.needs[g]}</em></span>`).join('');
  } else if (s.offers.length) {
    const k = 'o:' + s.offers.map(o => o.key).join(',');
    if (projectKey !== k) {
      card.innerHTML = '<div class="pc-choose"><small>Choose the next project together — both tap the same card</small><div class="pc-offers">'
        + s.offers.map(o => `<button type="button" data-vote="${o.key}"><span class="pc-icon">${o.icon}</span><b>${o.title}</b>`
          + `<small>${o.perk}</small><small class="pc-needs">${Object.keys(o.needs).map(g => `${o.needs[g]}${GOOD_ICON[g]}`).join(' ')}</small><i class="votes"></i></button>`).join('')
        + '</div></div>';
      projectKey = k;
    }
    for (const b of card.querySelectorAll('[data-vote]')) {
      const marks = [];
      if (s.votes.bloom === b.dataset.vote) marks.push('✿');
      if (s.votes.burrow === b.dataset.vote) marks.push('⌂');
      b.querySelector('.votes').textContent = marks.join(' ');
      b.classList.toggle('mine', s.votes[myRole] === b.dataset.vote);
      b.classList.toggle('theirs', s.votes[other(myRole)] === b.dataset.vote);
    }
  } else {
    card.innerHTML = '';
    projectKey = '';
  }
}

let giftKey = '';
function updateGift(s) {
  const bar = $('giftBar');
  if (!s.gift) { bar.classList.add('hidden'); giftKey = ''; return; }
  bar.classList.remove('hidden');
  const mine = s.gift.chooser === myRole;
  const forMe = (s.gift.forHalf === 'nest') === (myRole === 'burrow');
  $('giftCopy').innerHTML = mine
    ? `<small>A season gift for ${ROLE_NAME[other(myRole)]}</small><b>Ask what they need, then pick one</b>`
    : `<small>${ROLE_NAME[s.gift.chooser]} is choosing</small><b>${forMe ? 'a gift for you — tell them what would help' : 'a season gift'}</b>`;
  const k = `${myRole}:${s.gift.options.map(o => o.key).join(',')}`;
  if (giftKey !== k) {
    $('giftChoices').innerHTML = s.gift.options.map(o => mine
      ? `<button type="button" data-gift="${o.key}"><b>${o.title}</b><small>${o.text}</small></button>`
      : `<div class="gift-option"><b>${o.title}</b><small>${o.text}</small></div>`).join('');
    giftKey = k;
  }
}

function updateBloomBar(s) {
  $('compostInfo').innerHTML = `<small>Compost</small><b>🟤 ${s.compost}/${s.compostCap}</b>`;
  const work = document.querySelector('#bloomBar [data-tool="work"]');
  work.classList.toggle('gated', s.tier < 2);
  work.classList.toggle('short', s.compost < s.costs.work);
  $('bloomHint').innerHTML = tool === 'work'
    ? 'Tap open ground to place it · tap <b>Build</b> again to cancel'
    : '<b>Tap a patch or an empty plot</b> to see what it does';
  if (s.winter && tool !== 'send') resetTool();
}

function costText(cost) { return Object.keys(cost).map(k => `${cost[k]}${GOOD_ICON[k]}`).join(' '); }
function canAfford(s, cost) { return Object.keys(cost).every(k => (s.store[k] || 0) >= cost[k]); }

function updateBurrowBar(s) {
  $('roomInfo').innerHTML = `<small>Chambers</small><b>${s.room.used} / ${s.room.cap}</b>`;
  $('dockInfo').textContent = `${s.dockCrew.used}/${s.dockCrew.cap}`;
  $('dockPlus').disabled = s.dockCrew.used >= s.dockCrew.cap;
  $('dockMinus').disabled = s.dockCrew.used === 0;
  $('burrowHint').innerHTML = '<b>Tap a room or a glowing edge</b> to see what it does';
}

function updatePartnerWindow(s) {
  const board = boardRole(s);
  const miniRole = board === 'bloom' ? 'burrow' : 'bloom';
  $('partnerWindow').classList.remove('hidden');
  $('partnerLabel').textContent = s.winter && myRole === 'bloom'
    ? 'Your meadow, asleep'
    : `${ROLE_NAME[other(myRole)]}'s ${miniRole === 'bloom' ? 'meadow' : 'nest'}${s.roles && s.roles[other(myRole)] === 'bot' ? ' (bot)' : ''}`;
  const want = miniRole === 'bloom' ? { w: 1000, h: 620 } : { w: 520, h: 720 };
  if (miniCanvas.width !== want.w || miniCanvas.height !== want.h) { miniCanvas.width = want.w; miniCanvas.height = want.h; }
  $('partnerWindow').dataset.board = miniRole;
}

function showToast(msg, bad) {
  const box = $('toasts');
  while (box.children.length >= 3) box.firstChild.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = msg;
  box.appendChild(el);
  if (bad) snd.softBad();
  setTimeout(() => el.remove(), bad ? 5200 : 4200);
}

function showToasts(toasts) {
  // Only what needs you: a problem with your own action, or one of the few
  // shared moments worth pausing for. Everything else is visible on the board.
  for (const item of toasts) {
    if (seenToasts.has(item.id)) continue;
    seenToasts.add(item.id);
    if (item.role !== 'all' && item.role !== myRole) continue;
    if (!item.important) continue;
    if (curr && lastHands < 0) continue;       // don't replay history on join
    showToast(item.msg, item.bad);
  }
}

function showPostcard(pc) {
  const el = $('postcard');
  el.innerHTML = `<h2>Year ${pc.year} together</h2>`
    + `<p class="pc-tier">${pc.verdict}</p>`
    + '<canvas id="pcMap" width="360" height="150"></canvas>'
    + `<p><b>${pc.handsFrom} → ${pc.handsTo}</b> hands · ${pc.births} born · ${pc.harvests} harvests</p>`
    + `<p>${pc.sown} patches sown · ${pc.enriched} enriched · ${pc.rooms} rooms dug</p>`
    + (pc.landmarks.length ? `<p class="pc-land">${pc.landmarks.join(' · ')}</p>` : '')
    + '<button id="pcClose" class="soft-button">Keep it on the shelf</button>';
  el.classList.remove('hidden');
  drawPostcardMap($('pcMap'), pc);
  $('pcClose').onclick = () => el.classList.add('hidden');
  snd.birth();
  confetti(90);
}

function drawPostcardMap(cv, pc) {
  const c = cv.getContext('2d');
  c.fillStyle = '#b8cf97'; c.fillRect(0, 0, 230, 150);
  c.fillStyle = '#7e5b43'; c.fillRect(230, 0, 130, 150);
  for (const p of pc.meadow) {
    c.fillStyle = p.t === 'nectar' ? '#e8a9c0' : (p.t === 'leaf' ? '#5d7c4e' : '#c98a3a');
    c.beginPath(); c.arc(p.x * 0.22, p.y * 0.22 + 6, 3 + p.r * 1.6, 0, Math.PI * 2); c.fill();
  }
  for (const r of pc.nest) {
    c.fillStyle = r.k === 'garden' ? '#a4be75' : (r.k === 'nursery' ? '#e297b1' : '#dcb46c');
    c.fillRect(240 + r.c * 11, 8 + r.r * 10, 9, 8);
  }
}

function updatePrompt() {
  // The only floating prompt left is for placing a meadow work; everything
  // else is explained on the card of the thing you tapped.
  const show = curr && myRole === 'bloom' && tool === 'work' && !curr.waiting && !curr.paused;
  $('canvasPrompt').textContent = show ? `Tap open ground for a ${workKind === 'hedge' ? 'hedgerow' : 'waystation'} — the ring shows what it covers` : '';
  $('canvasPrompt').classList.toggle('hidden', !show);
}

// ---------- onboarding: one thing at a time ----------
// Each player starts with a bare screen: the board, the season and the
// colony's size. Every other piece of interface belongs to a lesson and
// appears only when that lesson introduces it, at the moment it first
// matters. A lesson names one thing to do and finishes when you do it.
// What you have learned is remembered per seat, so a returning player sees
// everything at once, and the ? button recaps it any time.

let coachSent = 0;
let learned = new Set();
let lessonsDone = new Set();
let lesson = null;
let lessonBase = null;
let lessonShownAt = 0;
let lessonClosedAt = 0;
let lastDoneAt = {};

const partnerOf = () => ROLE_NAME[other(myRole)];
const myHalf = () => (myRole === 'bloom' ? 'meadow' : 'nest');
const ALL_LEARN = ['doorstep', 'goods', 'pinch', 'compost', 'enrich', 'sow', 'pine', 'works', 'project',
  'gift', 'partner', 'pace', 'dock', 'build', 'honey', 'deepen'];

function readyFor(s, l) {
  if (l.after && !l.after.every(id => lessonsDone.has(id))) return false;
  if (l.gap && (lastDoneAt[l.gapFrom || l.after[l.after.length - 1]] || 0) + l.gap * 1000 > performance.now()) return false;
  return l.when(s);
}

function freeSlotPatch(s, type) {
  const list = s.sources.filter(x => !x.sprout && x.crew < x.slots && (!type || x.type === type));
  return list.sort((a, b) => Math.hypot(a.x - 975, a.y - 310) - Math.hypot(b.x - 975, b.y - 310))[0] || null;
}

const LESSONS = [
  // ---- the basics, in order. Each points at one spot and asks for one tap. ----
  {
    id: 'welcome', core: true, reveal: ['doorstep'],
    title: () => (myRole === 'bloom' ? 'You are Bloom 🌼' : 'You are Burrow 🏠'),
    text: () => (myRole === 'bloom'
      ? 'You look after the meadow. Ants napping on the doorstep 💤 wait for a job. Tap the glowing flower patch to see what it gives, then press <b>+</b> to send a forager.'
      : 'You look after the nest. A room only works while an ant is inside it. Tap the glowing nursery to see what it makes, then press <b>+</b> to add a second tender: it works half again as fast.'),
    task: () => (myRole === 'bloom' ? 'Tap the patch, then +' : 'Tap the nursery, then +'),
    when: () => true,
    done: () => coachSent > lessonBase.sent,
    target: s => {
      if (myRole === 'bloom') { const p = freeSlotPatch(s, 'nectar') || freeSlotPatch(s); return p && { kind: 'patch', id: p.id }; }
      const r = s.rooms.find(x => x.kind === 'nursery' && x.tenders < x.cap) || s.rooms.find(x => x.tenders < x.cap);
      return r && { kind: 'room', c: r.c, r: r.r };
    },
    summary: () => (myRole === 'bloom'
      ? 'Tap any patch to see what it gives. + sends a forager there, − calls one back.'
      : 'Tap any room to see what it turns into what. + adds a tender (a second one adds half again), − calls one back.'),
  },
  {
    id: 'goods', core: true, after: ['welcome'], gap: 3, reveal: ['goods'], el: 'goodsRow',
    title: () => 'The shared stores',
    text: () => (myRole === 'bloom'
      ? 'Your foragers fill these stores, and Burrow uses them: 🍃 → 🍄 in gardens, 🍯🍯 + 🍄 → a new ant in nurseries. The small line says whether each is filling or emptying.'
      : 'Bloom\'s foragers fill these stores. Your gardens turn 🍃 into 🍄; nurseries turn 🍯🍯 + 🍄 into a new ant. The small line says whether each is filling or emptying.'),
    when: () => true,
    summary: () => 'The stores are shared: 🍃 → 🍄 in gardens; 🍯🍯 + 🍄 → a new ant in nurseries.',
  },
  {
    id: 'pinch', core: true, after: ['goods'], gap: 4, reveal: ['pinch'], el: 'pinchLine',
    title: () => 'What to do next',
    text: () => `This line always names the one thing slowing the colony down. When it is <b>your move</b>, the spots that would fix it glow softly on your board, so you never have to guess.`,
    when: () => true,
    summary: () => 'The top line names the current bottleneck. When it is your move, the spots that fix it glow on your board.',
  },
  {
    id: 'dock', core: true, role: 'burrow', after: ['pinch'], gap: 20, reveal: ['dock'], el: '.dock-crew',
    title: () => 'The dock crew',
    text: () => 'Dock hands carry the meadow\'s goods down into the stores, and your gardens\' compost up to Bloom. When goods queue at the dock, add a hand with <b>+</b>.',
    when: s => s.dock.nectar + s.dock.leaves + s.dock.resin >= 3 || s.doorstep > 0,
    target: () => ({ kind: 'dock' }),
    summary: () => 'Dock hands carry goods down and compost up. Add one when goods queue at the dock.',
  },
  {
    id: 'compost', core: true, role: 'bloom', after: ['pinch'], gap: 6, reveal: ['compost'], el: 'compostInfo',
    title: () => 'Compost from below',
    text: () => 'Burrow\'s gardens made compost 🟤 and it was carried up to you. Tap a patch and press <b>Enrich</b>: it gathers faster and fits one more forager.',
    task: () => 'Tap a patch, then Enrich',
    when: s => s.compost >= s.costs.enrich,
    done: s => s.stats.enriched > lessonBase.enriched,
    target: s => { const p = s.sources.filter(x => x.rich < 3 && !x.sprout).sort((a, b) => b.crew - a.crew)[0]; return p && { kind: 'patch', id: p.id }; },
    summary: () => 'Compost 🟤 comes up from the gardens. Enrich a patch (3🟤): faster gathering, one more forager.',
  },
  {
    id: 'build', core: true, role: 'burrow', after: ['pinch'], gap: 6,
    title: () => 'Dig a new room',
    text: () => 'The dashed squares around the nest are spots you can dig. Tap the glowing one and pick <b>Garden</b> or <b>Nursery</b>; the card shows what each turns into what and what it costs.',
    task: () => 'Tap the glowing square, then pick a room',
    when: s => s.room.used < s.room.cap && (canAfford(s, s.costs.garden) || canAfford(s, s.costs.nursery)),
    done: s => s.room.used > lessonBase.rooms,
    target: s => {
      const cells = frontierCells(s);
      const near = cells.sort((a, b) => Math.abs(a.c - 4) + Math.abs(a.r - 3) - Math.abs(b.c - 4) - Math.abs(b.r - 3))[0];
      return near && { kind: 'dig', c: near.c, r: near.r };
    },
    summary: () => 'Tap a dashed square to dig a garden or nursery. Gardens beside nurseries speed them up. Every room needs a tender.',
  },
  {
    id: 'sow', core: true, role: 'bloom', after: ['compost'], gap: 10,
    title: () => 'Grow a new patch',
    text: () => 'The dashed circles are empty plots. Tap the glowing one and choose what to grow. Its soil decides when it glows and gathers faster: ☀ in Spring, ☂ in Summer and rain, ❧ in Autumn.',
    task: () => 'Tap the empty plot, then choose',
    when: s => s.compost >= s.costs.sow && s.plots.some(p => !p.taken),
    done: s => s.stats.sown > lessonBase.sown,
    target: s => { const p = s.plots.filter(x => !x.taken).sort((a, b) => Math.hypot(a.x - 975, a.y - 310) - Math.hypot(b.x - 975, b.y - 310))[0]; return p && { kind: 'plot', i: p.i }; },
    summary: () => 'Tap an empty plot to sow a new patch (4🟤). ☀ favours Spring, ☂ Summer and rain, ❧ Autumn.',
  },
  {
    id: 'project', core: true, after: ['pinch'], gapFrom: 'pinch', gap: 50, reveal: ['project'], el: 'projectCard',
    title: () => 'Your shared project',
    text: () => 'Whatever the stores can spare flows in here by itself; rooms always come first. A finished project leaves a landmark and a lasting bonus for you both.',
    when: s => !!s.project || s.offers.length > 0,
    summary: () => 'Spare goods flow into the shared project. Finished projects leave a landmark and a lasting bonus.',
  },
  {
    id: 'together', core: true, after: ['project'], gap: 40, reveal: ['partner', 'pace'], el: 'partnerWindow',
    title: () => `Keep an eye on ${partnerOf()}`,
    text: () => `This window shows ${partnerOf()}'s half, live. To ask for something, <b>tap a good in the stores</b>: it glows on their screen. Ⅱ pauses for both of you, ⇄ swaps seats, and ? recaps all of this.`,
    when: () => true,
    summary: () => `Tap a good to ask ${partnerOf()} for it. Ⅱ pauses for both, ⇄ swaps seats.`,
  },

  // ---- just in time ----
  {
    id: 'vote', urgent: true, after: ['goods'], reveal: ['project'], el: 'projectCard',
    title: () => 'Choose the next project together',
    text: () => 'A project is finished! The next one starts when <b>you both tap the same card</b>, so talk it over.',
    when: s => s.offers.length > 0,
    summary: () => 'A new project starts when you both tap the same card.',
  },
  {
    id: 'gift', urgent: true, after: ['welcome'], reveal: ['gift'], el: 'giftBar',
    title: () => 'Season gifts',
    text: s => (s.gift.chooser === myRole
      ? `This season you choose a gift for ${partnerOf()}'s half. <b>Ask them which would help</b>, then tap it.`
      : `${partnerOf()} is choosing a gift for your half this season. Tell them which one you'd like!`),
    when: s => !!s.gift,
    summary: () => 'Each season one of you picks a gift for the other\'s half. Ask before you choose.',
  },
  {
    id: 'tier1', urgent: true, after: ['goods'], reveal: () => (myRole === 'bloom' ? ['compost'] : ['build']),
    title: () => 'Resin and honey',
    text: () => (myRole === 'bloom'
      ? 'The colony has grown! A wild pine appeared. It gives <b>resin 🟠</b>, which Burrow now needs for new rooms. Empty plots can grow pines too.'
      : 'The colony has grown! New rooms now also cost <b>resin 🟠</b> from Bloom\'s pines, and you can dig a <b>Honey pot</b>: 🍯🍯🍯 → honey, which later projects need.'),
    when: s => s.tier >= 1,
    target: s => { if (myRole !== 'bloom') return null; const p = s.sources.find(x => x.type === 'resin'); return p && { kind: 'patch', id: p.id }; },
    summary: () => (myRole === 'bloom' ? 'Pines give resin 🟠 for Burrow\'s rooms; plots can grow pines.' : 'Rooms also cost resin 🟠; honey pots turn nectar into honey.'),
  },
  {
    id: 'tier2', urgent: true, after: ['goods'], reveal: () => (myRole === 'bloom' ? ['works', 'compost'] : ['build']),
    title: () => (myRole === 'bloom' ? 'Build in the meadow' : 'Deeper rooms'),
    text: () => (myRole === 'bloom'
      ? 'New: <b>Build</b> in your bar places a waystation (shorter trips for patches in its ring) or a hedgerow (faster gathering, one more forager).'
      : 'New: tap a room and press <b>Deepen</b> (honey + resin). It then runs two batches at once, with room for four tenders.'),
    when: s => s.tier >= 2,
    summary: () => (myRole === 'bloom' ? 'Build waystations (shorter trips) and hedgerows (faster, one more forager).' : 'Deepen a room: two batches at once, up to four tenders.'),
  },
  {
    id: 'royal', urgent: true, after: ['goods'],
    title: () => 'The Royal Cell ♛',
    text: () => 'The Royal Cell can now be chosen as a project. Each one you finish sends a princess flying at the end of the year.',
    when: s => s.tier >= 3,
    summary: () => 'Each finished Royal Cell sends a princess flying at the end of the year.',
  },
  {
    id: 'winter', urgent: true, after: ['goods'],
    title: () => '❄ Winter',
    text: () => (myRole === 'bloom'
      ? 'The meadow sleeps. Your foragers come home and keep the rooms company, which speeds them up. In a few minutes the year ends with a postcard.'
      : 'Bloom\'s foragers come home and keep your rooms company, so everything runs faster. In a few minutes the year ends with a postcard.'),
    when: s => s.winter,
    summary: () => 'In winter the foragers come home and speed up the rooms; the year ends with a postcard.',
  },
];
const CORE_COUNT = () => LESSONS.filter(l => l.core && (!l.role || l.role === myRole)).length;

function lessonFor(l) { return !l.role || l.role === myRole; }
function revealOf(l) { return typeof l.reveal === 'function' ? l.reveal() : (l.reveal || []); }

function loadLearning(role) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('bbLearn22:' + role) || 'null'); } catch (_) { /* private mode */ }
  learned = new Set(saved ? saved.learned : []);
  lessonsDone = new Set(saved ? saved.done : []);
  lastDoneAt = {};
  closeLesson(false);
  applyLearned();
}
function saveLearning() {
  try { localStorage.setItem('bbLearn22:' + myRole, JSON.stringify({ learned: [...learned], done: [...lessonsDone] })); } catch (_) { /* ignore */ }
}
function applyLearned() {
  for (const el of document.querySelectorAll('[data-learn]')) el.classList.toggle('unlearned', !learned.has(el.dataset.learn));
  $('sharedBar').classList.toggle('unlearned', !['goods', 'pinch', 'project'].some(k => learned.has(k)));
  lastBarsH = -1;
}

function showLesson(l, s) {
  lesson = l;
  lessonShownAt = performance.now();
  lessonBase = { sent: coachSent, enriched: s.stats.enriched, sown: s.stats.sown, rooms: s.room.used };
  for (const key of revealOf(l)) learned.add(key);
  applyLearned();
  saveLearning();
  const core = LESSONS.filter(x => x.core && lessonFor(x));
  const idx = core.indexOf(l);
  $('coachStep').textContent = idx >= 0 ? `Getting started · ${idx + 1} of ${core.length}` : 'Something new';
  $('coachTitle').textContent = l.title(s);
  $('coachText').innerHTML = l.text(s);
  const task = l.task ? l.task(s) : '';
  $('coachTask').textContent = task ? '👉 ' + task : '';
  $('coachOk').textContent = task ? 'Skip this step' : 'Got it';
  $('coachOk').classList.toggle('quiet', !!task);
  $('coach').classList.remove('hidden');
  document.querySelectorAll('.spotlight').forEach(e => e.classList.remove('spotlight'));
  if (l.el) { const el = l.el.startsWith('.') ? document.querySelector(l.el) : $(l.el); if (el) el.classList.add('spotlight'); }
  snd.ask();
}

// The lesson card sits beside what it talks about instead of in a corner:
// next to its spot on the board, or just under the control it explains.
function placeCoach(s) {
  const box = $('coach');
  if (!lesson || box.classList.contains('hidden')) return;
  if (window.innerWidth < 760) { box.style.left = ''; box.style.top = ''; box.style.bottom = ''; box.classList.remove('anchored'); box.classList.toggle('compact', !!inspect); return; }
  let rect = null;
  const t = lesson.target ? lesson.target(s) : null;
  if (t && boardRole(s) === myRole) {
    const a = thingAnchor(s, t);
    if (a) { const p = canvasToPage(a.x, a.y); const r = a.r * p.k; rect = { left: p.x - r, right: p.x + r, top: p.y - r, bottom: p.y + r }; }
  } else if (lesson.el) {
    const el = lesson.el.startsWith('.') ? document.querySelector(lesson.el) : $(lesson.el);
    if (el && el.offsetParent) rect = el.getBoundingClientRect();
  }
  // A card of your own is open: shrink to a one-line reminder out of its way.
  const busy = !!inspect || (canHover && !!peek);
  box.classList.toggle('compact', busy);
  if (busy) { box.style.left = '16px'; box.style.top = 'auto'; box.style.bottom = '18px'; box.classList.remove('anchored'); return; }
  const w = box.offsetWidth, h = box.offsetHeight;
  if (!rect) { box.style.left = '16px'; box.style.top = `${window.innerHeight - h - 18}px`; box.classList.remove('anchored'); return; }
  let x, y;
  if (lesson.target && t) {
    // beside a board spot: right of it, or left if there's no room
    x = rect.right + 16; if (x + w > window.innerWidth - 10) x = rect.left - 16 - w;
    y = (rect.top + rect.bottom) / 2 - h / 2;
    if (x < 10) { x = Math.max(10, Math.min(window.innerWidth - w - 10, (rect.left + rect.right) / 2 - w / 2)); y = rect.bottom + 14; }
  } else {
    // under a control
    x = Math.max(10, Math.min(window.innerWidth - w - 10, (rect.left + rect.right) / 2 - w / 2));
    y = rect.bottom + 12;
  }
  y = Math.max(10, Math.min(window.innerHeight - h - 10, y));
  box.style.left = `${x}px`; box.style.top = `${y}px`; box.style.bottom = 'auto';
  box.classList.add('anchored');
}

function closeLesson(finished) {
  if (lesson && finished) {
    lessonsDone.add(lesson.id);
    lastDoneAt[lesson.id] = performance.now();
    saveLearning();
    if (lesson.task) snd.grow();
  }
  lesson = null;
  lessonClosedAt = performance.now();
  $('coach').classList.add('hidden');
  document.querySelectorAll('.spotlight').forEach(e => e.classList.remove('spotlight'));
}

$('coachOk').onclick = () => closeLesson(true);
$('coachSkip').onclick = () => { skipTutorial(); snd.tap(); };

function skipTutorial() {
  for (const key of ALL_LEARN) learned.add(key);
  for (const l of LESSONS) lessonsDone.add(l.id);
  saveLearning();
  closeLesson(false);
  applyLearned();
}

function lessonTick(s) {
  if (!myRole) return;
  if (s.waiting || s.paused || helpOpen) { $('coach').classList.add('hidden'); return; }
  if (lesson) {
    $('coach').classList.remove('hidden');
    placeCoach(s);
    // Urgent lessons whose moment has passed (a gift already chosen) close quietly.
    if (lesson.urgent && !lesson.when(s)) { closeLesson(true); return; }
    if (lesson.done && lesson.done(s)) closeLesson(true);
    return;
  }
  placeCoach(s);
  if (performance.now() - lessonClosedAt < 2500) return;
  // Never interrupt someone who is reading a card or mid-action.
  if (inspect && !(LESSONS.find(l => l.urgent && !lessonsDone.has(l.id) && lessonFor(l) && readyFor(s, l)))) return;
  const open = LESSONS.filter(l => lessonFor(l) && !lessonsDone.has(l.id));
  const next = open.find(l => l.urgent && readyFor(s, l)) || open.find(l => !l.urgent && readyFor(s, l));
  if (next) showLesson(next, s);
}

// A soft pulsing ring on the board where the current lesson wants a tap.
// What the board should point at right now, strongest first: the current
// lesson's spot, what you have selected, and — when the pinch line says it
// is your move — the places that would fix it.
function pinchTargets(s) {
  const p = s.pinch;
  if (!p || !p.key || s.winter) return [];
  const mine = p.side === 'anyone' || (p.side === 'meadow') === (myRole === 'bloom');
  if (!mine || !learned.has('pinch')) return [];
  const key = p.key;
  const out = [];
  if (myRole === 'bloom') {
    const freeOf = type => s.sources.filter(x => !x.sprout && x.crew < x.slots && (!type || x.type === type));
    if (key.startsWith('short:')) {
      const type = key.slice(6) === 'leaves' ? 'leaf' : key.slice(6);
      const list = freeOf(type);
      if (list.length) list.forEach(x => out.push({ kind: 'patch', id: x.id }));
      else s.plots.filter(x => !x.taken).forEach(x => out.push({ kind: 'plot', i: x.i }));
    } else if (key === 'compost') {
      s.sources.filter(x => x.rich < 3).forEach(x => out.push({ kind: 'patch', id: x.id }));
      s.plots.filter(x => !x.taken).forEach(x => out.push({ kind: 'plot', i: x.i }));
    } else if (key.startsWith('full:')) {
      const type = key.slice(5) === 'leaves' ? 'leaf' : key.slice(5);
      s.sources.filter(x => x.type === type && x.crew > 0).forEach(x => out.push({ kind: 'patch', id: x.id }));
    } else if (key === 'nap') freeOf().forEach(x => out.push({ kind: 'patch', id: x.id }));
  } else {
    if (key === 'untended') s.rooms.filter(r => !r.tenders).forEach(r => out.push({ kind: 'room', c: r.c, r: r.r }));
    else if (key === 'dock') out.push({ kind: 'dock' });
    else if (key === 'nap') s.rooms.filter(r => r.tenders < r.cap).forEach(r => out.push({ kind: 'room', c: r.c, r: r.r }));
    else if (key === 'short:fungus') {
      s.rooms.filter(r => r.kind === 'garden' && r.tenders < r.cap).forEach(r => out.push({ kind: 'room', c: r.c, r: r.r }));
      if (!out.length) frontierCells(s).slice(0, 3).forEach(f => out.push({ kind: 'dig', c: f.c, r: f.r }));
    } else if (key.startsWith('full:')) frontierCells(s).slice(0, 4).forEach(f => out.push({ kind: 'dig', c: f.c, r: f.r }));
  }
  return out.slice(0, 6);
}

function ring(a, now, strong) {
  const pulse = .5 + .5 * Math.sin(now / (strong ? 280 : 520));
  ctx.strokeStyle = strong ? `rgba(255,236,150,${.55 + pulse * .45})` : `rgba(255,240,190,${.25 + pulse * .35})`;
  ctx.lineWidth = strong ? 4 : 2.5;
  ctx.beginPath(); ctx.arc(a.x, a.y, a.r + (strong ? 4 : 2) + pulse * (strong ? 6 : 4), 0, Math.PI * 2); ctx.stroke();
}

function drawSpotlight(s, now) {
  const lessonTarget = lesson && lesson.target && !$('coach').classList.contains('hidden') ? lesson.target(s) : null;
  if (!lessonTarget) for (const t of pinchTargets(s)) { const a = thingAnchor(s, t); if (a) ring(a, now, false); }
  if (inspect) {
    const a = thingAnchor(s, inspect);
    if (a) { ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.arc(a.x, a.y, a.r + 3, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
  }
  if (lessonTarget) {
    const a = thingAnchor(s, lessonTarget);
    if (!a) return;
    ring(a, now, true);
    const pulse = .5 + .5 * Math.sin(now / 280);
    ctx.font = '22px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('👇', a.x, a.y - a.r - 12 - pulse * 5);
  }
}

// ---------- help: a recap of everything learned so far ----------
function openHelp() {
  helpOpen = true;
  const s = curr;
  $('helpTitle').textContent = myRole === 'bloom' ? 'Bloom · the meadow' : 'Burrow · the nest';
  $('helpLede').textContent = myRole === 'bloom'
    ? 'Send foragers to patches, and spend the nest\'s compost on a richer meadow.'
    : 'Put tenders in rooms and hands on the dock, and turn the meadow\'s goods into new ants.';
  const known = LESSONS.filter(l => lessonFor(l) && lessonsDone.has(l.id));
  $('helpList').innerHTML = known.length
    ? known.map(l => `<li><b>${l.title(s)}</b><span>${l.summary()}</span></li>`).join('')
    : '<li><span>Nothing yet. The tutorial will walk you through it step by step.</span></li>';
  const left = LESSONS.filter(l => lessonFor(l) && !lessonsDone.has(l.id)).length;
  $('helpAll').classList.toggle('hidden', left === 0);
  if (curr) onState();
}
$('helpBtn').onclick = () => { openHelp(); snd.tap(); };
$('helpClose').onclick = () => { helpOpen = false; if (curr) onState(); };
$('helpReplay').onclick = () => {
  learned = new Set(); lessonsDone = new Set(); lastDoneAt = {};
  saveLearning(); applyLearned(); resetTool();
  helpOpen = false; if (curr) onState();
};
$('helpAll').onclick = () => { skipTutorial(); helpOpen = false; if (curr) onState(); };

// ---------- layout & coordinates ----------
function viewportWidth() { return window.visualViewport ? window.visualViewport.width : window.innerWidth; }
function viewportHeight() { return window.visualViewport ? window.visualViewport.height : window.innerHeight; }

function barsHeight() {
  let height = 0;
  for (const id of ['topbar', 'sharedBar', 'giftBar', myRole ? myRole + 'Bar' : null]) {
    if (!id) continue;
    const el = $(id);
    if (el && !el.classList.contains('hidden')) height += el.offsetHeight;
  }
  return height + 14;
}

function layoutCanvas() {
  portrait = window.innerHeight > window.innerWidth;
  if (!myRole) return;
  const board = boardRole(curr);
  mainBoard = board;
  const wanted = board === 'bloom'
    ? (portrait ? { w: 620, h: 1000 } : { w: 1000, h: 620 })
    : (portrait ? { w: 520, h: 720 } : { w: 780, h: 640 });
  if (mainCanvas.width !== wanted.w || mainCanvas.height !== wanted.h) {
    mainCanvas.width = wanted.w;
    mainCanvas.height = wanted.h;
  }
  fitCanvas();
}

function fitCanvas() {
  if (!myRole) return;
  const availableWidth = Math.min(viewportWidth() - 12, 1100);
  const availableHeight = Math.max(180, viewportHeight() - barsHeight());
  const scale = Math.min(availableWidth / mainCanvas.width, availableHeight / mainCanvas.height);
  mainCanvas.style.width = `${Math.floor(mainCanvas.width * scale)}px`;
  mainCanvas.style.height = `${Math.floor(mainCanvas.height * scale)}px`;
}

window.addEventListener('resize', layoutCanvas);
window.addEventListener('orientationchange', () => setTimeout(layoutCanvas, 70));
if (window.visualViewport) window.visualViewport.addEventListener('resize', layoutCanvas);
setInterval(() => {
  if (!myRole) return;
  const height = barsHeight();
  if (height !== lastBarsH) { lastBarsH = height; fitCanvas(); }
}, 400);

function rotateBloom() { return portrait && !drawingMini && drawingBoard === 'bloom'; }
function P(x, y) { return rotateBloom() ? { x: 620 - y, y: x } : { x, y }; }
function inverseWorld(x, y) { return rotateBloom() ? { x: y, y: 620 - x } : { x, y }; }

function canvasXY(event) {
  const rect = mainCanvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * mainCanvas.width / rect.width,
    y: (event.clientY - rect.top) * mainCanvas.height / rect.height,
  };
}

// ---------- interactions ----------
// ---------- the inspector: tap (or hover) anything to see what it is ----------
// One grammar on both boards: tap a thing, read what it does, act with the
// buttons on its card. Hovering with a mouse shows the same card, compact.
// The board never changes meaning under your finger.
let inspect = null;     // pinned: { kind: 'patch'|'plot'|'room'|'dig'|'dock', ... }
let peek = null;        // hover preview
let inspectorKey = '';
const canHover = window.matchMedia && window.matchMedia('(hover: hover)').matches;

const SOIL_TEXT = {
  sunny: ['☀', 'sunny', 'glows in Spring'],
  damp: ['☂', 'damp', 'glows in Summer and in rain'],
  sheltered: ['❧', 'sheltered', 'glows in Autumn'],
};
const PATCH_INFO = {
  nectar: { icon: '🌸', name: 'Flower patch', good: 'nectar', gi: '🍯' },
  leaf: { icon: '🍃', name: 'Leaf pile', good: 'leaves', gi: '🍃' },
  resin: { icon: '🌲', name: 'Pine', good: 'resin', gi: '🟠' },
};
const ROOM_INFO = {
  garden: { icon: '🍄', name: 'Garden' },
  nursery: { icon: '♡', name: 'Nursery' },
  honey: { icon: '🏺', name: 'Honey pot' },
};

function goodsText(obj) {
  return Object.keys(obj).map(k => (k === 'ant' ? 'a new ant 🐜'
    : `${GOOD_ICON[k].repeat(Math.max(1, Math.min(4, Math.round(obj[k]))))}`)).join(' + ');
}
function recipeText(s, kind) {
  const r = s.recipes[kind];
  return `${goodsText(r.in)} → ${goodsText(r.out)}`;
}
function minutes(sec) { return sec >= 90 ? `${(sec / 60).toFixed(1)} min` : `${Math.round(sec)} s`; }

// What is under this canvas point on my board?
function thingAt(s, q) {
  if (boardRole(s) === 'bloom') {
    drawingBoard = 'bloom';
    const src = sourceHit(s, q);
    if (src) return { kind: 'patch', id: src.id };
    const plot = plotHit(s, q);
    if (plot) return { kind: 'plot', i: plot.i };
    return null;
  }
  const geo = burrowGeom(s, mainCanvas);
  const c = Math.floor((q.x - geo.ox) / geo.cell);
  const r = Math.floor((q.y - geo.oy) / geo.cell);
  if (q.y < geo.oy + geo.cell * .9 && q.x < geo.ox + geo.cell * 3.6) return { kind: 'dock' };
  if (s.rooms.some(x => x.c === c && x.r === r)) return { kind: 'room', c, r };
  if (frontierCells(s, true).some(f => f.c === c && f.r === r)) return { kind: 'dig', c, r };
  return null;
}

function sameThing(a, b) {
  return !!a && !!b && a.kind === b.kind && a.id === b.id && a.i === b.i && a.c === b.c && a.r === b.r;
}

// Canvas point (and radius) a thing sits at.
function thingAnchor(s, t) {
  if (!t) return null;
  if (t.kind === 'patch' || t.kind === 'plot') {
    drawingBoard = 'bloom';
    const src = t.kind === 'patch' ? s.sources.find(x => x.id === t.id) : null;
    const plot = t.kind === 'plot' ? s.plots[t.i] : null;
    const w = src || plot;
    if (!w) return null;
    const q = P(w.x, w.y);
    return { x: q.x, y: q.y, r: 36 };
  }
  const geo = burrowGeom(s, mainCanvas);
  if (t.kind === 'dock') return { x: geo.ox + geo.cell * 1.4, y: geo.oy - 14, r: 30 };
  const c = cellRect(geo, t.c, t.r);
  return { x: c.x + c.size / 2, y: c.y + c.size / 2, r: c.size * .55 };
}

function canvasToPage(x, y) {
  const rect = mainCanvas.getBoundingClientRect();
  return { x: rect.left + x * rect.width / mainCanvas.width, y: rect.top + y * rect.height / mainCanvas.height, k: rect.width / mainCanvas.width };
}

function handsNote(s, kindWord) {
  if (s.freeHands > 0) return `+ wakes a napping ant (${s.freeHands} free)`;
  return myRole === 'bloom'
    ? '+ moves a forager from your quietest patch'
    : '+ moves a tender from a room that is waiting anyway';
}

function inspectorHTML(s, t, full) {
  const btn = (act, label, ok, why) => `<button type="button" data-act="${act}"${ok ? '' : ' disabled'} title="${why || ''}">${label}</button>`;
  const close = full ? '<button type="button" class="ix-close" data-act="close" aria-label="Close">×</button>' : '';
  const head = (icon, title, sub) => `${close}<div class="ix-head"><span class="ix-icon">${icon}</span><div><b>${title}</b><small>${sub}</small></div></div>`;
  const hint = full ? '' : '<p class="ix-tap">Tap for options</p>';

  if (t.kind === 'plot') {
    const plot = s.plots[t.i];
    if (!plot) return '';
    if (plot.taken) {
      const src = s.sources.find(x => x.x === plot.x && x.y === plot.y);
      return src ? inspectorHTML(s, { kind: 'patch', id: src.id }, full) : '';
    }
    const [si, sn, sw] = SOIL_TEXT[plot.soil];
    let html = head(si, 'Empty plot', `${sn} soil — whatever grows here ${sw}`);
    if (!full) return html + hint;
    const cost = s.costs.sow;
    const ok = s.compost >= cost;
    const why = ok ? '' : `needs ${cost}🟤 compost, you have ${s.compost}`;
    html += `<p class="ix-line">Sow a new patch here for <b>${cost}🟤</b> compost:</p><div class="ix-choices">`
      + btn('sow:nectar', '🌸 Flowers<small>give 🍯 nectar</small>', ok, why)
      + btn('sow:leaf', '🍃 Leaves<small>give 🍃 leaves</small>', ok, why)
      + (s.tier >= 1 ? btn('sow:resin', '🌲 Pine<small>gives 🟠 resin</small>', ok, why) : '')
      + '</div>';
    if (!ok) html += `<p class="ix-note">You have ${s.compost}🟤 — compost comes up from Burrow's gardens.</p>`;
    return html;
  }

  if (t.kind === 'patch') {
    const src = s.sources.find(x => x.id === t.id);
    if (!src) return '';
    const info = PATCH_INFO[src.type];
    const [si, sn, sw] = SOIL_TEXT[src.soil];
    let html = head(info.icon, info.name, `gives ${info.gi} ${info.good} · ${'●'.repeat(src.rich)}${'○'.repeat(3 - src.rich)} rich`);
    if (src.sprout) return html + `<p class="ix-line">Sprouting — ready in ${src.sprout} s.</p>`;
    html += `<p class="ix-line">${src.crew ? `Brings home <b>${src.rate} ${info.gi}/min</b> with ${src.crew} forager${src.crew > 1 ? 's' : ''}.` : 'Nobody is foraging here yet.'}</p>`;
    html += `<p class="ix-line">${si} ${sn} soil — ${sw}${src.favored ? ' <em>· glowing now</em>' : ''}</p>`;
    if (!full) return html + hint;
    const full2 = src.crew >= src.slots;
    const anyElse = s.freeHands > 0 || s.sources.some(x => x.id !== src.id && x.crew > 0);
    html += `<div class="ix-row"><span>Foragers</span>${btn('recall', '−', src.crew > 0, 'send one back to the doorstep')}<b>${src.crew} / ${src.slots}</b>${btn('send', '+', !full2 && anyElse, full2 ? 'full' : 'no free ants')}</div>`;
    html += `<p class="ix-note">${full2 ? 'Full. Enrich it to fit one more.' : (anyElse ? `${handsNote(s)} · one more adds about <b>+${src.gain}/min</b>` : 'No free ants — the next birth will nap on the doorstep.')}</p>`;
    if (src.rich < 3) {
      const ok = s.compost >= s.costs.enrich;
      html += `<div class="ix-actions">${btn('enrich', `✚ Enrich · ${s.costs.enrich}🟤`, ok, ok ? '' : 'not enough compost')}<small>gathers faster and fits one more forager${ok ? '' : ` · you have ${s.compost}🟤`}</small></div>`;
    } else html += '<p class="ix-note">As rich as a patch gets.</p>';
    return html;
  }

  if (t.kind === 'room') {
    const room = s.rooms.find(x => x.c === t.c && x.r === t.r);
    if (!room) return '';
    const info = ROOM_INFO[room.kind];
    const rec = s.recipes[room.kind];
    let html = head(info.icon, `${info.name}${room.deep ? ' (deep)' : ''}`, recipeText(s, room.kind));
    const one = rec.time / room.pace;
    const status = !room.tenders ? '<span class="ix-warn">Resting — it needs a tender inside.</span>'
      : room.waiting === 'nectar' || room.waiting === 'leaves' || room.waiting === 'resin'
        ? `<span class="ix-warn">Waiting for ${GOOD_ICON[room.waiting]} ${GOOD_NAME[room.waiting]} — Bloom's foragers bring it.</span>`
        : room.waiting === 'fungus' ? '<span class="ix-warn">Waiting for 🍄 mushrooms — a garden makes them.</span>'
          : room.waiting === 'honey' ? '<span class="ix-warn">Waiting for honey.</span>'
            : room.waiting && room.waiting.startsWith('space:') ? `<span class="ix-warn">The ${room.waiting === 'space:fungus' ? 'mushroom' : 'honey'} shelf is full — something has to use them first.</span>`
              : room.active ? `Working · ${Math.round(room.progress * 100)}% of this batch` : 'Starting…';
    html += `<p class="ix-line">${status}</p>`;
    html += `<p class="ix-line">One batch: <b>${minutes(one)}</b> with 1 tender, ${minutes(one / s.secondTender)} with 2${room.bonus ? ` · +${room.bonus}% from neighbours` : ''}</p>`;
    if (!full) return html + hint;
    const okAdd = room.tenders < room.cap && (s.freeHands > 0 || true);
    html += `<div class="ix-row"><span>Tenders</span>${btn('recall', '−', room.tenders > 0, 'send one back to the doorstep')}<b>${room.tenders} / ${room.cap}</b>${btn('send', '+', okAdd, 'full')}</div>`;
    html += `<p class="ix-note">${room.tenders >= room.cap ? 'Full.' : handsNote(s)}</p>`;
    if (s.tier >= 2 && !room.deep) {
      const ok = canAfford(s, s.costs.deepen);
      html += `<div class="ix-actions">${btn('deepen', `⬇ Deepen · ${costText(s.costs.deepen)}`, ok)}<small>two batches side by side, room for four tenders</small></div>`;
    }
    return html;
  }

  if (t.kind === 'dig') {
    let html = head('⛏', 'Dig a new room here', `${s.room.used} of ${s.room.cap} chambers used`);
    if (!full) return html + '<p class="ix-tap">Tap to choose a room</p>';
    const capOk = s.room.used < s.room.cap;
    const opt = (kind, label) => {
      const cost = s.costs[kind];
      const ok = capOk && canAfford(s, cost);
      return btn('dig:' + kind, `${label}<small>${recipeText(s, kind)}</small><small class="ix-cost">costs ${costText(cost)}</small>`, ok,
        !capOk ? 'no free chamber' : (ok ? '' : `needs ${costText(cost)}`));
    };
    html += '<div class="ix-choices">' + opt('garden', '🍄 Garden') + opt('nursery', '♡ Nursery')
      + (s.tier >= 1 ? opt('honey', '🏺 Honey pot') : '') + '</div>';
    html += `<p class="ix-note">${capOk ? 'Gardens beside nurseries make them faster. Every room needs a tender.' : 'All chambers are used — more ants open more.'}</p>`;
    return html;
  }

  if (t.kind === 'dock') {
    const queued = ['nectar', 'leaves', 'resin'].filter(g => s.dock[g]).map(g => `${GOOD_ICON[g]}${s.dock[g]}`).join(' ') || 'nothing';
    let html = head('📦', 'The dock', 'goods come down here, compost goes up');
    html += `<p class="ix-line">Waiting at the dock: <b>${queued}</b> · compost below: <b>${s.nestCompost}🟤</b></p>`;
    if (!full) return html + hint;
    html += `<div class="ix-row"><span>Dock crew</span>${btn('dock-', '−', s.dockCrew.used > 0)}<b>${s.dockCrew.used} / ${s.dockCrew.cap}</b>${btn('dock+', '+', s.dockCrew.used < s.dockCrew.cap)}</div>`;
    html += `<p class="ix-note">Each dock hand carries about 7 goods a minute. Add one when goods queue here.</p>`;
    return html;
  }
  return '';
}

function renderInspector(s) {
  const box = $('inspector');
  const t = inspect || (canHover ? peek : null);
  if (!s || !t || s.waiting || s.paused || boardRole(s) !== myRole) { box.classList.add('hidden'); inspectorKey = ''; return; }
  const html = inspectorHTML(s, t, !!inspect);
  if (!html) { if (inspect) inspect = null; box.classList.add('hidden'); inspectorKey = ''; return; }
  if (html !== inspectorKey) { box.innerHTML = html; inspectorKey = html; }
  box.classList.toggle('peek', !inspect);
  box.classList.remove('hidden');
  placeNear(box, thingAnchor(s, t));
}

// Put a floating card beside a canvas spot, never on top of it.
function placeNear(box, a) {
  if (!a) return;
  const stage = $('stage').getBoundingClientRect();
  const p = canvasToPage(a.x, a.y);
  const r = a.r * p.k;
  const w = box.offsetWidth, h = box.offsetHeight;
  let x = p.x + r + 12;
  if (x + w > window.innerWidth - 8) x = p.x - r - 12 - w;
  if (x < 8) x = Math.max(8, Math.min(window.innerWidth - w - 8, p.x - w / 2));
  let y = p.y - h / 2;
  if (x === Math.max(8, Math.min(window.innerWidth - w - 8, p.x - w / 2))) y = p.y + r + 10 > window.innerHeight - h - 8 ? p.y - r - 10 - h : p.y + r + 10;
  y = Math.max(stage.top + 4, Math.min(window.innerHeight - h - 8, y));
  box.style.left = `${x - stage.left}px`;
  box.style.top = `${y - stage.top}px`;
}

$('inspector').addEventListener('pointerdown', event => {
  const b = event.target.closest('[data-act]');
  if (!b || b.disabled || !curr) return;
  event.preventDefault();
  const act = b.dataset.act;
  const t = inspect;
  if (act === 'close') { inspect = null; renderInspector(curr); snd.tap(); return; }
  if (!t) return;
  const target = t.kind === 'patch' ? { kind: 'patch', id: t.id } : (t.kind === 'room' ? { kind: 'room', c: t.c, r: t.r } : null);
  const a = thingAnchor(curr, t);
  const say = text => { if (a) floatText(a.x, a.y - a.r - 6, text); };
  if (act === 'send' && target) { cmd({ type: 'send', target }); coachSent++; snd.send(); say(myRole === 'bloom' ? 'a forager heads out' : 'a tender heads in'); }
  else if (act === 'recall' && target) { cmd({ type: 'recall', target }); snd.home(); say('back to the doorstep'); }
  else if (act === 'enrich') { cmd({ type: 'enrich', id: t.id }); snd.grow(); if (a) puff(a.x, a.y, '#e1c367', 14); say('richer'); }
  else if (act.startsWith('sow:')) { cmd({ type: 'sow', plot: t.i, good: act.slice(4) }); snd.grow(); if (a) puff(a.x, a.y, '#9fbd77', 14); say('sown'); }
  else if (act.startsWith('dig:')) { cmd({ type: 'room', kind: act.slice(4), c: t.c, r: t.r }); snd.grow(); if (a) puff(a.x, a.y, '#dcb46c', 12); inspect = null; }
  else if (act === 'deepen') { cmd({ type: 'deepen', c: t.c, r: t.r }); snd.grow(); if (a) puff(a.x, a.y, '#e7c98a', 12); }
  else if (act === 'dock+') { cmd({ type: 'send', target: { kind: 'dock' } }); coachSent++; snd.send(); }
  else if (act === 'dock-') { cmd({ type: 'recall', target: { kind: 'dock' } }); snd.home(); }
  renderInspector(curr);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && inspect) { inspect = null; renderInspector(curr); } });

function sourceHit(s, q) {
  let best = null, bd = 40;
  for (const src of s.sources) {
    const p = P(src.x, src.y);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { best = src; bd = d; }
  }
  return best;
}
function plotHit(s, q) {
  let best = null, bd = 36;
  for (const plot of s.plots) {
    if (plot.taken) continue;
    const p = P(plot.x, plot.y);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { best = plot; bd = d; }
  }
  return best;
}

mainCanvas.addEventListener('pointermove', event => {
  if (!curr || !myRole) return;
  const q = canvasXY(event);
  hoverScreen = q;
  if (boardRole(curr) === 'bloom') {
    drawingBoard = 'bloom';
    hoverWorld = inverseWorld(q.x, q.y);
  } else {
    const geo = burrowGeom(curr, mainCanvas);
    hoverCell = { c: Math.floor((q.x - geo.ox) / geo.cell), r: Math.floor((q.y - geo.oy) / geo.cell) };
  }
  if (event.pointerType === 'mouse' && tool !== 'work') {
    const t = thingAt(curr, q);
    if (!sameThing(t, peek)) { peek = t; renderInspector(curr); }
    mainCanvas.style.cursor = t ? 'pointer' : 'default';
  }
});
mainCanvas.addEventListener('pointerleave', () => {
  hoverWorld = null; hoverCell = null; hoverScreen = null;
  if (peek) { peek = null; renderInspector(curr); }
});
mainCanvas.addEventListener('pointerup', event => {
  if (!curr || !myRole || curr.waiting || curr.paused) return;
  event.preventDefault();
  const q = canvasXY(event);
  if (boardRole(curr) !== myRole) { floatText(q.x, q.y - 12, 'winter — the meadow rests'); return; }
  if (myRole === 'bloom' && tool === 'work') { placeWork(q); return; }
  const t = thingAt(curr, q);
  inspect = t && !sameThing(t, inspect) ? t : null;
  if (t) snd.tap();
  renderInspector(curr);
});
mainCanvas.addEventListener('contextmenu', event => event.preventDefault());

function placeWork(q) {
  drawingBoard = 'bloom';
  const world = inverseWorld(q.x, q.y);
  cmd({ type: 'work', kind: workKind, x: Math.round(world.x), y: Math.round(world.y) });
  puff(q.x, q.y, workKind === 'hedge' ? '#7d9a63' : '#c9a06a', 13);
  snd.grow();
  resetTool();
}


// ---------- feedback particles ----------
let particles = [];
let floating = [];
let banner = null;
let lastFrameAt = performance.now();

function puff(x, y, color, count = 10) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 25 + Math.random() * 65;
    particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 25, life: .55 + Math.random() * .65, color, size: 2 + Math.random() * 2.5 });
  }
}
function confetti(count = 50) {
  const colors = ['#e5c45e', '#dc9fb4', '#83a56f', '#90749b', '#f3eee0'];
  for (let i = 0; i < count; i++) {
    particles.push({ x: Math.random() * mainCanvas.width, y: -10 - Math.random() * 45, vx: (Math.random() - .5) * 45, vy: 65 + Math.random() * 100, life: 1.5 + Math.random() * 1.7, color: colors[i % colors.length], size: 2 + Math.random() * 3 });
  }
}
function floatText(x, y, text, color = '#fffdf3') { floating.push({ x, y, text, color, life: 1.35 }); }
function showBanner(text, life = 2.7) { banner = { text, life, maxLife: life }; }

function drawFeedback(dt) {
  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 70 * dt; p.life -= dt;
    ctx.globalAlpha = clamp01(p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  particles = particles.filter(p => p.life > 0);
  ctx.textAlign = 'center';
  for (const f of floating) {
    f.y -= 24 * dt; f.life -= dt;
    ctx.globalAlpha = clamp01(f.life);
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.strokeStyle = 'rgba(38, 43, 34, .72)'; ctx.lineWidth = 4;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  floating = floating.filter(f => f.life > 0);
  if (banner) {
    banner.life -= dt;
    const fade = Math.min(1, banner.life, (banner.maxLife - banner.life) * 3 + .2);
    ctx.globalAlpha = clamp01(fade);
    ctx.font = `${canvas.width < 650 ? 19 : 24}px Georgia, serif`;
    const w = Math.min(canvas.width - 30, ctx.measureText(banner.text).width + 34);
    ctx.fillStyle = 'rgba(45, 61, 48, .8)';
    roundRect(canvas.width / 2 - w / 2, canvas.height * .2 - 25, w, 38, 19); ctx.fill();
    ctx.fillStyle = '#fffbed';
    ctx.fillText(banner.text, canvas.width / 2, canvas.height * .2);
    if (banner.life <= 0) banner = null;
  }
  ctx.globalAlpha = 1;
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }

function interpolatedState() {
  if (!curr) return null;
  if (!prev) return curr;
  const span = Math.max(1, currAt - prevAt);
  const t = Math.min(1, (performance.now() - currAt) / span);
  const old = new Map(prev.ants.map(a => [a.i, a]));
  return {
    ...curr,
    ants: curr.ants.map(ant => {
      const o = old.get(ant.i);
      if (!o || o.s !== ant.s) return ant;
      return { ...ant, x: o.x + (ant.x - o.x) * t, y: o.y + (ant.y - o.y) * t };
    }),
  };
}

function drawBoard(board, s, now) {
  drawingBoard = board;
  if (board === 'bloom') drawBloom(s, now);
  else drawBurrow(s, now);
}

let miniAt = 0;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min(.08, (now - lastFrameAt) / 1000);
  lastFrameAt = now;
  ambientHum(now);
  const state = interpolatedState();
  if (!state || !myRole) return;
  const board = boardRole(state);
  if (board !== mainBoard) layoutCanvas();
  canvas = mainCanvas; ctx = mainCtx; drawingMini = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBoard(board, state, now);
  if (board === myRole) drawSpotlight(state, now);
  drawFeedback(dt);

  // The partner's half, a little slower to save the battery.
  if (now - miniAt > 90) {
    miniAt = now;
    canvas = miniCanvas; ctx = miniCtx; drawingMini = true;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawBoard(board === 'bloom' ? 'burrow' : 'bloom', state, now);
    canvas = mainCanvas; ctx = mainCtx; drawingMini = false;
  }
}
requestAnimationFrame(frame);

// ---------- Bloom rendering ----------
const DOCK = { x: 975, y: 310 };
const SOIL_ICON = { sunny: '☀', damp: '☂', sheltered: '❧' };
const SOIL_COLOR = { sunny: 'rgba(240,214,128,', damp: 'rgba(150,190,205,', sheltered: 'rgba(130,150,96,' };

function drawBloom(s, now) {
  const seasonName = s.seasons[s.seasonIdx].name;
  drawMeadowGround(seasonName, now);
  drawMeadowMotes(seasonName, now);
  drawLandmarks(s, 'meadow');
  drawWorks(s, now);
  for (const src of s.sources) if (src.crew > 0) drawScentTrail(s, src, seasonName, now);
  if (!drawingMini && tool === 'work') drawWorkGuide(s, now);
  for (const plot of s.plots) if (!plot.taken) drawPlot(plot, now);
  for (const src of s.sources) drawSource(s, src, now);
  drawMeadowDock(s, seasonName, now);
  drawOutsideAnts(s);
  if (s.raining) drawRain();
}

function drawMeadowGround(seasonName, now) {
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  if (seasonName === 'Winter') { grad.addColorStop(0, '#d8e2dc'); grad.addColorStop(1, '#bdcdbf'); }
  else if (seasonName === 'Autumn') { grad.addColorStop(0, '#aab87a'); grad.addColorStop(1, '#899d68'); }
  else {
    grad.addColorStop(0, seasonName === 'Summer' ? '#aac57c' : '#a9c78b');
    grad.addColorStop(1, seasonName === 'Summer' ? '#89ae68' : '#8db175');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 18; i++) {
    const q = P(35 + (i * 173) % 900, 25 + (i * 109) % 550);
    ctx.fillStyle = seasonName === 'Winter' ? 'rgba(255,255,255,.12)' : (i % 2 ? 'rgba(57,103,57,.045)' : 'rgba(255,250,205,.045)');
    ctx.beginPath(); ctx.arc(q.x, q.y, 32 + (i % 5) * 12, 0, Math.PI * 2); ctx.fill();
  }
  if (drawingMini) return;
  ctx.lineWidth = 1;
  for (let i = 0; i < 125; i++) {
    const q = P(18 + (i * 83) % 930, 15 + (i * 137) % 585);
    const sway = Math.sin(now / 1250 + i) * 1.5;
    ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(92,115,98,.16)' : 'rgba(49,92,48,.18)';
    ctx.beginPath(); ctx.moveTo(q.x, q.y + 3); ctx.quadraticCurveTo(q.x + sway, q.y, q.x + sway * 1.4, q.y - 5); ctx.stroke();
  }
}

function drawMeadowMotes(seasonName, now) {
  if (drawingMini) return;
  if (seasonName === 'Winter') {
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    for (let i = 0; i < 24; i++) {
      const x = (i * 83 + now / (25 + i % 5)) % canvas.width;
      const y = (i * 149 + now / (18 + i % 4)) % canvas.height;
      ctx.beginPath(); ctx.arc(x, y, 1 + i % 2, 0, Math.PI * 2); ctx.fill();
    }
    return;
  }
  for (let i = 0; i < 12; i++) {
    const x = (i * 197 + Math.sin(now / 1700 + i) * 25 + canvas.width) % canvas.width;
    const y = (i * 113 + Math.cos(now / 1450 + i * .7) * 18 + canvas.height) % canvas.height;
    ctx.fillStyle = `rgba(250,226,130,${.18 + .18 * (1 + Math.sin(now / 500 + i)) / 2})`;
    ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
  }
}

function trailCurve(from, source) {
  const a = P(from.x, from.y);
  const b = P(source.x, source.y);
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const bend = Math.min(45, length * .1) * (source.id % 2 ? 1 : -1);
  return { a, b, cx: (a.x + b.x) / 2 - dy / length * bend, cy: (a.y + b.y) / 2 + dx / length * bend };
}
function pathCurve(curve) {
  ctx.beginPath();
  ctx.moveTo(curve.a.x, curve.a.y);
  ctx.quadraticCurveTo(curve.cx, curve.cy, curve.b.x, curve.b.y);
}
function drawScentTrail(s, source, seasonName, now) {
  const station = s.works.find(w => w.kind === 'waystation' && Math.hypot(w.x - source.x, w.y - source.y) <= w.r);
  const curve = trailCurve(station || DOCK, source);
  ctx.lineCap = 'round';
  ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(103,89,116,.3)' : `rgba(102,72,118,${.42 + source.crew * .08})`;
  ctx.lineWidth = 3 + source.crew * 1.6;
  pathCurve(curve); ctx.stroke();
  if (drawingMini) return;
  ctx.save();
  ctx.setLineDash([2.5, 13]);
  ctx.lineDashOffset = -now / 42;
  ctx.strokeStyle = 'rgba(250,238,207,.75)';
  ctx.lineWidth = 2.1;
  pathCurve(curve); ctx.stroke();
  ctx.restore();
}

function drawPlot(plot, now) {
  const q = P(plot.x, plot.y);
  const sowing = !drawingMini && ((inspect && inspect.kind === 'plot' && inspect.i === plot.i) || (peek && peek.kind === 'plot' && peek.i === plot.i));
  const pulse = .5 + .5 * Math.sin(now / 300 + plot.i);
  ctx.fillStyle = SOIL_COLOR[plot.soil] + (sowing ? .32 + pulse * .15 : .18) + ')';
  ctx.beginPath(); ctx.ellipse(q.x, q.y, 24, 17, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = sowing ? 'rgba(255,250,214,.9)' : 'rgba(80,70,50,.25)';
  ctx.lineWidth = sowing ? 2.2 : 1.3;
  ctx.setLineDash([4, 5]);
  ctx.beginPath(); ctx.ellipse(q.x, q.y, 24, 17, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = plot.favored ? '#fff3a7' : 'rgba(70,72,55,.55)';
  ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(SOIL_ICON[plot.soil], q.x, q.y + 5);
  if (!drawingMini && hoverWorld && Math.hypot(plot.x - hoverWorld.x, plot.y - hoverWorld.y) < 34) {
    drawSourceBadge(q.x, q.y + 30, `${plot.soil} plot${plot.favored ? ' · favoured now' : ''}`, true);
  }
}

function drawWorks(s, now) {
  for (const work of s.works || []) {
    const q = P(work.x, work.y);
    const hedge = work.kind === 'hedge';
    ctx.fillStyle = hedge ? 'rgba(112,148,88,.07)' : 'rgba(198,158,102,.07)';
    ctx.beginPath(); ctx.arc(q.x, q.y, work.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = hedge ? 'rgba(120,158,94,.34)' : 'rgba(198,158,102,.36)';
    ctx.lineWidth = 1.6; ctx.setLineDash([5, 7]);
    ctx.beginPath(); ctx.arc(q.x, q.y, work.r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    if (hedge) drawHedgeMark(q.x, q.y); else drawWaystationMark(q.x, q.y, work, now);
  }
}
function drawHedgeMark(x, y) {
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = ['#4f6f42', '#5f8250', '#6d8f59'][i % 3];
    ctx.beginPath(); ctx.ellipse(x + (i - 2) * 9, y + Math.abs(i - 2) * 1.5, 6, 9 - Math.abs(i - 2), 0, 0, Math.PI * 2); ctx.fill();
  }
}
function drawWaystationMark(x, y, work, now) {
  ctx.fillStyle = '#8a6547'; roundRect(x - 15, y - 9, 30, 17, 5); ctx.fill();
  ctx.fillStyle = '#2f2118'; ctx.beginPath(); ctx.ellipse(x, y, 8, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(244,221,144,${.22 + .16 * Math.sin(now / 500)})`; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < (work.cap || 0); i++) {
    const held = i < work.held;
    ctx.fillStyle = held ? '#e7c55c' : 'rgba(255,248,221,.16)';
    ctx.beginPath(); ctx.arc(x - 25 + i * 4.6, y + 15, held ? 2.6 : 1.3, 0, Math.PI * 2); ctx.fill();
  }
}
function drawWorkGuide(s, now) {
  if (!hoverWorld) return;
  const pulse = .5 + .5 * Math.sin(now / 260);
  const q = P(hoverWorld.x, hoverWorld.y);
  const radius = s.workRadius || 190;
  const covered = s.sources.filter(src => Math.hypot(src.x - hoverWorld.x, src.y - hoverWorld.y) <= radius);
  ctx.fillStyle = `rgba(198,158,102,${.05 + pulse * .06})`;
  ctx.beginPath(); ctx.arc(q.x, q.y, radius, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(210,168,106,.85)'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
  ctx.beginPath(); ctx.arc(q.x, q.y, radius, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  for (const src of covered) {
    const p = P(src.x, src.y);
    ctx.strokeStyle = 'rgba(255,250,214,.9)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(p.x, p.y, 28, 0, Math.PI * 2); ctx.stroke();
  }
  drawSourceBadge(q.x, q.y - 30, covered.length ? `covers ${covered.length} patches` : 'covers nothing yet', true);
}

function drawSource(s, source, now) {
  const q = P(source.x, source.y);
  const hovered = !drawingMini && hoverWorld && Math.hypot(source.x - hoverWorld.x, source.y - hoverWorld.y) < 34;
  const pulse = .5 + .5 * Math.sin(now / 330 + source.id);
  const askedFor = (askGlow[source.type === 'leaf' ? 'leaves' : source.type] || 0) > performance.now();

  if (source.favored) {
    ctx.fillStyle = `rgba(255,221,112,${.1 + pulse * .11})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, 36 + pulse * 3, 0, Math.PI * 2); ctx.fill();
  }
  if (askedFor) {
    ctx.strokeStyle = `rgba(255,247,205,${.4 + pulse * .45})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(q.x, q.y, 33 + pulse * 4, 0, Math.PI * 2); ctx.stroke();
  }

  if (source.sprout > 0) {
    ctx.strokeStyle = '#55764f'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(q.x, q.y + 9); ctx.lineTo(q.x, q.y - 4); ctx.stroke();
    ctx.fillStyle = '#789866';
    ctx.beginPath(); ctx.ellipse(q.x - 5, q.y - 5, 6, 3, -.45, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(q.x + 5, q.y - 5, 6, 3, .45, 0, Math.PI * 2); ctx.fill();
    drawSourceBadge(q.x, q.y + 27, `sprouting ${source.sprout}s`, false);
    return;
  }

  // The ring settles by itself: full when the patch is quiet, paler as more
  // foragers share it. Nothing to rotate, only a picture of crowding.
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(40,52,38,.18)';
  ctx.beginPath(); ctx.arc(q.x, q.y, 25, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = source.fill > .7 ? '#f2d06b' : (source.fill > .5 ? '#9fbd77' : '#cf9463');
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(q.x, q.y, 25, -Math.PI / 2, -Math.PI / 2 + source.fill * Math.PI * 2); ctx.stroke();
  ctx.lineCap = 'butt';

  if (source.type === 'nectar') drawFlowerPatch(q.x, q.y, source, now);
  else if (source.type === 'leaf') drawLeafPatch(q.x, q.y, source);
  else drawPinePatch(q.x, q.y, source);

  // Richness pips.
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < source.rich ? '#fff3b0' : 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.arc(q.x - 8 + i * 8, q.y + 17, 2.4, 0, Math.PI * 2); ctx.fill();
  }

  // Crew badge with a − to send one home.
  const crewText = `🐜 ${source.crew}/${source.slots}`;
  ctx.font = '700 10px system-ui, sans-serif';
  const w = 44;
  ctx.fillStyle = source.crew ? 'rgba(55,75,57,.85)' : 'rgba(255,251,231,.72)';
  roundRect(q.x + 4, q.y - 33, w, 17, 8); ctx.fill();
  ctx.fillStyle = source.crew ? '#fffceb' : '#465443'; ctx.textAlign = 'left';
  ctx.fillText(crewText, q.x + 9, q.y - 21);
  if (source.favored) {
    ctx.fillStyle = '#fff3a7';
    ctx.beginPath(); ctx.arc(q.x - 20, q.y - 18, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6d5a27'; ctx.font = '700 10px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(SOIL_ICON[source.soil], q.x - 20, q.y - 14.5);
  }
  if (drawingMini) return;
  drawSourceBadge(q.x, q.y + 34, source.crew ? `${source.rate}/min` : 'tap me', false);
}

function drawFlowerPatch(x, y, source, now) {
  const n = source.rich + 1;
  for (let f = 0; f < n; f++) {
    const ox = (f - (n - 1) / 2) * 10;
    const oy = f % 2 ? -4 : 3;
    for (let p = 0; p < 5; p++) {
      const angle = p / 5 * Math.PI * 2 + now / 9000 + f;
      ctx.fillStyle = f % 2 ? '#e8a9c0' : '#f0c0cc';
      ctx.beginPath(); ctx.arc(x + ox + Math.cos(angle) * 4.6, y + oy + Math.sin(angle) * 4.6, 4.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#edc85a';
    ctx.beginPath(); ctx.arc(x + ox, y + oy, 3.6, 0, Math.PI * 2); ctx.fill();
  }
}
function drawLeafPatch(x, y, source) {
  const colors = ['#5d7c4e', '#78905c', '#9a8650', '#607a45'];
  const n = 3 + source.rich;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[(i + source.id) % colors.length];
    ctx.save();
    ctx.translate(x + (i - (n - 1) / 2) * 4.5, y + Math.abs(i - (n - 1) / 2) * 2);
    ctx.rotate(-1.2 + i * (2.4 / n));
    ctx.beginPath(); ctx.ellipse(0, 0, 11, 5.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}
function drawPinePatch(x, y, source) {
  for (let i = 0; i < source.rich; i++) {
    const ox = (i - (source.rich - 1) / 2) * 12;
    ctx.fillStyle = '#6b4a32'; ctx.fillRect(x + ox - 1.5, y + 4, 3, 7);
    ctx.fillStyle = i % 2 ? '#3f6447' : '#4d7553';
    ctx.beginPath(); ctx.moveTo(x + ox, y - 14); ctx.lineTo(x + ox + 8, y + 5); ctx.lineTo(x + ox - 8, y + 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e39a3b';
    ctx.beginPath(); ctx.arc(x + ox + 3, y - 1, 2.2, 0, Math.PI * 2); ctx.fill();
  }
}

function drawSourceBadge(x, y, text, strong) {
  ctx.font = '700 10px system-ui, sans-serif';
  const width = ctx.measureText(text).width + 12;
  ctx.fillStyle = strong ? 'rgba(55,75,57,.85)' : 'rgba(255,251,231,.74)';
  roundRect(x - width / 2, y - 10, width, 17, 8); ctx.fill();
  ctx.fillStyle = strong ? '#fffceb' : '#465443';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + 2);
}

const LANE_COLOR = { nectar: '#e7c55c', leaves: '#648052', resin: '#d98c3a' };
function drawMeadowDock(s, seasonName, now) {
  const rotated = rotateBloom();
  ctx.fillStyle = seasonName === 'Winter' ? '#aa9c85' : '#aa7d53';
  if (rotated) ctx.fillRect(0, canvas.height - 52, canvas.width, 52);
  else ctx.fillRect(canvas.width - 52, 0, 52, canvas.height);
  const q = P(DOCK.x, DOCK.y);
  ctx.fillStyle = '#8a6547';
  ctx.beginPath(); ctx.ellipse(q.x, q.y, 29, 20, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#31231a';
  ctx.beginPath(); ctx.ellipse(q.x, q.y, 20, 12.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(244,221,144,${.3 + .2 * Math.sin(now / 420)})`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(q.x, q.y, 35, 0, Math.PI * 2); ctx.stroke();

  const lane = s.dockLane || 8;
  ['nectar', 'leaves', 'resin'].forEach((type, slot) => {
    for (let i = 0; i < lane; i++) {
      const held = i < s.dock[type];
      const px = rotated ? 18 + i * 13 : canvas.width - 44 + slot * 13;
      const py = rotated ? canvas.height - 42 + slot * 13 : q.y + 45 + i * 12;
      ctx.fillStyle = held ? LANE_COLOR[type] : 'rgba(255,248,221,.13)';
      ctx.beginPath(); ctx.arc(px, py, held ? 4.3 : 1.8, 0, Math.PI * 2); ctx.fill();
    }
  });
  drawDoorstep(s, rotated ? q.x - 60 : q.x - 70, rotated ? q.y - 50 : q.y - 70, 1, now);
}

// Napping hands, curled up in the sun with a little z.
function drawDoorstep(s, x, y, scale, now) {
  const n = Math.min(12, s.doorstep);
  for (let i = 0; i < n; i++) {
    const ax = x + (i % 6) * 11 * scale;
    const ay = y + Math.floor(i / 6) * 10 * scale + Math.sin(now / 700 + i) * .8;
    drawAnt(ax, ay, 0, scale * .9);
  }
  if (n && !drawingMini) {
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.font = `700 ${Math.round(11 * scale)}px Georgia, serif`; ctx.textAlign = 'left';
    ctx.fillText('z', x + 6 * 11 * scale * .8 + Math.sin(now / 600) * 2, y - 8 - (now / 80) % 6);
    if (s.doorstep > n) ctx.fillText(`+${s.doorstep - n}`, x, y + 22 * scale);
  }
}

function drawOutsideAnts(s) {
  for (const ant of s.ants) {
    if (ant.s !== 1) continue;
    const q = P(ant.x, ant.y);
    drawAnt(q.x, q.y, ant.c, 1);
  }
  for (const runner of s.runners || []) {
    const q = P(runner.x, runner.y);
    drawAnt(q.x, q.y, runner.c, 1);
  }
}

let rainDrops = [];
function drawRain() {
  while (rainDrops.length < 65) rainDrops.push({ x: Math.random() * 1000, y: Math.random() * 1000, speed: 4 + Math.random() * 4 });
  ctx.strokeStyle = 'rgba(206,226,235,.52)'; ctx.lineWidth = 1.2;
  for (const drop of rainDrops) {
    if (!drawingMini) { drop.y += drop.speed; drop.x -= 1; }
    if (drop.y > canvas.height) { drop.y = -10; drop.x = Math.random() * canvas.width; }
    ctx.beginPath(); ctx.moveTo(drop.x, drop.y); ctx.lineTo(drop.x - 3, drop.y + 11); ctx.stroke();
  }
}

// Landmarks: every finished project leaves something you can see.
const LANDMARK_SPOT = {
  meadow: { clover: [70, 560], heap: [160, 585], root: [905, 120], barrel: [520, 40], terrace: [70, 40], royal: [880, 560] },
  nest: { root: [1.6, -0.9], gallery: [7.5, 12.4], table: [7, 1.2], heap: [8.4, 4.2], royal: [5, 1.1], clover: [2.6, -0.9], barrel: [6.5, -0.9], terrace: [8.6, -0.9] },
};
const LANDMARK_ICON = { clover: '☘', heap: '❦', root: '⌇', barrel: '☂', terrace: '☀', gallery: '⛏', table: '⌓', royal: '♛' };
function drawLandmarks(s, where) {
  const seen = new Set();
  for (const l of s.landmarks || []) {
    if (seen.has(l.key)) continue;
    seen.add(l.key);
    const count = s.landmarks.filter(x => x.key === l.key).length;
    let x, y;
    if (where === 'meadow') {
      const spot = LANDMARK_SPOT.meadow[l.key];
      if (!spot) continue;
      const q = P(spot[0], spot[1]); x = q.x; y = q.y;
    } else {
      const spot = LANDMARK_SPOT.nest[l.key];
      if (!spot) continue;
      const geo = burrowGeom(s, canvas);
      x = geo.ox + spot[0] * geo.cell; y = geo.oy + spot[1] * geo.cell;
    }
    ctx.fillStyle = 'rgba(255,248,220,.78)';
    ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(160,120,60,.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#6b5428'; ctx.font = '15px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText(LANDMARK_ICON[l.key] || '✦', x, y + 5);
    if (count > 1) { ctx.font = '700 9px system-ui'; ctx.fillText(`×${count}`, x + 14, y - 10); }
  }
}

// ---------- Burrow rendering ----------
// The nest view zooms to what has been dug (plus room to grow), so a young
// colony is drawn large enough to tap and a deep one still fits.
function burrowGeom(s, cv) {
  const c = cv || canvas;
  let deepest = 3;
  s.grid.forEach((row, r) => { if (row.replace(/#/g, '').length) deepest = r; });
  for (const b of s.builds) deepest = Math.max(deepest, b.r);
  const rows = Math.min(s.gridDim.rows, Math.max(7, deepest + 3));
  const cell = Math.floor(Math.min((c.width - 20) / s.gridDim.cols, (c.height - 70) / rows));
  return { cell, ox: Math.floor((c.width - cell * s.gridDim.cols) / 2), oy: 58 };
}

function drawBurrow(s, now) {
  const geo = burrowGeom(s, canvas);
  drawEarth(s, geo, now);
  drawCaveNetwork(s, geo);
  if (!drawingMini) drawBuildFrontiers(s, geo, now);
  drawRoomLinks(s, geo);
  drawRooms(s, geo, now);
  drawBuildOrders(s, geo, now);
  drawHearth(s, geo, now);
  drawLandmarks(s, 'nest');
  drawInsideAnts(s, geo);
  drawBurrowDock(s, geo, now);
  if (!drawingMini) drawBurrowHover(s, geo);
}

function drawEarth(s, geo, now) {
  const seasonName = s.seasons[s.seasonIdx].name;
  ctx.fillStyle = seasonName === 'Winter' ? '#dce6e6' : (s.raining ? '#9eb6bc' : '#c7d7c0');
  ctx.fillRect(0, 0, canvas.width, geo.oy);
  const grad = ctx.createLinearGradient(0, geo.oy, 0, canvas.height);
  grad.addColorStop(0, '#9b7654'); grad.addColorStop(.45, '#7e5b43'); grad.addColorStop(1, '#604332');
  ctx.fillStyle = grad;
  ctx.fillRect(0, geo.oy, canvas.width, canvas.height - geo.oy);
  ctx.fillStyle = seasonName === 'Winter' ? '#b6c5b8' : '#718d5b';
  ctx.fillRect(0, geo.oy - 5, canvas.width, 7);
  if (drawingMini) return;
  ctx.strokeStyle = seasonName === 'Winter' ? '#8ba08d' : '#587548';
  for (let x = 4; x < canvas.width; x += 9) {
    ctx.beginPath(); ctx.moveTo(x, geo.oy - 3); ctx.lineTo(x + Math.sin(x + now / 900) * 2, geo.oy - 10 - x % 5); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(62,41,29,.13)'; ctx.lineWidth = 1.3;
  for (let r = 0; r < 7; r++) {
    const y = geo.oy + 55 + r * 88;
    ctx.beginPath(); ctx.moveTo(0, y);
    for (let x = 0; x <= canvas.width; x += 35) ctx.lineTo(x, y + Math.sin(x / 55 + r) * 6);
    ctx.stroke();
  }
}

function isDug(s, c, r) {
  return r >= 0 && c >= 0 && r < s.gridDim.rows && c < s.gridDim.cols && s.grid[r][c] !== '#';
}
function cellRect(geo, c, r) { return { x: geo.ox + c * geo.cell, y: geo.oy + r * geo.cell, size: geo.cell }; }

function drawCaveNetwork(s, geo) {
  for (let r = 0; r < s.gridDim.rows; r++) {
    for (let c = 0; c < s.gridDim.cols; c++) {
      if (!isDug(s, c, r)) continue;
      const { x, y, size } = cellRect(geo, c, r);
      ctx.fillStyle = '#49362c';
      roundRect(x + 4, y + 4, size - 8, size - 8, size * .28); ctx.fill();
      if (isDug(s, c + 1, r)) ctx.fillRect(x + size / 2, y + size * .28, size, size * .44);
      if (isDug(s, c, r + 1)) ctx.fillRect(x + size * .28, y + size / 2, size * .44, size);
    }
  }
}

function frontierCells(s, ignoreCap) {
  const cells = [];
  if (s.room.used >= s.room.cap && !ignoreCap) return cells;
  const building = new Set(s.builds.map(b => `${b.c},${b.r}`));
  for (let r = 2; r < s.gridDim.rows; r++) for (let c = 0; c < s.gridDim.cols; c++) {
    if ((c === 4 && r === 2) || building.has(`${c},${r}`)) continue;
    if (s.grid[r][c] !== '#') { if (s.grid[r][c] === '.') cells.push({ c, r }); continue; }
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => isDug(s, c + dc, r + dr))) cells.push({ c, r });
  }
  return cells;
}

const ROOM_TINT = { garden: [154, 181, 111], nursery: [222, 153, 178], honey: [220, 180, 108] };
// Diggable edges are always faintly visible, so "where can I build?" never
// depends on picking a tool first; the hovered or chosen one lights up.
function drawBuildFrontiers(s, geo, now) {
  const pulse = .5 + .5 * Math.sin(now / 520);
  for (const f of frontierCells(s)) {
    const { x, y, size } = cellRect(geo, f.c, f.r);
    const on = (inspect && inspect.kind === 'dig' && inspect.c === f.c && inspect.r === f.r)
      || (peek && peek.kind === 'dig' && peek.c === f.c && peek.r === f.r);
    ctx.fillStyle = `rgba(232,206,150,${on ? .22 : .04 + pulse * .04})`;
    roundRect(x + 4, y + 4, size - 8, size - 8, size * .25); ctx.fill();
    ctx.strokeStyle = on ? 'rgba(255,240,200,.9)' : 'rgba(232,206,150,.38)';
    ctx.lineWidth = on ? 2 : 1.2; ctx.setLineDash([3, 5]);
    roundRect(x + 6, y + 6, size - 12, size - 12, size * .2); ctx.stroke();
    ctx.setLineDash([]);
    if (on) { ctx.fillStyle = 'rgba(255,240,200,.85)'; ctx.font = `${Math.floor(size * .3)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('⛏', x + size / 2, y + size * .62); }
  }
}

function drawRoomLinks(s, geo) {
  const byCell = new Map(s.rooms.map(room => [`${room.c},${room.r}`, room]));
  ctx.lineCap = 'round';
  for (const room of s.rooms) {
    if (room.kind !== 'garden') continue;
    const a = cellRect(geo, room.c, room.r);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dc && !dr) continue;
      const o = byCell.get(`${room.c + dc},${room.r + dr}`);
      if (!o || o.kind === 'honey') continue;
      if (o.kind === 'garden' && (dc < 0 || (dc === 0 && dr < 0))) continue;
      const b = cellRect(geo, o.c, o.r);
      ctx.strokeStyle = o.kind === 'nursery' ? 'rgba(225,164,184,.34)' : 'rgba(174,202,126,.32)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(a.x + a.size / 2, a.y + a.size / 2); ctx.lineTo(b.x + b.size / 2, b.y + b.size / 2); ctx.stroke();
    }
  }
}

function drawRooms(s, geo, now) {
  const deepening = !drawingMini && tool === 'deepen';
  for (const room of s.rooms) {
    const { x, y, size } = cellRect(geo, room.c, room.r);
    const cx = x + size / 2, cy = y + size / 2;
    const [tr, tg, tb] = ROOM_TINT[room.kind];
    if (room.glow) {
      ctx.fillStyle = `rgba(${tr},${tg},${tb},.22)`;
      ctx.beginPath(); ctx.arc(cx, cy, size * .6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = room.kind === 'garden' ? '#46533b' : (room.kind === 'nursery' ? '#63454b' : '#5e4b34');
    roundRect(x + 5, y + 5, size - 10, size - 10, size * .3); ctx.fill();
    ctx.strokeStyle = `rgba(${tr},${tg},${tb},.8)`;
    ctx.lineWidth = room.deep ? 3.2 : 1.8;
    roundRect(x + 6, y + 6, size - 12, size - 12, size * .28); ctx.stroke();
    if (room.deep) { ctx.lineWidth = 1; roundRect(x + 10, y + 10, size - 20, size - 20, size * .24); ctx.stroke(); }
    if (deepening && !room.deep) {
      ctx.strokeStyle = `rgba(255,240,190,${.5 + .4 * Math.sin(now / 260)})`; ctx.lineWidth = 2; ctx.setLineDash([3, 4]);
      roundRect(x + 2, y + 2, size - 4, size - 4, size * .3); ctx.stroke(); ctx.setLineDash([]);
    }

    if (room.kind === 'garden') drawGardenRoom(room, cx, cy, size, now);
    else if (room.kind === 'nursery') drawNurseryRoom(room, cx, cy, size);
    else drawHoneyRoom(room, cx, cy, size);

    room.batches.forEach((b, i) => {
      if (!b.a) return;
      ctx.strokeStyle = room.kind === 'garden' ? '#bfd68f' : (room.kind === 'nursery' ? '#edb1c6' : '#ecc779');
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, size * (.39 - i * .07), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * b.p);
      ctx.stroke();
    });

    // Tender badge: how many hands are here, of how many the room takes.
    ctx.fillStyle = room.tenders ? 'rgba(255,246,222,.92)' : 'rgba(255,210,170,.85)';
    roundRect(x + 6, y + 4, size * .5, 13, 6); ctx.fill();
    ctx.fillStyle = '#4c3a2c'; ctx.font = `700 ${Math.max(8, Math.floor(size * .18))}px system-ui`; ctx.textAlign = 'left';
    ctx.fillText(`🐜${room.tenders}/${room.cap}`, x + 8, y + 14);
    if (room.bonus > 0) {
      ctx.fillStyle = `rgb(${tr + 30},${tg + 30},${tb + 30})`;
      ctx.font = `700 ${Math.max(7, Math.floor(size * .14))}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(`+${room.bonus}%`, cx, y + size - 8);
    }
    if (room.waiting) drawWaitingIcon(room.waiting, cx, cy, size, now);
  }
}

function drawGardenRoom(room, cx, cy, size, now) {
  const growth = room.active ? Math.max(.2, room.progress) : .22;
  const count = room.active ? 3 : 2;
  for (let i = 0; i < count; i++) {
    const x = cx + (i - (count - 1) / 2) * size * .19;
    const height = size * (.1 + .13 * growth) * (i === 1 ? 1.2 : .9);
    ctx.strokeStyle = '#d9d2b6'; ctx.lineWidth = Math.max(1.3, size * .035);
    ctx.beginPath(); ctx.moveTo(x, cy + size * .18); ctx.lineTo(x, cy + size * .18 - height); ctx.stroke();
    ctx.fillStyle = room.active ? '#ac87a2' : '#80706f';
    ctx.beginPath(); ctx.arc(x, cy + size * .18 - height, size * (.07 + .035 * growth), Math.PI, 0); ctx.fill();
  }
}
function drawNurseryRoom(room, cx, cy, size) {
  const count = room.active ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const x = cx + (i - (count - 1) / 2) * size * .18;
    const wobble = room.active ? room.progress * .04 : 0;
    ctx.fillStyle = room.active ? '#f6ead8' : '#b9a79d';
    ctx.beginPath(); ctx.ellipse(x, cy + size * .06, size * (.085 + wobble), size * (.13 + wobble), 0, 0, Math.PI * 2); ctx.fill();
  }
}
function drawHoneyRoom(room, cx, cy, size) {
  ctx.fillStyle = room.active ? '#e2b35a' : '#a88a5c';
  ctx.beginPath(); ctx.ellipse(cx, cy + size * .08, size * .16, size * .15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8a6a3a'; ctx.fillRect(cx - size * .09, cy - size * .1, size * .18, size * .05);
  if (room.active) {
    ctx.fillStyle = 'rgba(255,226,140,.9)';
    ctx.beginPath(); ctx.arc(cx + size * .05, cy + size * .2, size * .035, 0, Math.PI * 2); ctx.fill();
  }
}
function drawWaitingIcon(type, cx, cy, size, now) {
  const icon = type === 'tender' ? '🐜?' : (type.startsWith('space:') ? '▣' : (GOOD_ICON[type] || '…'));
  ctx.fillStyle = type === 'tender' ? `rgba(120,70,40,${.6 + .25 * Math.sin(now / 300)})` : 'rgba(47,36,31,.74)';
  ctx.beginPath(); ctx.arc(cx, cy, size * .2, 0, Math.PI * 2); ctx.fill();
  ctx.font = `${Math.floor(size * (type === 'tender' ? .2 : .26))}px sans-serif`; ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.fillText(icon, cx, cy + size * .08);
}
function drawBuildOrders(s, geo, now) {
  for (const build of s.builds) {
    const { x, y, size } = cellRect(geo, build.c, build.r);
    ctx.strokeStyle = 'rgba(255,239,205,.78)'; ctx.lineWidth = 1.7; ctx.setLineDash([4, 4]);
    ctx.lineDashOffset = -now / 100;
    roundRect(x + 6, y + 6, size - 12, size - 12, size * .2); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = `${Math.floor(size * .3)}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('⛏', x + size / 2, y + size * .6);
  }
}
function drawHearth(s, geo, now) {
  const { x, y, size } = cellRect(geo, 4, 2);
  const cx = x + size / 2, cy = y + size / 2;
  const glow = .5 + .5 * Math.sin(now / 600);
  const radial = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * .65);
  radial.addColorStop(0, `rgba(231,173,91,${.25 + glow * .08})`);
  radial.addColorStop(1, 'rgba(231,173,91,0)');
  ctx.fillStyle = radial; ctx.beginPath(); ctx.arc(cx, cy, size * .68, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#edc765'; ctx.font = `${Math.floor(size * .29)}px Georgia, serif`; ctx.textAlign = 'center';
  ctx.fillText('♛', cx, cy - size * .02);
  // Compost waiting below for a dock hand to carry it up.
  for (let i = 0; i < Math.min(10, s.nestCompost); i++) {
    ctx.fillStyle = '#5a3f2a';
    ctx.beginPath(); ctx.arc(x + size * .15 + (i % 5) * 5, y + size * .85 + Math.floor(i / 5) * 4, 2.4, 0, Math.PI * 2); ctx.fill();
  }
}
function drawInsideAnts(s, geo) {
  for (const ant of s.ants) {
    if (ant.s !== 0) continue;
    drawAnt(geo.ox + ant.x * geo.cell, geo.oy + ant.y * geo.cell, ant.c, geo.cell / 34);
  }
}
function drawBurrowDock(s, geo, now) {
  const x = geo.ox + geo.cell / 2;
  ctx.fillStyle = '#2d211b';
  ctx.beginPath(); ctx.ellipse(x, geo.oy - 1, geo.cell * .33, 9, 0, 0, Math.PI * 2); ctx.fill();
  let i = 0;
  for (const type of ['nectar', 'leaves', 'resin']) {
    for (let n = 0; n < s.dock[type]; n++, i++) {
      ctx.fillStyle = LANE_COLOR[type];
      ctx.beginPath(); ctx.arc(geo.ox + geo.cell * 1.1 + (i % 12) * 7, geo.oy - 16 + Math.floor(i / 12) * 7, 3, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (!drawingMini) {
    ctx.fillStyle = '#405442'; ctx.font = '800 10px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`DOCK · ${s.dockCrew.used}/${s.dockCrew.cap} crew`, geo.ox + geo.cell * 1.1, geo.oy - 28);
  }
  drawDoorstep(s, geo.ox + geo.cell * 4.2, geo.oy - 22, 1, now);
}
function drawBurrowHover(s, geo) {
  if (!hoverCell || hoverCell.c < 0 || hoverCell.r < 0 || hoverCell.c >= s.gridDim.cols || hoverCell.r >= s.gridDim.rows) return;
  if (!s.rooms.some(r => r.c === hoverCell.c && r.r === hoverCell.r)) return;
  const { x, y, size } = cellRect(geo, hoverCell.c, hoverCell.r);
  ctx.strokeStyle = 'rgba(255,248,219,.72)'; ctx.lineWidth = 2;
  roundRect(x + 3, y + 3, size - 6, size - 6, size * .25); ctx.stroke();
}

// ---------- shared drawing helpers ----------
function drawAnt(x, y, carry, scale) {
  const s = Math.max(.75, scale || 1);
  ctx.fillStyle = '#2b211c';
  ctx.beginPath(); ctx.arc(x, y, 3.1 * s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x - 4.1 * s, y, 2.2 * s, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(38,28,23,.7)'; ctx.lineWidth = Math.max(.7, s);
  ctx.beginPath();
  ctx.moveTo(x - 1 * s, y - 2 * s); ctx.lineTo(x - 3 * s, y - 5 * s);
  ctx.moveTo(x - 1 * s, y + 2 * s); ctx.lineTo(x - 3 * s, y + 5 * s);
  ctx.stroke();
  if (carry & 1) { ctx.fillStyle = '#e8c459'; ctx.beginPath(); ctx.arc(x + 1 * s, y - 5 * s, 2.5 * s, 0, Math.PI * 2); ctx.fill(); }
  if (carry & 2) {
    ctx.fillStyle = '#78945d';
    ctx.save(); ctx.translate(x + 1 * s, y - 5 * s); ctx.rotate(-.4);
    ctx.beginPath(); ctx.ellipse(0, 0, 3.2 * s, 1.9 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  if (carry & 4) { ctx.fillStyle = '#5a3f2a'; ctx.beginPath(); ctx.arc(x + 1 * s, y - 5 * s, 2.4 * s, 0, Math.PI * 2); ctx.fill(); }
  if (carry & 8) { ctx.fillStyle = '#d98c3a'; ctx.beginPath(); ctx.arc(x + 2 * s, y - 4 * s, 2.2 * s, 0, Math.PI * 2); ctx.fill(); }
}

function roundRect(x, y, width, height, radius) {
  const r = Math.min(radius, Math.abs(width) / 2, Math.abs(height) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

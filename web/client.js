// Bloom & Burrow client, v18 "the working pantry".
// Two tiny vocabularies, one shared colony:
//   Bloom: commit one forager per trail, root favourite patches.
//   Burrow: balance storage, production rooms, and the colony-wide work shift.

'use strict';

const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);

let myRole = null;
let token = null;
let curr = null;
let prev = null;
let currAt = 0;
let prevAt = 0;
let tool = 'garden';
// Bloom's seed can go three ways: root one patch, or build a work that changes
// a whole neighbourhood. One tool at a time, cleared after every use.
let seedTool = null;   // null | 'root' | 'waystation' | 'hedge'
let portrait = false;
let hoverWorld = null;
let hoverCell = null;
let lastBarsH = -1;
let wishChoiceRenderKey = '';

const seenToasts = new Set();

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
    gain.gain.setValueAtTime(Math.max(.0001, volume), start);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(start);
    osc.stop(start + duration);
  } catch (_) { /* sound unlocks after the first gesture */ }
}

const snd = {
  tap: () => tone(430, .07, 'sine', .025),
  trail: () => { tone(330, .09, 'sine', .035); tone(495, .14, 'sine', .025, .07); },
  plant: () => { tone(390, .09, 'triangle', .035); tone(585, .17, 'sine', .035, .08); },
  tend: () => { tone(520, .08, 'sine', .035); tone(650, .12, 'sine', .03, .06); },
  birth: () => { tone(523, .12, 'sine', .05); tone(659, .12, 'sine', .05, .1); tone(784, .2, 'sine', .045, .2); },
  softBad: () => tone(185, .22, 'triangle', .025),
};

function ambientHum(now) {
  if (muted || !audio || audio.state !== 'running' || !curr || curr.waiting || curr.paused) return;
  if (now < nextHumAt) return;
  nextHumAt = now + 7500 + Math.random() * 4500;
  tone(131, 1.5, 'sine', .006);
  tone(196, 1.25, 'sine', .004, .12);
}

$('muteBtn').onclick = () => {
  muted = !muted;
  $('muteBtn').textContent = muted ? '×' : '♪';
  $('muteBtn').setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
};

document.addEventListener('pointerdown', () => {
  try {
    const ac = audioContext();
    if (ac.state === 'suspended') ac.resume();
  } catch (_) { /* unsupported */ }
}, { passive: true });

// ---------- lobby & connection ----------
async function join(role) {
  try {
    const response = await fetch('/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    if (!response.ok) {
      $(role + 'Taken').classList.remove('hidden');
      return;
    }
    const data = await response.json();
    myRole = data.role;
    token = data.token;
    document.body.dataset.role = myRole;

    const events = new EventSource('/events?token=' + encodeURIComponent(token));
    events.onmessage = event => {
      prev = curr;
      prevAt = currAt;
      curr = JSON.parse(event.data);
      currAt = performance.now();
      window.__state = curr;
      onState();
    };

    $('lobby').classList.add('hidden');
    $('topbar').classList.remove('hidden');
    $(myRole + 'Bar').classList.remove('hidden');
    $('supplyBar').classList.remove('hidden');
    $('roleInfo').textContent = myRole === 'bloom' ? '✿ Bloom' : '⌂ Burrow';

    const partnerUrl = new URL(location.origin + location.pathname);
    partnerUrl.searchParams.set('role', myRole === 'bloom' ? 'burrow' : 'bloom');
    $('shareUrl').textContent = partnerUrl.href;
    $('shareUrl').href = partnerUrl.href;

    layoutCanvas();
    setTimeout(layoutCanvas, 250);
  } catch (_) {
    const taken = $(role + 'Taken');
    taken.textContent = 'The colony could not be reached';
    taken.classList.remove('hidden');
  }
}

function cmd(obj) {
  if (!token) return;
  fetch('/cmd', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...obj }),
  }).catch(() => {});
}

$('joinBloom').onclick = () => join('bloom');
$('joinBurrow').onclick = () => join('burrow');
// Pace belongs to the colony, not to one browser: it is a shared command, so
// both players always watch the same clock.
const SPEED_LABEL = { 0.5: '½×', 1: '1×', 1.5: '1½×', 2: '2×', 3: '3×' };
function speedLabel(v) { return SPEED_LABEL[v] || `${v}×`; }

$('speedBtn').onclick = () => {
  if (!curr) return;
  const list = curr.speeds || [0.5, 1, 1.5, 2, 3];
  const at = list.indexOf(curr.speed);
  cmd({ type: 'speed', speed: list[(at + 1) % list.length] });
};

$('pauseBtn').onclick = () => cmd({ type: 'pause' });
$('resumeBtn').onclick = () => cmd({ type: 'pause' });
$('restartBtn').onclick = () => cmd({ type: 'restart' });
let restartArmed = false;
let restartArmTimer = null;
function resetRestartButton() {
  restartArmed = false;
  clearTimeout(restartArmTimer);
  const button = $('pauseRestartBtn');
  button.textContent = 'Restart this colony';
  button.classList.remove('armed');
}
$('pauseRestartBtn').onclick = () => {
  const button = $('pauseRestartBtn');
  if (!restartArmed) {
    restartArmed = true;
    button.textContent = 'Tap again to begin anew';
    button.classList.add('armed');
    clearTimeout(restartArmTimer);
    restartArmTimer = setTimeout(resetRestartButton, 4500);
    return;
  }
  restartArmed = false;
  clearTimeout(restartArmTimer);
  button.textContent = 'Restarting…';
  cmd({ type: 'restart' });
};
$('botBtn').onclick = () => cmd({ type: 'bot' });
$('copyBtn').onclick = async () => {
  const link = $('shareUrl').href;
  try {
    await navigator.clipboard.writeText(link);
    $('copyBtn').textContent = 'Copied!';
    setTimeout(() => { $('copyBtn').textContent = 'Copy link'; }, 1500);
  } catch (_) {
    $('shareUrl').focus();
  }
};

const SEED_TOOLS = [['plantBtn', 'root'], ['wayBtn', 'waystation'], ['hedgeBtn', 'hedge']];
function setSeedTool(tool) {
  seedTool = seedTool === tool ? null : tool;
  for (const [id, name] of SEED_TOOLS) $(id).classList.toggle('on', seedTool === name);
  updatePrompt();
}
for (const [id, name] of SEED_TOOLS) $(id).onclick = () => { setSeedTool(name); snd.tap(); };

for (const button of document.querySelectorAll('.room-tool')) {
  button.onclick = () => {
    tool = button.dataset.tool;
    document.querySelectorAll('.room-tool').forEach(b => b.classList.toggle('active', b === button));
    updatePrompt();
    snd.tap();
  };
}

$('focusBtn').onclick = () => {
  if (!curr) return;
  const shifts = ['garden', 'nursery', 'pantry'];
  cmd({ type: 'focus', focus: shifts[(shifts.indexOf(curr.focus) + 1) % shifts.length] });
  snd.tend();
};

$('broodBtn').onclick = () => {
  cmd({ type: 'brood' });
  snd.tend();
};

$('wishChoices').onclick = event => {
  if (myRole !== 'burrow') return;
  const button = event.target.closest('[data-wish]');
  if (!button) return;
  cmd({ type: 'wish', wish: button.dataset.wish });
  snd.tend();
};

{
  const params = new URLSearchParams(location.search);
  const wanted = params.get('role');
  if (wanted === 'bloom' || wanted === 'burrow') {
    join(wanted).then(() => {
      if (params.get('bot') && token) cmd({ type: 'bot' });
    });
  }
}

async function pollLobby() {
  if (myRole) return;
  try {
    const state = await (await fetch('/state')).json();
    for (const role of ['bloom', 'burrow']) {
      const status = state.roles[role];
      const label = $(role + 'Taken');
      label.classList.toggle('hidden', status === 'free');
      label.textContent = status === 'bot' ? 'A bot is here — take over anytime' : 'Already tended';
      $(role === 'bloom' ? 'joinBloom' : 'joinBurrow').disabled = status === 'human';
    }
    if (state.chronicle && state.chronicle.best && state.chronicle.best.score > 0) {
      const best = state.chronicle.best;
      $('chronicleLine').textContent = `✦ Best together: ${best.ants} ants · ${best.tier} · Year ${best.year}`;
      $('chronicleLine').classList.remove('hidden');
    }
  } catch (_) { /* server may be restarting */ }
  setTimeout(pollLobby, 2000);
}
pollLobby();

// ---------- state-driven interface ----------
let lastAnts = -1;
let lastMilestone = -1;
let lastPostcard = -1;
let lastSeasonIdx = -1;
let lastLedge = -1;
let lastHarvests = -1;

const SEASON_COLORS = {
  Spring: '#8ead78',
  Summer: '#d8b45c',
  Autumn: '#c9824d',
  Winter: '#91adbb',
};

function previousMilestone(milestone) {
  if (milestone <= 0) return 8;
  return milestone <= 4 ? [8, 10, 14, 20, 28][milestone] : 28 + (milestone - 4) * 10;
}

function onState() {
  const s = curr;
  const waiting = s.waiting && !s.gameOver;
  const paused = s.paused && !waiting && !s.gameOver;
  if (!paused && (restartArmed || $('pauseRestartBtn').textContent !== 'Restart this colony')) resetRestartButton();
  $('overlay').classList.toggle('hidden', !waiting && !paused && !s.gameOver);
  $('waiting').classList.toggle('hidden', !waiting);
  $('pausePanel').classList.toggle('hidden', !paused);
  $('gameover').classList.toggle('hidden', !s.gameOver);
  $('lobby').classList.add('hidden');

  $('pauseBtn').classList.toggle('on', !!s.paused);
  $('pauseBtn').textContent = s.paused ? '▶' : 'Ⅱ';
  $('pauseBtn').disabled = waiting;
  updateSpeed(s);

  const seasonName = s.seasons[s.seasonIdx].name;
  $('seasonPill').textContent = `${seasonName} · Year ${s.year}`;
  $('seasonFill').style.width = `${100 * s.seasonT / s.seasonLen}%`;
  $('seasonFill').style.background = SEASON_COLORS[seasonName];

  const out = s.ants.filter(a => a.s === 1).length;
  $('antInfo').textContent = `🐜 ${s.ants.length} → ${s.nextMilestone}`;
  const previous = previousMilestone(s.milestone);
  const growth = Math.max(0, Math.min(1, (s.ants.length - previous) / Math.max(1, s.nextMilestone - previous)));
  $('growthFill').style.width = `${growth * 100}%`;
  $('scoreInfo').textContent = `✦ ${s.score}`;

  if (seasonName === 'Winter') {
    $('flowInfo').textContent = `☾ ${s.ants.length - out} ants cozy underground`;
  } else if (s.dock.nectar + s.dock.leaves > 0) {
    $('flowInfo').textContent = `↘ ${s.dock.nectar + s.dock.leaves} gifts crossing the dock`;
  } else {
    $('flowInfo').textContent = `${out} foraging · ${s.ants.length - out} working below`;
  }

  if (myRole === 'bloom') updateBloomBar(s);
  else updateBurrowBar(s);
  updateSupplyBar(s);
  updateWishBar(s);

  if (lastAnts >= 0 && s.ants.length > lastAnts && !s.paused) {
    snd.birth();
    confetti(28);
    showBanner(`A new ant joins the colony · ${s.ants.length} 🐜`, 2.6);
  }
  if (lastMilestone >= 0 && s.milestone > lastMilestone) {
    snd.birth();
    confetti(65);
    showBanner(`✨ ${s.tier} · more room to grow`, 3.2);
  }
  if (lastSeasonIdx >= 0 && s.seasonIdx !== lastSeasonIdx && !s.paused) {
    const icon = { Spring: '❀', Summer: '☀', Autumn: '❧', Winter: '❄' }[seasonName];
    const line = seasonName === 'Winter' ? `${icon} Winter · everyone comes home` : `${icon} ${seasonName}`;
    showBanner(line, 2.2);
  }
  if (myRole === 'bloom' && lastLedge >= 0 && s.seeds.ledge > lastLedge) {
    snd.plant();
  }
  if (myRole === 'burrow' && lastHarvests >= 0 && s.stats.harvests > lastHarvests) {
    snd.tend();
  }

  if (s.postcard && s.postcard.id !== lastPostcard) showPostcard(s.postcard);
  showToasts(s.toasts);
  coachTick(s);
  updatePrompt();

  lastAnts = s.ants.length;
  lastMilestone = s.milestone;
  lastSeasonIdx = s.seasonIdx;
  lastLedge = s.seeds.ledge;
  lastHarvests = s.stats.harvests;
}

let speedRenderKey = '';
function updateSpeed(s) {
  const speed = s.speed || 1;
  $('speedBtn').textContent = speedLabel(speed);
  $('speedBtn').classList.toggle('on', speed !== 1);
  $('speedBtn').title = `Colony pace ${speedLabel(speed)} — tap to change`;

  // Same stable-node trick as the wish buttons: state streams several times a
  // second, and replacing a button mid-gesture swallows the tap.
  const list = s.speeds || [0.5, 1, 1.5, 2, 3];
  if (speedRenderKey !== list.join(',')) {
    $('speedChoices').innerHTML = list
      .map(v => `<button type="button" data-speed="${v}">${speedLabel(v)}</button>`).join('');
    speedRenderKey = list.join(',');
  }
  for (const button of $('speedChoices').children) {
    button.classList.toggle('on', +button.dataset.speed === speed);
  }
}

$('speedChoices').addEventListener('click', event => {
  const button = event.target.closest('button[data-speed]');
  if (button) cmd({ type: 'speed', speed: +button.dataset.speed });
});

function updateBloomBar(s) {
  const need = s.need === 'nectar' ? ['🍯', 'nectar'] : ['🍃', 'leaves'];
  const unrooted = s.sources.filter(source => !source.pl).length;
  const wish = s.wish && s.wish.active;
  $('needInfo').innerHTML = wish && !wish.completed
    ? `<small>${wish.title} needs next</small><b>${need[0]} ${need[1]}</b>`
    : `<small>Burrow is hoping for</small><b>${need[0]} ${need[1]}</b>`;
  const nextIcon = { Spring: '❀', Summer: '☀', Autumn: '❧', Winter: '❄' }[s.nextSeason] || '·';
  // Bloom plans against the meadow's shape, so the count of rested patches
  // waiting in reserve belongs next to the count of committed foragers.
  const ready = s.sources.filter(src => !src.active && src.tier === 'brimming').length;
  $('routeInfo').innerHTML = `<small>Next ${nextIcon} ${s.nextSeason} · ${ready} brimming</small>`
    + `<b>${s.route.used} / ${s.route.cap}</b>`;
  $('seedCount').textContent = unrooted === 0
    ? 'all 8 rooted'
    : (s.seeds.ledge > 0
      ? `${s.seeds.ledge} ready`
      : `growing ${s.seedProgress.now}/${s.seedProgress.next}`);
  const worksLeft = (s.worksCap || 0) - (s.works || []).length;
  $('plantBtn').disabled = s.seeds.ledge <= 0 || unrooted === 0;
  $('wayBtn').disabled = s.seeds.ledge <= 0 || worksLeft <= 0;
  $('hedgeBtn').disabled = s.seeds.ledge <= 0 || worksLeft <= 0;
  for (const [id, name] of SEED_TOOLS) {
    if ($(id).disabled && seedTool === name) setSeedTool(null);
  }
}

function wishGood(icon, progress, target) {
  if (!target) return '';
  return `<span class="wish-good ${progress >= target ? 'done' : ''}">${icon} ${progress}/${target}</span>`;
}

function updateWishBar(s) {
  const bar = $('wishBar');
  const choices = $('wishChoices');
  const progress = $('wishProgress');
  const copy = $('wishCopy');
  const wishState = s.wish || { offers: [], active: null };

  if ((!wishState.offers.length && !wishState.active) || s.winter) {
    wishChoiceRenderKey = '';
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');

  if (wishState.offers.length) {
    progress.classList.add('hidden');
    choices.classList.remove('hidden');
    const canChoose = myRole === 'burrow';
    copy.innerHTML = canChoose
      ? '<small>Burrow planning</small><b>Choose one priority</b>'
      : '<small>Seasonal planning</small><b>Burrow is choosing</b>';
    const renderKey = `${myRole}:${wishState.offers.map(offer => offer.type).join(',')}`;
    // State arrives several times per second. Keeping these DOM nodes stable
    // lets a normal pointerdown/pointerup become a click instead of replacing
    // the button halfway through the gesture.
    if (wishChoiceRenderKey !== renderKey) {
      choices.innerHTML = wishState.offers.map(offer => canChoose
        ? `<button type="button" data-wish="${offer.type}"><span>${offer.icon}</span><b>${offer.title}</b>`
          + `<small>${offer.ask} · ${offer.reward}</small></button>`
        : `<div class="wish-option" aria-disabled="true"><span>${offer.icon}</span><b>${offer.title}</b>`
          + `<small>${offer.ask} · ${offer.reward}</small></div>`).join('');
      wishChoiceRenderKey = renderKey;
    }
    return;
  }

  wishChoiceRenderKey = '';
  const wish = wishState.active;
  choices.classList.add('hidden');
  progress.classList.remove('hidden');
  copy.innerHTML = `<small>Colony wish</small><b>${wish.icon} ${wish.title}</b>`;
  progress.innerHTML = wish.completed
    ? `<b class="wish-complete">✓ ${wish.reward}</b>`
    : wishGood('🍯', wish.progress.nectar, wish.target.nectar)
      + wishGood('🍃', wish.progress.leaves, wish.target.leaves)
      + `<small>${wish.reward}</small>`;
}

function updateSupplyBar(s) {
  const caps = s.pantryCap || { nectar: 99, leaves: 99, fungus: 99 };
  const demand = s.demand || { nectar: 0, leaves: 0, fungus: 0 };
  const shortage = [
    ['🍯', 'nectar'], ['🍃', 'leaves'], ['🍄', 'fungus'],
  ].map(([icon, type]) => [icon, Math.max(0, demand[type] - s.store[type])]).filter(([, amount]) => amount > 0);
  $('demandInfo').innerHTML = `<small>Next cycles · ${shortage.length ? 'short' : 'covered ✓'}</small>`
    + `<b>${shortage.length ? shortage.map(([icon, amount]) => `${icon}${amount}`).join(' &nbsp;') : `🍯${demand.nectar} &nbsp;🍃${demand.leaves} &nbsp;🍄${demand.fungus}`}</b>`;
  $('demandInfo').classList.toggle('shortage', shortage.length > 0);
  $('capacityInfo').innerHTML = `<small>Pantry / capacity · ▣ ${s.larders || 0}</small>`
    + `<b>🍯${s.store.nectar}/${caps.nectar} &nbsp;🍃${s.store.leaves}/${caps.leaves} &nbsp;🍄${s.store.fungus}/${caps.fungus}</b>`;
  $('capacityInfo').classList.toggle('near-full', ['nectar', 'leaves', 'fungus']
    .some(type => s.store[type] >= caps[type]));
}

function updateBurrowBar(s) {
  const caps = s.pantryCap || { nectar: 99, leaves: 99, fungus: 99 };
  $('pantryInfo').innerHTML = [
    ['🍯', s.store.nectar, 'nectar'],
    ['🍃', s.store.leaves, 'leaves'],
    ['🍄', s.store.fungus, 'fungus'],
  ].map(([icon, value, label]) =>
    `<span class="pantry-item ${value >= caps[label] ? 'full' : ''}"><b>${icon} ${value}/${caps[label]}</b><small>${label}</small></span>`).join('');
  $('roomInfo').innerHTML = `<small>Chambers</small><b>${s.room.used} / ${s.room.cap}</b>`;
  const shift = s.focus === 'garden' ? ['🍄 Gardens', 'Focuses room production']
    : (s.focus === 'nursery' ? ['♡ Nurseries', 'Focuses room production'] : ['↘ Pantry', 'Carries 4 goods, 45% faster']);
  const workers = s.workers || { pantry: 1, garden: 4, nursery: 1 };
  $('focusBtn').innerHTML = `<span>Work shift</span><b>${shift[0]}<small>↘${workers.pantry} 🍄${workers.garden} ♡${workers.nursery}</small></b>`;
  $('focusBtn').title = `${shift[1]} · crews: ↘${workers.pantry} 🍄${workers.garden} ♡${workers.nursery}`;
  $('focusBtn').classList.toggle('nursery-focus', s.focus === 'nursery');
  $('focusBtn').classList.toggle('pantry-focus', s.focus === 'pantry');
  const broodOpen = s.broodOpen !== false;
  $('broodBtn').innerHTML = broodOpen
    ? '<span>Nurseries</span><b>Open</b>'
    : '<span>Nurseries</span><b>Reserve 🍄</b>';
  $('broodBtn').classList.toggle('reserving', !broodOpen);
  for (const button of document.querySelectorAll('.room-tool')) {
    const enough = button.dataset.tool === 'garden' ? s.store.leaves >= 2
      : (button.dataset.tool === 'nursery' ? s.store.nectar >= 2 : s.store.nectar >= 2 && s.store.leaves >= 2);
    button.classList.toggle('short', !enough);
  }
}

function showToasts(toasts) {
  for (const item of toasts) {
    if (seenToasts.has(item.id)) continue;
    seenToasts.add(item.id);
    if (item.role !== 'all' && item.role !== myRole) continue;
    const box = $('toasts');
    while (box.children.length >= 3) box.firstChild.remove();
    const el = document.createElement('div');
    el.className = 'toast' + (item.bad ? ' bad' : '');
    el.textContent = item.msg;
    box.appendChild(el);
    if (item.bad) snd.softBad();
    setTimeout(() => el.remove(), item.bad ? 5200 : 3900);
  }
}

function showPostcard(pc) {
  lastPostcard = pc.id;
  const el = $('postcard');
  el.innerHTML = `<h2>Year ${pc.year} in the burrow</h2>` +
    `<p class="pc-tier">${pc.tier || ''}</p>` +
    `<p><b>${pc.antsFrom} → ${pc.antsTo}</b> ants · ${pc.harvests} garden harvests</p>` +
    `<p>${pc.rooms || 0} new rooms · ${pc.planted} flowers planted</p>` +
    `<p class="pc-score">✦ ${pc.score}</p>`;
  el.classList.remove('hidden');
  snd.birth();
  setTimeout(() => el.classList.add('hidden'), 5700);
}

function updatePrompt() {
  if (!curr || !myRole || curr.waiting || curr.paused) {
    $('canvasPrompt').classList.add('hidden');
    return;
  }
  if (!$('coach').classList.contains('hidden')) {
    $('canvasPrompt').classList.add('hidden');
    return;
  }
  let message = '';
  if (myRole === 'bloom') {
    const tired = curr.sources.filter(src => src.active && (src.tier === 'thin' || src.tier === 'bare'));
    const ready = curr.sources.filter(src => !src.active && src.tier === 'brimming');
    if (seedTool === 'root') message = 'Choose an existing patch to root forever';
    else if (seedTool === 'waystation') message = 'Place a waystation between patches — its ring drops off close to home';
    else if (seedTool === 'hedge') message = 'Place a hedgerow — patches inside its ring rest back far faster';
    else if (curr.route.used === 0) message = 'Tap a patch to commit one forager';
    else if (tired.length && ready.length) {
      message = tired.length > 1
        ? `${tired.length} trails are running thin · ${ready.length} rested patches are brimming`
        : 'A trail is running thin · move that forager to a brimming patch';
    } else if (curr.route.used >= curr.route.cap) {
      message = 'All foragers are committed · tap to reroute one';
    }
  } else if (curr.room.used < curr.room.cap) {
    message = `Place a ${tool} · neighbours make rooms faster`;
  }
  $('canvasPrompt').textContent = message;
  $('canvasPrompt').classList.toggle('hidden', !message);
}

// ---------- first-colony coach ----------
let coachIndex = 0;
let coachShownAt = 0;
let coachVisible = false;
let coachOff = false;
try { coachOff = localStorage.getItem('bbPantryCoach') === '1'; } catch (_) {}

const coachSteps = {
  bloom: [
    {
      when: s => s.wish && s.wish.offers.length > 0,
      done: s => s.stats.wishChoices > 0,
      text: '<b>Burrow chooses each seasonal priority.</b> Once chosen, route the requested goods to earn its production burst.',
    },
    {
      when: () => true,
      done: s => s.route.used > 0,
      text: '<b>Tap a flower or leaf patch.</b> A brimming patch carries ×2 a trip, and a glowing 2× window doubles that again.',
    },
    {
      when: s => s.sources.some(src => src.active && src.tier !== 'brimming'),
      done: s => s.sources.some(src => src.active && src.tier === 'thin'),
      text: 'Patches only recover while <b>no forager is on them</b>. Work a patch while it is brimming, then let it breathe and lean on a rested one.',
    },
    {
      when: s => s.seeds.ledge > 0,
      done: s => s.stats.planted > 0,
      text: 'A root-seed is rare and lasting. Choose <b>Root a patch</b>, then strengthen one patch you love.',
    },
    {
      when: () => true,
      done: () => performance.now() - coachShownAt > 8500,
      text: 'The supply strip shows every recipe, next-cycle demand, and pantry limits. Route what the nest will need next—not only what is low now.',
    },
  ],
  burrow: [
    {
      when: () => true,
      done: s => s.stats.wishChoices > 0,
      text: '<b>Choose the seasonal priority.</b> Pick the reward your pantry and rooms can use best; Bloom will handle its routes.',
    },
    {
      when: () => true,
      done: s => s.stats.broodChanges > 0,
      text: 'Nurseries consume <b>2🍯 + 🍄</b> every cycle. Try <b>Reserve 🍄</b> to pause new brood cycles and build a buffer.',
    },
    {
      when: () => true,
      done: s => s.stats.focusChanges > 0,
      text: 'Tap <b>Work shift</b> to put four of six crews on gardens, nurseries, or fast pantry hauling. One crew stays on each other job.',
    },
    {
      when: () => true,
      done: s => s.room.used > 2,
      text: '<b>Placement is your long game.</b> Production rooms grow the colony; a ▣ Larder spends one chamber slot to add +6🍯, +6🍃, and +3🍄 storage.',
    },
  ],
};

function endCoach() {
  coachOff = true;
  $('coach').classList.add('hidden');
  try { localStorage.setItem('bbPantryCoach', '1'); } catch (_) {}
}

$('coachSkip').onclick = endCoach;

function coachTick(s) {
  if (coachOff || !myRole) return;
  const steps = coachSteps[myRole];
  if (coachIndex >= steps.length) { endCoach(); return; }
  if (s.waiting || s.paused || s.gameOver) {
    $('coach').classList.add('hidden');
    coachVisible = false;
    return;
  }
  const step = steps[coachIndex];
  if (!coachVisible) {
    if (step.when(s)) {
      $('coachText').innerHTML = step.text;
      $('coach').classList.remove('hidden');
      coachShownAt = performance.now();
      coachVisible = true;
    }
    return;
  }
  if (step.done(s)) {
    coachIndex++;
    coachVisible = false;
    $('coach').classList.add('hidden');
    snd.tend();
  }
}

// ---------- layout & coordinates ----------
function viewportWidth() { return window.visualViewport ? window.visualViewport.width : window.innerWidth; }
function viewportHeight() { return window.visualViewport ? window.visualViewport.height : window.innerHeight; }

function barsHeight() {
  let height = 0;
  for (const id of ['topbar', myRole ? myRole + 'Bar' : null, 'supplyBar', 'wishBar']) {
    if (!id) continue;
    const el = $(id);
    if (el && !el.classList.contains('hidden')) height += el.offsetHeight;
  }
  return height;
}

function layoutCanvas() {
  portrait = window.innerHeight > window.innerWidth;
  if (!myRole) return;
  const wanted = myRole === 'bloom'
    ? (portrait ? { w: 620, h: 1000 } : { w: 1000, h: 620 })
    : { w: 520, h: 720 };
  if (canvas.width !== wanted.w || canvas.height !== wanted.h) {
    canvas.width = wanted.w;
    canvas.height = wanted.h;
  }
  fitCanvas();
}

function fitCanvas() {
  if (!myRole) return;
  const availableWidth = Math.min(viewportWidth(), 1100);
  const availableHeight = Math.max(180, viewportHeight() - barsHeight());
  const scale = Math.min(availableWidth / canvas.width, availableHeight / canvas.height);
  canvas.style.width = `${Math.floor(canvas.width * scale)}px`;
  canvas.style.height = `${Math.floor(canvas.height * scale)}px`;
}

window.addEventListener('resize', layoutCanvas);
window.addEventListener('orientationchange', () => setTimeout(layoutCanvas, 70));
if (window.visualViewport) window.visualViewport.addEventListener('resize', layoutCanvas);
setInterval(() => {
  if (!myRole) return;
  const height = barsHeight();
  if (height !== lastBarsH) { lastBarsH = height; fitCanvas(); }
}, 400);

function rotateBloom() { return portrait && myRole === 'bloom'; }
function P(x, y) { return rotateBloom() ? { x: 620 - y, y: x } : { x, y }; }
function inverseWorld(x, y) { return rotateBloom() ? { x: y, y: 620 - x } : { x, y }; }

function canvasXY(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * canvas.width / rect.width,
    y: (event.clientY - rect.top) * canvas.height / rect.height,
  };
}

function worldXY(event) {
  const q = canvasXY(event);
  return inverseWorld(q.x, q.y);
}

// ---------- interactions ----------
function nearestSource(s, x, y, distance = 34) {
  let best = null;
  let bestDistance = distance;
  for (const source of s.sources) {
    const d = Math.hypot(source.x - x, source.y - y);
    if (d < bestDistance) { best = source; bestDistance = d; }
  }
  return best;
}

canvas.addEventListener('pointermove', event => {
  if (!curr || !myRole) return;
  if (myRole === 'bloom') {
    hoverWorld = worldXY(event);
  } else {
    const q = canvasXY(event);
    const geo = burrowGeom(curr);
    hoverCell = {
      c: Math.floor((q.x - geo.ox) / geo.cell),
      r: Math.floor((q.y - geo.oy) / geo.cell),
    };
  }
});

canvas.addEventListener('pointerleave', () => {
  hoverWorld = null;
  hoverCell = null;
});

canvas.addEventListener('pointerup', event => {
  if (!curr || !myRole || curr.waiting || curr.paused) return;
  event.preventDefault();
  if (myRole === 'bloom') handleBloomTap(event);
  else handleBurrowTap(event);
});

canvas.addEventListener('contextmenu', event => event.preventDefault());

function handleBloomTap(event) {
  const world = worldXY(event);
  const screen = canvasXY(event);
  const source = nearestSource(curr, world.x, world.y, 38);

  // Works are placed on open ground between the patches, so they take the tap
  // wherever it lands rather than snapping to the nearest patch.
  if (seedTool === 'waystation' || seedTool === 'hedge') {
    cmd({ type: 'work', kind: seedTool, x: Math.round(world.x), y: Math.round(world.y) });
    puff(screen.x, screen.y, seedTool === 'hedge' ? '#7d9a63' : '#c9a06a', 13);
    snd.plant();
    setSeedTool(null);
    return;
  }

  if (seedTool === 'root') {
    if (!source || source.pl) {
      if (source && source.pl) floatText(screen.x, screen.y - 15, 'already rooted');
      else floatText(screen.x, screen.y - 15, 'choose a patch');
      snd.tap();
      return;
    }
    cmd({ type: 'plant', id: source.id });
    puff(screen.x, screen.y, '#e1c367', 13);
    floatText(screen.x, screen.y - 15, 'deep roots');
    snd.plant();
    setSeedTool(null);
    return;
  }
  if (!source) return;
  cmd({ type: 'route', id: source.id });
  puff(screen.x, screen.y, source.active ? '#978b76' : '#e4c968', 9);
  floatText(screen.x, screen.y - 20, source.active ? 'forager home' : 'forager committed');
  snd.trail();
}

function handleBurrowTap(event) {
  const q = canvasXY(event);
  const geo = burrowGeom(curr);
  const c = Math.floor((q.x - geo.ox) / geo.cell);
  const r = Math.floor((q.y - geo.oy) / geo.cell);
  if (c < 0 || r < 0 || c >= curr.gridDim.cols || r >= curr.gridDim.rows) return;
  const room = curr.rooms.find(item => item.c === c && item.r === r);
  if (room) {
    if (room.kind === 'larder') {
      floatText(q.x, q.y - 14, `storage +6🍯 +6🍃 +3🍄`);
      snd.tap();
      return;
    }
    const waiting = room.waiting === 'leaf' ? 'waiting for 🍃'
      : (room.waiting === 'nectar' ? 'waiting for 🍯'
        : (room.waiting === 'fungus' ? 'waiting for 🍄'
          : (room.waiting === 'space' ? 'pantry full'
            : (room.waiting === 'reserved' ? 'nurseries reserving' : null))));
    const note = waiting || `${room.focused ? 'focused' : 'soft hum'} · ${room.pace}×`;
    floatText(q.x, q.y - 14, note);
    snd.tap();
    return;
  }
  cmd({ type: 'room', kind: tool, c, r });
  puff(q.x, q.y, tool === 'garden' ? '#9aac70' : (tool === 'nursery' ? '#d69aae' : '#c9a567'), 8);
  floatText(q.x, q.y - 12, tool === 'garden' ? '🍄 garden' : (tool === 'nursery' ? '♡ nursery' : '▣ larder'));
  snd.tap();
}

// ---------- animation & particles ----------
let particles = [];
let floating = [];
let banner = null;
let lastFrameAt = performance.now();

function puff(x, y, color, count = 10) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 25 + Math.random() * 65;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 25,
      life: .55 + Math.random() * .65,
      color,
      size: 2 + Math.random() * 2.5,
    });
  }
}

function confetti(count = 50) {
  const colors = ['#e5c45e', '#dc9fb4', '#83a56f', '#90749b', '#f3eee0'];
  for (let i = 0; i < count; i++) {
    particles.push({
      x: Math.random() * canvas.width,
      y: -10 - Math.random() * 45,
      vx: (Math.random() - .5) * 45,
      vy: 65 + Math.random() * 100,
      life: 1.5 + Math.random() * 1.7,
      color: colors[i % colors.length],
      size: 2 + Math.random() * 3,
    });
  }
}

function floatText(x, y, text, color = '#fffdf3') {
  floating.push({ x, y, text, color, life: 1.35 });
}

function showBanner(text, life = 2.7) { banner = { text, life, maxLife: life }; }

function drawFeedback(dt) {
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 70 * dt;
    p.life -= dt;
    ctx.globalAlpha = clamp01(p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  particles = particles.filter(p => p.life > 0);

  ctx.textAlign = 'center';
  for (const f of floating) {
    f.y -= 24 * dt;
    f.life -= dt;
    ctx.globalAlpha = clamp01(f.life);
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.strokeStyle = 'rgba(38, 43, 34, .72)';
    ctx.lineWidth = 4;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  floating = floating.filter(f => f.life > 0);

  if (banner) {
    banner.life -= dt;
    const fade = Math.min(1, banner.life, (banner.maxLife - banner.life) * 3 + .2);
    ctx.globalAlpha = clamp01(fade);
    ctx.font = `${canvas.width < 650 ? 20 : 25}px Georgia, serif`;
    const bannerWidth = Math.min(canvas.width - 30, ctx.measureText(banner.text).width + 34);
    ctx.fillStyle = 'rgba(45, 61, 48, .78)';
    roundRect(canvas.width / 2 - bannerWidth / 2, canvas.height * .2 - 25, bannerWidth, 38, 19);
    ctx.fill();
    ctx.fillStyle = '#fffbed';
    ctx.fillText(banner.text, canvas.width / 2, canvas.height * .2);
    if (banner.life <= 0) banner = null;
  }
  ctx.globalAlpha = 1;
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }

function interpolatedState() {
  if (!curr) return null;
  if (!prev || prev.ants.length !== curr.ants.length) return curr;
  const span = Math.max(1, currAt - prevAt);
  const t = Math.min(1, (performance.now() - currAt) / span);
  return {
    ...curr,
    ants: curr.ants.map((ant, i) => {
      const old = prev.ants[i];
      if (!old || old.s !== ant.s) return ant;
      return { ...ant, x: old.x + (ant.x - old.x) * t, y: old.y + (ant.y - old.y) * t };
    }),
  };
}

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min(.08, (now - lastFrameAt) / 1000);
  lastFrameAt = now;
  ambientHum(now);
  const state = interpolatedState();
  if (!state || !myRole) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (myRole === 'bloom') drawBloom(state, now);
  else drawBurrow(state, now);
  drawFeedback(dt);
}
requestAnimationFrame(frame);

// ---------- Bloom rendering ----------
const DOCK = { x: 975, y: 310 };

function drawBloom(s, now) {
  const seasonName = s.seasons[s.seasonIdx].name;
  drawMeadowGround(seasonName, now);
  drawMeadowMotes(seasonName, now);

  drawWorks(s, now);

  for (const edge of s.edges) {
    const source = s.sources.find(item => item.id === edge.b);
    if (source) drawScentTrail(source, edge, seasonName, now);
  }

  if (seedTool === 'root') drawPlantingGuide(s, now);
  if (seedTool === 'waystation' || seedTool === 'hedge') drawWorkGuide(s, now);

  const wanted = s.need;
  for (const source of s.sources) {
    const sourceGood = source.type === 'leaf' ? 'leaves' : 'nectar';
    drawSource(source, sourceGood === wanted, now);
  }
  drawMeadowDock(s, seasonName, now);
  drawOutsideAnts(s);
  if (s.raining) drawRain(now);
}

function drawMeadowGround(seasonName, now) {
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  if (seasonName === 'Winter') {
    grad.addColorStop(0, '#d8e2dc');
    grad.addColorStop(1, '#bdcdbf');
  } else if (seasonName === 'Autumn') {
    grad.addColorStop(0, '#aab87a');
    grad.addColorStop(1, '#899d68');
  } else {
    grad.addColorStop(0, seasonName === 'Summer' ? '#aac57c' : '#a9c78b');
    grad.addColorStop(1, seasonName === 'Summer' ? '#89ae68' : '#8db175');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Broad, quiet meadow shapes give the eye somewhere to rest.
  for (let i = 0; i < 18; i++) {
    const world = {
      x: 35 + (i * 173) % 900,
      y: 25 + (i * 109) % 550,
    };
    const q = P(world.x, world.y);
    const radius = 32 + (i % 5) * 12;
    ctx.fillStyle = seasonName === 'Winter'
      ? 'rgba(255,255,255,.12)'
      : (i % 2 ? 'rgba(57,103,57,.045)' : 'rgba(255,250,205,.045)');
    ctx.beginPath();
    ctx.arc(q.x, q.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tiny grass strokes are deterministic, so the meadow feels textured but
  // never flickers between frames.
  ctx.lineWidth = 1;
  for (let i = 0; i < 125; i++) {
    const w = { x: 18 + (i * 83) % 930, y: 15 + (i * 137) % 585 };
    const q = P(w.x, w.y);
    const sway = Math.sin(now / 1250 + i) * 1.5;
    ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(92,115,98,.16)' : 'rgba(49,92,48,.18)';
    ctx.beginPath();
    ctx.moveTo(q.x, q.y + 3);
    ctx.quadraticCurveTo(q.x + sway, q.y, q.x + sway * 1.4, q.y - 5);
    ctx.stroke();
  }

  if (seasonName === 'Autumn') {
    ctx.fillStyle = 'rgba(178, 104, 54, .08)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (seasonName === 'Winter') {
    ctx.fillStyle = 'rgba(238, 245, 246, .28)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
}

function drawMeadowMotes(seasonName, now) {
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
    const alpha = .18 + .18 * (1 + Math.sin(now / 500 + i)) / 2;
    ctx.fillStyle = `rgba(250,226,130,${alpha})`;
    ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
  }
}

function trailCurve(source) {
  const a = P(DOCK.x, DOCK.y);
  const b = P(source.x, source.y);
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const bend = Math.min(45, length * .1) * (source.id % 2 ? 1 : -1);
  return {
    a, b,
    cx: (a.x + b.x) / 2 - dy / length * bend,
    cy: (a.y + b.y) / 2 + dx / length * bend,
  };
}

function pathCurve(curve) {
  ctx.beginPath();
  ctx.moveTo(curve.a.x, curve.a.y);
  ctx.quadraticCurveTo(curve.cx, curve.cy, curve.b.x, curve.b.y);
}

function drawScentTrail(source, edge, seasonName, now) {
  const curve = trailCurve(source);
  const activity = Math.min(1, edge.traffic || 0);
  // A forager that has kept this patch has worn the path in: the longer it
  // stays, the deeper and surer the trail looks.
  const known = (source.fam || 0) / 4;
  ctx.lineCap = 'round';
  ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(103,89,116,.34)' : `rgba(102,72,118,${.5 + activity * .25})`;
  ctx.lineWidth = 5 + activity * 2 + known * 3;
  pathCurve(curve);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([2.5, 13]);
  ctx.lineDashOffset = -now / 42;
  ctx.strokeStyle = seasonName === 'Winter' ? 'rgba(255,255,255,.38)' : 'rgba(250,238,207,.75)';
  ctx.lineWidth = 2.1;
  pathCurve(curve);
  ctx.stroke();
  ctx.restore();
}

// Meadow works are Bloom's build: a ring showing exactly which patches they
// touch, so placement is judged by eye before the seed is spent.
function drawWorks(s, now) {
  for (const work of s.works || []) {
    const q = P(work.x, work.y);
    const ring = P(work.x + work.r, work.y);
    const radius = Math.abs(ring.x - q.x);
    const hedge = work.kind === 'hedge';

    ctx.fillStyle = hedge ? 'rgba(112,148,88,.07)' : 'rgba(198,158,102,.07)';
    ctx.beginPath(); ctx.arc(q.x, q.y, radius, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = hedge ? 'rgba(120,158,94,.34)' : 'rgba(198,158,102,.36)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 7]);
    ctx.beginPath(); ctx.arc(q.x, q.y, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);

    if (hedge) drawHedgeMark(q.x, q.y);
    else drawWaystationMark(q.x, q.y, work, now);
  }
}

function drawHedgeMark(x, y) {
  for (let i = 0; i < 5; i++) {
    const ox = (i - 2) * 9;
    ctx.fillStyle = ['#4f6f42', '#5f8250', '#6d8f59'][i % 3];
    ctx.beginPath();
    ctx.ellipse(x + ox, y + Math.abs(i - 2) * 1.5, 6, 9 - Math.abs(i - 2), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(58,74,44,.4)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x - 22, y + 9); ctx.lineTo(x + 22, y + 9); ctx.stroke();
}

function drawWaystationMark(x, y, work, now) {
  ctx.fillStyle = 'rgba(67,45,31,.2)';
  ctx.beginPath(); ctx.ellipse(x + 1, y + 8, 16, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8a6547';
  roundRect(x - 15, y - 9, 30, 17, 5); ctx.fill();
  ctx.fillStyle = '#2f2118';
  ctx.beginPath(); ctx.ellipse(x, y, 8, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(244,221,144,${.22 + .16 * Math.sin(now / 500)})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.stroke();
  // Goods waiting for the shuttle, so a backed-up station is obvious.
  for (let i = 0; i < (work.cap || 0); i++) {
    const held = i < work.held;
    ctx.fillStyle = held ? '#e7c55c' : 'rgba(255,248,221,.16)';
    ctx.beginPath(); ctx.arc(x - 16 + i * 4.6, y + 15, held ? 2.6 : 1.3, 0, Math.PI * 2); ctx.fill();
  }
}

function drawWorkGuide(s, now) {
  if (!hoverWorld) return;
  const pulse = .5 + .5 * Math.sin(now / 260);
  const q = P(hoverWorld.x, hoverWorld.y);
  const ring = P(hoverWorld.x + (s.workRadius || 190), hoverWorld.y);
  const radius = Math.abs(ring.x - q.x);
  const hedge = seedTool === 'hedge';
  const covered = s.sources.filter(src =>
    Math.hypot(src.x - hoverWorld.x, src.y - hoverWorld.y) <= (s.workRadius || 190));

  ctx.fillStyle = hedge ? `rgba(112,148,88,${.05 + pulse * .06})` : `rgba(198,158,102,${.05 + pulse * .06})`;
  ctx.beginPath(); ctx.arc(q.x, q.y, radius, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = hedge ? 'rgba(126,168,96,.85)' : 'rgba(210,168,106,.85)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath(); ctx.arc(q.x, q.y, radius, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);

  for (const src of covered) {
    const p = P(src.x, src.y);
    ctx.strokeStyle = 'rgba(255,250,214,.9)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(p.x, p.y, 28, 0, Math.PI * 2); ctx.stroke();
  }
  drawSourceBadge(q.x, q.y - 30,
    covered.length ? `covers ${covered.length} ${covered.length === 1 ? 'patch' : 'patches'}` : 'covers nothing yet',
    true);
}

function drawPlantingGuide(s, now) {
  const pulse = .5 + .5 * Math.sin(now / 260);
  for (const source of s.sources) {
    if (source.pl) continue;
    const q = P(source.x, source.y);
    const hovered = hoverWorld && Math.hypot(source.x - hoverWorld.x, source.y - hoverWorld.y) < 38;
    ctx.fillStyle = `rgba(238,207,111,${.07 + pulse * .08})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, 30 + pulse * 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = hovered ? 'rgba(255,247,191,.95)' : 'rgba(239,214,128,.62)';
    ctx.lineWidth = hovered ? 3 : 2;
    ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.arc(q.x, q.y, 27 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawSource(source, wanted, now) {
  const q = P(source.x, source.y);
  const hovered = hoverWorld && Math.hypot(source.x - hoverWorld.x, source.y - hoverWorld.y) < 38;
  const pulse = .5 + .5 * Math.sin(now / 330 + source.id);

  if (source.favored) {
    ctx.fillStyle = `rgba(255,221,112,${.1 + pulse * .11})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, 34 + pulse * 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(255,239,153,${.55 + pulse * .35})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(q.x, q.y, 27 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
  }

  if (!source.active && wanted) {
    ctx.strokeStyle = `rgba(255,247,205,${.28 + pulse * .32})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(q.x, q.y, 25 + pulse * 3, 0, Math.PI * 2); ctx.stroke();
  }
  if (hovered || source.active) {
    ctx.fillStyle = source.active ? 'rgba(77,103,71,.2)' : 'rgba(255,255,245,.2)';
    ctx.beginPath(); ctx.arc(q.x, q.y, 24, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = source.active ? '#f8e7a4' : 'rgba(255,255,255,.75)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(q.x, q.y, 21 + (source.active ? pulse * 2 : 0), 0, Math.PI * 2); ctx.stroke();
  }

  if (source.sprout > 0) {
    ctx.strokeStyle = '#55764f'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(q.x, q.y + 9); ctx.lineTo(q.x, q.y - 4); ctx.stroke();
    ctx.fillStyle = '#789866';
    ctx.beginPath(); ctx.ellipse(q.x - 5, q.y - 5, 6, 3, -.45, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(q.x + 5, q.y - 5, 6, 3, .45, 0, Math.PI * 2); ctx.fill();
    drawSourceBadge(q.x, q.y + 27, `${source.sprout}s`, false);
    return;
  }

  // How full a patch is decides what a trip is worth, so fullness is drawn as
  // a ring rather than hidden in a number: brimming reads gold from across the
  // meadow, a tired patch reads pale.
  drawFullnessRing(q.x, q.y, source);

  const fill = source.amt / Math.max(1, source.max);
  ctx.save();
  ctx.globalAlpha = 0.45 + fill * 0.55;
  if (source.type === 'nectar') drawFlowerPatch(q.x, q.y, source, now);
  else drawLeafPatch(q.x, q.y, source);
  ctx.restore();

  const amountText = source.amt === 0
    ? (source.active ? 'picked bare' : 'resting')
    : `${source.amt}/${source.max}`;
  drawSourceBadge(q.x, q.y + 31, amountText, source.active);

  const traitIcon = { spring: '❀', summer: '☀', autumn: '❧', rain: '☂', steady: '·' }[source.trait] || '·';
  ctx.fillStyle = source.favored ? '#fff3a7' : 'rgba(255,251,225,.76)';
  ctx.beginPath(); ctx.arc(q.x - 18, q.y - 16, 8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = source.favored ? '#6d5a27' : '#66705d';
  ctx.font = '700 10px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(source.favored ? '2×' : traitIcon, q.x - 18, q.y - 12.5);

  // The yield chip is the whole decision in one glyph: what one trip here
  // carries right now, brimming and 2× windows already folded in.
  if (source.yield >= 2 && !source.sprout) {
    ctx.fillStyle = source.yield >= 4 ? '#ffe89a' : '#fff8cf';
    ctx.beginPath(); ctx.arc(q.x + 17, q.y - 16, 8.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = source.yield >= 4 ? '#8a5f14' : '#597151';
    ctx.font = '700 10px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`×${source.yield}`, q.x + 17, q.y - 12.5);
  } else if (source.active) {
    ctx.fillStyle = '#fff8cf';
    ctx.beginPath(); ctx.arc(q.x + 17, q.y - 16, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#597151'; ctx.font = '700 10px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('✓', q.x + 17, q.y - 12.5);
  }

  if (hovered) {
    const label = seedTool === 'root'
      ? (source.pl ? 'already rooted' : 'tap to root')
      : (source.active
        ? (source.tier === 'brimming' ? 'bring forager home' : 'let this patch breathe')
        : `commit one forager · ${TIER_WORD[source.tier] || ''}`);
    drawSourceBadge(q.x, q.y - 31, label, true);
  }
}

const TIER_COLOR = {
  brimming: '#f2d06b', steady: '#9fbd77', thin: '#cf9463', bare: '#9aa08f',
};
const TIER_WORD = {
  brimming: 'brimming, ×2 a trip', steady: 'steady, ×1 a trip',
  thin: 'thin and slow', bare: 'still resting',
};

function drawFullnessRing(x, y, source) {
  const fill = source.amt / Math.max(1, source.max);
  ctx.lineWidth = source.active ? 3.5 : 2.5;
  ctx.strokeStyle = 'rgba(40,52,38,.18)';
  ctx.beginPath(); ctx.arc(x, y, 25, 0, Math.PI * 2); ctx.stroke();
  if (fill <= 0) return;
  ctx.strokeStyle = TIER_COLOR[source.tier] || '#9fbd77';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y, 25, -Math.PI / 2, -Math.PI / 2 + fill * Math.PI * 2);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

function drawFlowerPatch(x, y, source, now) {
  const flowerCount = source.pl ? 3 : 2;
  for (let f = 0; f < flowerCount; f++) {
    const ox = flowerCount === 3 ? (f - 1) * 11 : (f ? 6 : -6);
    const oy = f === 1 ? -3 : 4;
    const size = source.pl ? 4.8 : 5.3;
    if (source.pl) {
      ctx.strokeStyle = '#4f7149'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x + ox, y + oy + 5); ctx.lineTo(x + ox, y + oy + 13); ctx.stroke();
    }
    for (let p = 0; p < 5; p++) {
      const angle = p / 5 * Math.PI * 2 + now / 9000 + f;
      ctx.fillStyle = source.pl ? '#e8a9c0' : '#f0c0cc';
      ctx.beginPath();
      ctx.arc(x + ox + Math.cos(angle) * 5.2, y + oy + Math.sin(angle) * 5.2, size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#edc85a';
    ctx.beginPath(); ctx.arc(x + ox, y + oy, 4.2, 0, Math.PI * 2); ctx.fill();
  }
}

function drawLeafPatch(x, y, source) {
  const colors = ['#5d7c4e', '#78905c', '#9a8650', '#607a45'];
  for (let i = 0; i < 5; i++) {
    const angle = -1.2 + i * .65;
    const ox = (i - 2) * 5;
    const oy = Math.abs(i - 2) * 2;
    ctx.fillStyle = colors[(i + source.id) % colors.length];
    ctx.save();
    ctx.translate(x + ox, y + oy);
    ctx.rotate(angle);
    ctx.beginPath(); ctx.ellipse(0, 0, 11, 5.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(49,65,38,.55)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(8, 0); ctx.stroke();
    ctx.restore();
  }
}

function drawSourceBadge(x, y, text, strong) {
  ctx.font = '700 10px system-ui, sans-serif';
  const width = ctx.measureText(text).width + 12;
  ctx.fillStyle = strong ? 'rgba(55,75,57,.82)' : 'rgba(255,251,231,.74)';
  roundRect(x - width / 2, y - 10, width, 17, 8);
  ctx.fill();
  ctx.fillStyle = strong ? '#fffceb' : '#465443';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + 2);
}

function drawMeadowDock(s, seasonName, now) {
  const rotated = rotateBloom();
  const earth = seasonName === 'Winter' ? '#aa9c85' : '#aa7d53';
  ctx.fillStyle = earth;
  if (rotated) ctx.fillRect(0, canvas.height - 52, canvas.width, 52);
  else ctx.fillRect(canvas.width - 52, 0, 52, canvas.height);

  ctx.strokeStyle = 'rgba(84,58,38,.22)'; ctx.lineWidth = 1;
  if (rotated) {
    for (let x = 10; x < canvas.width; x += 18) {
      ctx.beginPath(); ctx.moveTo(x, canvas.height - 52); ctx.lineTo(x + 8, canvas.height); ctx.stroke();
    }
  } else {
    for (let y = 10; y < canvas.height; y += 18) {
      ctx.beginPath(); ctx.moveTo(canvas.width - 52, y); ctx.lineTo(canvas.width, y + 8); ctx.stroke();
    }
  }

  const q = P(DOCK.x, DOCK.y);
  ctx.fillStyle = 'rgba(67,45,31,.18)';
  ctx.beginPath(); ctx.ellipse(q.x + 2, q.y + 5, 35, 24, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8a6547';
  ctx.beginPath(); ctx.ellipse(q.x, q.y, 29, 20, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#31231a';
  ctx.beginPath(); ctx.ellipse(q.x, q.y, 20, 12.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(244,221,144,${.3 + .2 * Math.sin(now / 420)})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(q.x, q.y, 35, 0, Math.PI * 2); ctx.stroke();

  ctx.fillStyle = '#fff8dd'; ctx.font = '800 10px system-ui, sans-serif'; ctx.textAlign = 'center';
  if (rotated) ctx.fillText('HOME', q.x, canvas.height - 7);
  else {
    ctx.save(); ctx.translate(canvas.width - 12, q.y + 42); ctx.rotate(Math.PI / 2); ctx.fillText('HOME', 0, 0); ctx.restore();
  }

  // Each good waits in its own lane. A lane filling to the end is the clearest
  // possible "stop routing this one" — and it never blocks the other good.
  const lane = s.dockLane || 10;
  [['nectar', '#e7c55c'], ['leaves', '#648052']].forEach(([type, color], slot) => {
    for (let i = 0; i < lane; i++) {
      const held = i < s.dock[type];
      const px = rotated ? 18 + i * 13 : canvas.width - 37 + slot * 15;
      const py = rotated ? canvas.height - 37 + slot * 15 : q.y + 45 + i * 12;
      ctx.fillStyle = held ? color : 'rgba(255,248,221,.13)';
      ctx.beginPath(); ctx.arc(px, py, held ? 4.5 : 2, 0, Math.PI * 2); ctx.fill();
    }
  });

  for (let i = 0; i < s.seeds.ledge; i++) {
    ctx.font = '14px sans-serif'; ctx.textAlign = 'center';
    if (rotated) ctx.fillText('🌰', canvas.width - 20 - i * 19, canvas.height - 59);
    else ctx.fillText('🌰', canvas.width - 65, q.y - 30 - i * 18);
  }
}

function drawOutsideAnts(s) {
  for (const ant of s.ants) {
    if (ant.s !== 1) continue;
    const q = P(ant.x, ant.y);
    drawAnt(q.x, q.y, ant.c, 1);
  }
  // Waystation shuttles are not colony ants — they belong to the work.
  for (const runner of s.runners || []) {
    const q = P(runner.x, runner.y);
    drawAnt(q.x, q.y, runner.c, 1);
  }
}

let rainDrops = [];
function drawRain() {
  while (rainDrops.length < 65) {
    rainDrops.push({ x: Math.random() * canvas.width, y: Math.random() * canvas.height, speed: 4 + Math.random() * 4 });
  }
  ctx.strokeStyle = 'rgba(206,226,235,.52)'; ctx.lineWidth = 1.2;
  for (const drop of rainDrops) {
    drop.y += drop.speed;
    drop.x -= 1;
    if (drop.y > canvas.height) { drop.y = -10; drop.x = Math.random() * canvas.width; }
    ctx.beginPath(); ctx.moveTo(drop.x, drop.y); ctx.lineTo(drop.x - 3, drop.y + 11); ctx.stroke();
  }
}

// ---------- Burrow rendering ----------
function burrowGeom(s) {
  const cell = Math.floor(Math.min((canvas.width - 28) / s.gridDim.cols, (canvas.height - 78) / s.gridDim.rows));
  return {
    cell,
    ox: Math.floor((canvas.width - cell * s.gridDim.cols) / 2),
    oy: 58,
  };
}

function drawBurrow(s, now) {
  const geo = burrowGeom(s);
  drawEarth(s, geo, now);
  drawCaveNetwork(s, geo);
  drawBuildFrontiers(s, geo, now);
  drawRoomLinks(s, geo);
  drawRooms(s, geo, now);
  drawBuildOrders(s, geo, now);
  drawHearth(s, geo, now);
  drawInsideAnts(s, geo);
  drawBurrowDock(s, geo);
  drawBurrowHover(s, geo);
}

function drawEarth(s, geo, now) {
  const seasonName = s.seasons[s.seasonIdx].name;
  ctx.fillStyle = seasonName === 'Winter' ? '#dce6e6' : (s.raining ? '#9eb6bc' : '#c7d7c0');
  ctx.fillRect(0, 0, canvas.width, geo.oy);

  const grad = ctx.createLinearGradient(0, geo.oy, 0, canvas.height);
  grad.addColorStop(0, '#9b7654');
  grad.addColorStop(.45, '#7e5b43');
  grad.addColorStop(1, '#604332');
  ctx.fillStyle = grad;
  ctx.fillRect(0, geo.oy, canvas.width, canvas.height - geo.oy);

  // grass lip
  ctx.fillStyle = seasonName === 'Winter' ? '#b6c5b8' : '#718d5b';
  ctx.fillRect(0, geo.oy - 5, canvas.width, 7);
  ctx.strokeStyle = seasonName === 'Winter' ? '#8ba08d' : '#587548';
  for (let x = 4; x < canvas.width; x += 9) {
    ctx.beginPath(); ctx.moveTo(x, geo.oy - 3); ctx.lineTo(x + Math.sin(x + now / 900) * 2, geo.oy - 10 - x % 5); ctx.stroke();
  }

  // soil strata, roots, and pebbles
  ctx.strokeStyle = 'rgba(62,41,29,.13)'; ctx.lineWidth = 1.3;
  for (let r = 0; r < 7; r++) {
    const y = geo.oy + 55 + r * 88;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= canvas.width; x += 35) ctx.lineTo(x, y + Math.sin(x / 55 + r) * 6);
    ctx.stroke();
  }
  for (let i = 0; i < 34; i++) {
    const x = 12 + (i * 113) % (canvas.width - 24);
    const y = geo.oy + 18 + (i * 79) % Math.max(50, canvas.height - geo.oy - 30);
    ctx.fillStyle = i % 2 ? 'rgba(58,40,29,.12)' : 'rgba(225,192,145,.09)';
    ctx.beginPath(); ctx.ellipse(x, y, 2 + i % 4, 1.5 + i % 3, i, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(61,77,45,.2)'; ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const x = 25 + i * 91;
    ctx.beginPath(); ctx.moveTo(x, geo.oy);
    ctx.bezierCurveTo(x + 8, geo.oy + 25, x - 14, geo.oy + 48, x + 3, geo.oy + 72 + i * 4); ctx.stroke();
  }
}

function isDug(s, c, r) {
  return r >= 0 && c >= 0 && r < s.gridDim.rows && c < s.gridDim.cols && s.grid[r][c] !== '#';
}

function cellRect(geo, c, r) {
  return { x: geo.ox + c * geo.cell, y: geo.oy + r * geo.cell, size: geo.cell };
}

function drawCaveNetwork(s, geo) {
  const fill = '#49362c';
  for (let r = 0; r < s.gridDim.rows; r++) {
    for (let c = 0; c < s.gridDim.cols; c++) {
      if (!isDug(s, c, r)) continue;
      const { x, y, size } = cellRect(geo, c, r);
      ctx.fillStyle = fill;
      roundRect(x + 4, y + 4, size - 8, size - 8, size * .28);
      ctx.fill();
      if (isDug(s, c + 1, r)) ctx.fillRect(x + size / 2, y + size * .28, size, size * .44);
      if (isDug(s, c, r + 1)) ctx.fillRect(x + size * .28, y + size / 2, size * .44, size);

      ctx.fillStyle = 'rgba(255,220,163,.035)';
      roundRect(x + 7, y + 7, size - 14, size - 14, size * .22);
      ctx.fill();
    }
  }
}

function frontierCells(s) {
  const cells = [];
  if (s.room.used >= s.room.cap) return cells;
  const occupiedBuilds = new Set(s.builds.map(b => `${b.c},${b.r}`));
  for (let r = 0; r < s.gridDim.rows; r++) for (let c = 0; c < s.gridDim.cols; c++) {
    if (r < 2 || (c === 4 && r === 2)) continue;
    if (occupiedBuilds.has(`${c},${r}`)) continue;
    if (s.grid[r][c] !== '#') {
      if (s.grid[r][c] === '.') cells.push({ c, r });
      continue;
    }
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => isDug(s, c + dc, r + dr))) cells.push({ c, r });
  }
  return cells;
}

function drawBuildFrontiers(s, geo, now) {
  const canAfford = tool === 'garden' ? s.store.leaves >= 2
    : (tool === 'nursery' ? s.store.nectar >= 2 : s.store.nectar >= 2 && s.store.leaves >= 2);
  const pulse = .5 + .5 * Math.sin(now / 420);
  for (const f of frontierCells(s)) {
    const { x, y, size } = cellRect(geo, f.c, f.r);
    ctx.fillStyle = tool === 'garden'
      ? `rgba(154,181,111,${.06 + pulse * .05})`
      : (tool === 'nursery' ? `rgba(222,153,178,${.06 + pulse * .05})` : `rgba(211,174,105,${.06 + pulse * .05})`);
    roundRect(x + 4, y + 4, size - 8, size - 8, size * .25);
    ctx.fill();
    ctx.strokeStyle = canAfford
      ? (tool === 'garden' ? 'rgba(190,218,146,.65)' : (tool === 'nursery' ? 'rgba(242,186,205,.68)' : 'rgba(231,198,132,.68)'))
      : 'rgba(218,203,177,.26)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 5]);
    roundRect(x + 6, y + 6, size - 12, size - 12, size * .2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (hoverCell && hoverCell.c === f.c && hoverCell.r === f.r) {
      ctx.font = `${Math.floor(size * .38)}px sans-serif`; ctx.textAlign = 'center';
      ctx.globalAlpha = canAfford ? .9 : .4;
      ctx.fillText(tool === 'garden' ? '🍄' : (tool === 'nursery' ? '♡' : '▣'), x + size / 2, y + size * .62);
      ctx.globalAlpha = 1;
    }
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
      const other = byCell.get(`${room.c + dc},${room.r + dr}`);
      if (!other || !['garden', 'nursery'].includes(other.kind)) continue;
      if (other.kind === 'garden' && (dc < 0 || (dc === 0 && dr < 0))) continue;
      const b = cellRect(geo, other.c, other.r);
      ctx.strokeStyle = other.kind === 'nursery'
        ? 'rgba(225,164,184,.34)'
        : 'rgba(174,202,126,.32)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(a.x + a.size / 2, a.y + a.size / 2);
      ctx.lineTo(b.x + b.size / 2, b.y + b.size / 2);
      ctx.stroke();
    }
  }
}

function drawRooms(s, geo, now) {
  for (const room of s.rooms) {
    const { x, y, size } = cellRect(geo, room.c, room.r);
    const cx = x + size / 2, cy = y + size / 2;
    const pulse = .5 + .5 * Math.sin(now / 300 + room.c);
    if (room.glow) {
      ctx.fillStyle = room.kind === 'garden' ? 'rgba(189,213,132,.18)'
        : (room.kind === 'nursery' ? 'rgba(238,167,191,.18)' : 'rgba(227,191,120,.18)');
      ctx.beginPath(); ctx.arc(cx, cy, size * .58, 0, Math.PI * 2); ctx.fill();
    }

    ctx.fillStyle = room.kind === 'garden' ? '#46533b' : (room.kind === 'nursery' ? '#63454b' : '#5e4b34');
    roundRect(x + 5, y + 5, size - 10, size - 10, size * .3);
    ctx.fill();
    ctx.strokeStyle = room.kind === 'garden' ? 'rgba(164,190,117,.72)'
      : (room.kind === 'nursery' ? 'rgba(226,151,177,.75)' : 'rgba(220,184,112,.76)');
    ctx.lineWidth = 1.8;
    roundRect(x + 6, y + 6, size - 12, size - 12, size * .28);
    ctx.stroke();

    if (room.kind === 'garden') drawGardenRoom(room, cx, cy, size, now);
    else if (room.kind === 'nursery') drawNurseryRoom(room, cx, cy, size);
    else drawLarderRoom(cx, cy, size);

    if (room.active) {
      ctx.strokeStyle = room.kind === 'garden' ? '#bfd68f' : '#edb1c6';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, size * .39, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * room.progress);
      ctx.stroke();
    }
    if (room.focused) {
      ctx.strokeStyle = room.kind === 'garden'
        ? `rgba(224,238,177,${.26 + .28 * pulse})`
        : `rgba(255,210,225,${.26 + .28 * pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, size * (.46 + .018 * pulse), 0, Math.PI * 2); ctx.stroke();
    }
    if (room.bonus > 0) {
      ctx.fillStyle = room.kind === 'garden' ? '#dce8ac' : '#f2c3d1';
      ctx.font = `700 ${Math.max(7, Math.floor(size * .14))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`+${room.bonus}%`, cx, y + size - 8);
    }
    if (room.waiting) drawWaitingIcon(room.waiting, cx, cy, size);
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
  ctx.fillStyle = 'rgba(190,211,142,.7)';
  for (let i = 0; i < 3; i++) {
    const angle = now / 2300 + i * 2.1;
    const radius = size * .21;
    ctx.beginPath(); ctx.arc(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, 1.3, 0, Math.PI * 2); ctx.fill();
  }
}

function drawNurseryRoom(room, cx, cy, size) {
  const count = room.active ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const x = cx + (i - (count - 1) / 2) * size * .18;
    const wobble = room.active ? room.progress * .04 : 0;
    ctx.fillStyle = room.active ? '#f6ead8' : '#b9a79d';
    ctx.beginPath();
    ctx.ellipse(x, cy + size * .04, size * (.085 + wobble), size * (.13 + wobble), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(239,174,195,.65)'; ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (room.active && room.progress > .7) {
    ctx.fillStyle = 'rgba(255,230,180,.9)';
    ctx.beginPath(); ctx.arc(cx, cy - size * .23, 2.4, 0, Math.PI * 2); ctx.fill();
  }
}

function drawLarderRoom(cx, cy, size) {
  ctx.fillStyle = '#d9b66f';
  for (const [dx, dy, w, h] of [[-.17, -.14, .16, .25], [.03, -.1, .18, .21], [-.08, .12, .24, .13]]) {
    roundRect(cx + size * dx, cy + size * dy, size * w, size * h, size * .035);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,236,186,.7)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - size * .08, cy + size * .12); ctx.lineTo(cx + size * .16, cy + size * .12); ctx.stroke();
}

function drawWaitingIcon(type, cx, cy, size) {
  const icon = type === 'leaf' ? '🍃'
    : (type === 'nectar' ? '🍯'
      : (type === 'space' ? '▣' : (type === 'reserved' ? 'Ⅱ' : '🍄')));
  ctx.fillStyle = 'rgba(47,36,31,.74)';
  ctx.beginPath(); ctx.arc(cx, cy, size * .19, 0, Math.PI * 2); ctx.fill();
  ctx.font = `${Math.floor(size * .26)}px sans-serif`; ctx.textAlign = 'center';
  ctx.fillText(icon, cx, cy + size * .09);
}

function drawBuildOrders(s, geo, now) {
  for (const build of s.builds) {
    const { x, y, size } = cellRect(geo, build.c, build.r);
    ctx.fillStyle = build.kind === 'garden' ? 'rgba(129,154,91,.2)'
      : (build.kind === 'nursery' ? 'rgba(190,116,145,.2)' : 'rgba(190,151,80,.22)');
    roundRect(x + 4, y + 4, size - 8, size - 8, size * .24);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,239,205,.78)'; ctx.lineWidth = 1.7; ctx.setLineDash([4, 4]);
    ctx.lineDashOffset = -now / 100;
    roundRect(x + 6, y + 6, size - 12, size - 12, size * .2);
    ctx.stroke(); ctx.setLineDash([]);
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
  ctx.fillStyle = '#573b43';
  ctx.beginPath(); ctx.ellipse(cx, cy + 2, size * .25, size * .17, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#edc765'; ctx.font = `${Math.floor(size * .29)}px Georgia, serif`; ctx.textAlign = 'center';
  ctx.fillText('♛', cx, cy - size * .02);
}

function drawInsideAnts(s, geo) {
  for (const ant of s.ants) {
    if (ant.s !== 0) continue;
    drawAnt(geo.ox + ant.x * geo.cell, geo.oy + ant.y * geo.cell, ant.c, geo.cell / 34);
  }
}

function drawBurrowDock(s, geo) {
  const x = geo.ox + geo.cell / 2;
  ctx.fillStyle = '#2d211b';
  ctx.beginPath(); ctx.ellipse(x, geo.oy - 1, geo.cell * .33, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#405442'; ctx.font = '800 10px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('MEADOW', geo.ox + geo.cell, geo.oy - 25);
  ctx.fillStyle = '#66796a'; ctx.font = '10px system-ui, sans-serif';
  ctx.fillText('gifts arrive here', geo.ox + geo.cell, geo.oy - 13);

  let i = 0;
  for (const [type, color] of [['nectar', '#e5c45c'], ['leaves', '#76905b']]) {
    for (let n = 0; n < s.dock[type]; n++, i++) {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(geo.ox + geo.cell * 1.1 + i * 7, geo.oy + 8, 3, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (let n = 0; n < s.seeds.store; n++) {
    ctx.font = '12px sans-serif';
    ctx.fillText('🌰', geo.ox + geo.cell * 2.2 + n * 14, geo.oy + 14);
  }
}

function drawBurrowHover(s, geo) {
  if (!hoverCell || hoverCell.c < 0 || hoverCell.r < 0 || hoverCell.c >= s.gridDim.cols || hoverCell.r >= s.gridDim.rows) return;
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
  if (carry & 1) {
    ctx.fillStyle = '#e8c459'; ctx.beginPath(); ctx.arc(x + 1 * s, y - 5 * s, 2.5 * s, 0, Math.PI * 2); ctx.fill();
  }
  if (carry & 2) {
    ctx.fillStyle = '#78945d';
    ctx.save(); ctx.translate(x + 1 * s, y - 5 * s); ctx.rotate(-.4);
    ctx.beginPath(); ctx.ellipse(0, 0, 3.2 * s, 1.9 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  if (carry & 4) {
    ctx.font = `${Math.floor(8 * s)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('🌰', x, y - 5 * s);
  }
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

// Bloom & Burrow — game server. Zero dependencies.
// Serves the web client, seats the two players, runs the authoritative
// simulation, streams state over Server-Sent Events, and keeps the colony on
// disk so the next evening opens where the last one ended.

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createGame, tick, command, publicState, restoreGame, saveGame, score, colonyTier } = require('./game');
const bot = require('./bot');

const PORT = process.env.PORT || 8420;
const WEB = path.join(__dirname, '..', 'web');
const TICK = 0.05;
const DEMO = !!process.env.DEMO;
const SPEEDS = [0.5, 1, 1.5, 2, 3];
let simSpeed = Math.max(0.1, +(process.env.SPEED || 1));
let speedAcc = 0;

// ---- the kept colony ----
const SAVE_PATH = process.env.SAVE || path.join(__dirname, 'colony.json');
function loadColony() {
  try { return restoreGame(JSON.parse(fs.readFileSync(SAVE_PATH, 'utf8'))); } catch (e) { return null; }
}
function saveColony() {
  try {
    fs.writeFileSync(SAVE_PATH + '.tmp', saveGame(game));
    fs.renameSync(SAVE_PATH + '.tmp', SAVE_PATH);
  } catch (e) { /* disk hiccup — next time */ }
}
let game = loadColony() || createGame();

// ---- the chronicle: postcards on a shelf, across colonies ----
const CHRON_PATH = path.join(__dirname, 'chronicle.json');
let chronicle = { colonies: 0, best: { score: 0, year: 0, ants: 0, tier: '' }, postcards: [], lastPlayed: null };
try { chronicle = { ...chronicle, ...JSON.parse(fs.readFileSync(CHRON_PATH, 'utf8')) }; } catch (e) { /* first dawn */ }
if (!Array.isArray(chronicle.postcards)) chronicle.postcards = [];
function saveChronicle() {
  try { fs.writeFileSync(CHRON_PATH, JSON.stringify(chronicle)); } catch (e) { /* next time */ }
}
function chronicleUpdate() {
  const sc = score(game);
  if (sc > chronicle.best.score) {
    chronicle.best = { score: sc, year: game.year, ants: game.ants.length, tier: colonyTier(game.ants.length) };
  }
  chronicle.lastPlayed = new Date().toISOString().slice(0, 10);
  saveChronicle();
}
let lastPostcard = game.postcard ? game.postcard.id : null;

let manualPaused = false;

// ---- seats ----
// role -> { token, res, seenAt, joinedAt } for a person, { bot: true } for the
// partner bot, or null. A person holds a seat only while their page is alive:
// the page pings every few seconds, so a stale connection held open by a proxy
// can never lock a seat. A bot's seat can always be taken.
const players = { bloom: null, burrow: null };
const botStates = { bloom: null, burrow: null };
const ALIVE_MS = 12000;
const other = role => (role === 'bloom' ? 'burrow' : 'bloom');

function roleStatus(role) {
  const p = players[role];
  if (!p) return 'free';
  if (p.bot) return 'bot';
  if (Date.now() - p.seenAt < ALIVE_MS) return 'human';
  return 'free';
}
function putBot(role) {
  players[role] = { bot: true };
  botStates[role] = bot.newBotState({ partnerHuman: roleStatus(other(role)) === 'human', patience: 8 });
}
function refreshBots() {
  for (const role of ['bloom', 'burrow']) {
    if (players[role] && players[role].bot && botStates[role]) {
      botStates[role].partnerHuman = roleStatus(other(role)) === 'human';
      botStates[role].patience = botStates[role].partnerHuman ? 8 : 3;
    }
  }
}
function roleByToken(token) {
  if (!token) return null;
  for (const role of ['bloom', 'burrow']) {
    const p = players[role];
    if (p && !p.bot && p.token === token) return role;
  }
  return null;
}
function seatHuman(role, token) {
  const old = players[role];
  players[role] = { token, res: old && !old.bot && old.token === token ? old.res : null, seenAt: Date.now() };
  botStates[role] = null;
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (ch) => { data += ch; if (data.length > 10000) req.destroy(); });
    req.on('end', () => resolve(data));
  });
}
function sendJSON(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(obj));
}
function note(msg) {
  game.toasts.push({ id: Date.now() + Math.random(), msg, bad: false, role: 'all', important: true });
  if (game.toasts.length > 12) game.toasts.shift();
}
const NAME = { bloom: 'Bloom', burrow: 'Burrow' };

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  // ---- join: take a seat ----
  // A person may take any seat that is free or held by the bot. If they are
  // leaving their own other seat to do it (or the other seat is empty), the
  // bot moves across, so "let me try Burrow" never stops the colony.
  if (req.method === 'POST' && url.pathname === '/join') {
    let body = {};
    try { body = JSON.parse(await readBody(req) || '{}'); } catch (e) { /* fall through */ }
    const role = body.role;
    if (role !== 'bloom' && role !== 'burrow') return sendJSON(res, 400, { error: 'bad role' });
    const mine = roleByToken(body.token);
    if (mine === role) { players[role].seenAt = Date.now(); return sendJSON(res, 200, { token: body.token, role }); }
    if (roleStatus(role) === 'human') return sendJSON(res, 409, { error: 'role taken' });
    const hadBot = roleStatus(role) === 'bot';
    const token = mine ? body.token : crypto.randomBytes(12).toString('hex');
    if (mine) {
      // Switching seats: the bot (if it was here) takes the seat I leave.
      players[mine] = null;
      if (hadBot) putBot(mine);
    }
    seatHuman(role, token);
    // Taking the bot's seat while the other seat is empty keeps a solo game
    // going: the bot simply moves across.
    if (!mine && hadBot && roleStatus(other(role)) === 'free') putBot(other(role));
    refreshBots();
    if (hadBot) note(`A person took over ${NAME[role]} from the bot.`);
    return sendJSON(res, 200, { token, role });
  }

  // ---- commands ----
  if (req.method === 'POST' && url.pathname === '/cmd') {
    let body = {};
    try { body = JSON.parse(await readBody(req) || '{}'); } catch (e) { /* fall through */ }
    const role = roleByToken(body.token);
    if (!role) return sendJSON(res, 403, { error: 'unknown token' });
    players[role].seenAt = Date.now();
    switch (body.type) {
      case 'ping':
        break;
      case 'restart':
        chronicle.colonies++;
        chronicleUpdate();
        game = createGame();
        lastPostcard = null;
        manualPaused = false;
        for (const r of ['bloom', 'burrow']) if (players[r] && players[r].bot) putBot(r);
        saveColony();
        break;
      case 'pause':
        manualPaused = !manualPaused;
        note(manualPaused ? `${NAME[role]} paused the colony.` : `${NAME[role]} woke the colony.`);
        if (manualPaused) saveColony();
        break;
      case 'speed': {
        const next = SPEEDS.includes(+body.speed) ? +body.speed : 1;
        if (next !== simSpeed) {
          simSpeed = next;
          speedAcc = 0;
          note(next === 1 ? `${NAME[role]} set the colony back to its natural pace.` : `${NAME[role]} set the pace to ${next}×.`);
        }
        break;
      }
      case 'bot': {
        // Invite the bot into the other seat, unless a person is there.
        const o = other(role);
        if (roleStatus(o) === 'free') { putBot(o); refreshBots(); note(`A gentle bot joined as ${NAME[o]}.`); }
        break;
      }
      case 'swap': {
        // Trade seats with whoever holds the other one — person, bot, or nobody.
        const o = other(role);
        const mine = players[role];
        const theirs = roleStatus(o) === 'free' ? null : players[o];
        players[o] = mine;
        players[role] = theirs;
        const bs = botStates[o];
        botStates[o] = null;
        botStates[role] = theirs && theirs.bot ? (bs || bot.newBotState()) : null;
        refreshBots();
        note(theirs && !theirs.bot ? 'Bloom and Burrow swapped seats.' : `${NAME[role]} moved to ${NAME[o]}.`);
        break;
      }
      default:
        command(game, role, body);
    }
    return sendJSON(res, 200, { ok: true, role: roleByToken(body.token) });
  }

  // ---- SSE state stream ----
  if (req.method === 'GET' && url.pathname === '/events') {
    const token = url.searchParams.get('token');
    const role = roleByToken(token);
    if (!role) return sendJSON(res, 403, { error: 'unknown token' });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache',
      'Connection': 'keep-alive', 'Access-Control-Allow-Origin': '*', 'X-Accel-Buffering': 'no',
    });
    res.write(': hello\n\n');
    const p = players[role];
    if (p.res && p.res !== res) { try { p.res.end(); } catch (e) { /* gone */ } }
    p.res = res;
    p.seenAt = Date.now();
    req.on('close', () => {
      for (const r of ['bloom', 'burrow']) if (players[r] && players[r].res === res) players[r].res = null;
    });
    return;
  }

  // ---- lobby state ----
  if (req.method === 'GET' && url.pathname === '/state') {
    return sendJSON(res, 200, {
      roles: { bloom: roleStatus('bloom'), burrow: roleStatus('burrow') },
      colony: { year: game.year, season: ['Spring', 'Summer', 'Autumn', 'Winter'][game.seasonIdx], hands: game.ants.length },
      chronicle,
    });
  }

  // ---- static client ----
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  p = path.normalize(p).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(WEB, p);
  if (!file.startsWith(WEB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---- main loop ----
let saveAcc = 0;
setInterval(() => {
  const sb = roleStatus('bloom'), su = roleStatus('burrow');
  const anyHuman = sb === 'human' || su === 'human';
  const both = DEMO ? anyHuman : (sb !== 'free' && su !== 'free' && anyHuman);
  if (both && !manualPaused && !game.gameOver) {
    speedAcc += simSpeed;
    const steps = Math.floor(speedAcc);
    speedAcc -= steps;
    for (let i = 0; i < steps; i++) {
      for (const r of ['bloom', 'burrow']) {
        if (DEMO && !botStates[r] && !(players[r] && !players[r].bot && roleStatus(r) === 'human')) botStates[r] = bot.newBotState();
        const isBot = players[r] && players[r].bot;
        if ((isBot || (DEMO && roleStatus(r) !== 'human')) && botStates[r]) bot.act(game, r, botStates[r], TICK);
      }
      tick(game, TICK);
    }
    saveAcc += TICK;
    if (saveAcc >= 20) { saveAcc = 0; saveColony(); }
  }

  if (game.postcard && game.postcard.id !== lastPostcard) {
    lastPostcard = game.postcard.id;
    chronicle.postcards.push({ ...game.postcard, date: new Date().toISOString().slice(0, 10) });
    if (chronicle.postcards.length > 16) chronicle.postcards.shift();
    chronicleUpdate();
    saveColony();
  }

  const state = publicState(game);
  state.waiting = !both;
  state.paused = manualPaused;
  state.speed = simSpeed;
  state.speeds = SPEEDS;
  state.roles = { bloom: sb, burrow: su };
  const json = JSON.stringify(state);
  for (const role of ['bloom', 'burrow']) {
    const p = players[role];
    if (p && !p.bot && p.res) {
      try { p.res.write(`data: {"you":"${role}",${json.slice(1)}\n\n`); } catch (e) { p.res = null; }
    }
  }
}, TICK * 1000);

process.on('SIGTERM', () => { saveColony(); process.exit(0); });
process.on('SIGINT', () => { saveColony(); process.exit(0); });

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Bloom & Burrow server on http://0.0.0.0:${PORT}`);
});

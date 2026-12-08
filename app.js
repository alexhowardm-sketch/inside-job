'use strict';
const $ = (s) => document.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `$${n.toLocaleString('en-US')}`;
const signed = (n) => `<span class="${n > 0 ? 'good' : n < 0 ? 'bad' : 'dim'}">${n > 0 ? '+' : n < 0 ? '−' : '±'}$${Math.abs(n)}</span>`;
const store = (s, k, v) => {
  try {
    if (v === undefined) return JSON.parse(s.getItem(k));
    s.setItem(k, JSON.stringify(v));
  } catch { return null; }
  return v;
};

const COLORS = ['#e5484d', '#f5a524', '#f2e14c', '#46c46e', '#2fc6c0', '#4c8dff', '#8f6bff', '#ec5fb0', '#e8e4da', '#a0744f'];
const HATS = { none: 'No hat', tophat: 'Top hat', visor: 'Visor', crown: 'Crown', cowboy: 'Cowboy', headphones: 'Headphones', bow: 'Bow', halo: 'Halo', beanie: 'Beanie', horns: 'Horns' };
const FACES = { smile: 'Smile', shades: 'Shades', wink: 'Wink', monocle: 'Monocle', grumpy: 'Grumpy', surprised: 'Surprised', moustache: 'Moustache', sleepy: 'Sleepy' };
const GAMES = { slots: '🎰 Slots', highlow: '🃏 High-Low', blackjack: '♠️ Blackjack', roulette: '🎡 Roulette', backroom: '🚪 Backroom' };
const gameName = (g) => GAMES[g].split(' ').slice(1).join(' ');

// ---------- avatars ----------
function avatar(look, cls = '') {
  const eye = (x) => `<circle cx="${x}" cy="46" r="4" fill="#201827"/>`;
  const line = (d, w = 3.5) => `<path d="${d}" fill="none" stroke="#201827" stroke-width="${w}" stroke-linecap="round"/>`;
  const mouth = line('M40 62q10 9 20 0');
  const face = {
    smile: eye(40) + eye(60) + mouth,
    shades: '<path d="M29 41h19v7q-9 8-19 0zM52 41h19v7q-10 8-19 0z" fill="#201827"/>' + line('M47 43h6') + mouth,
    wink: eye(40) + line('M55 46h10') + mouth,
    monocle: eye(40) + eye(60) + '<circle cx="60" cy="46" r="10" fill="none" stroke="#8a6414" stroke-width="3"/>' + line('M69 51q4 14-2 22', 1.5) + line('M42 64h16'),
    grumpy: eye(40) + eye(60) + line('M33 37l13 5M67 37l-13 5') + line('M41 67q9-8 18 0'),
    surprised: eye(40) + eye(60) + '<circle cx="50" cy="64" r="6" fill="#201827"/>',
    moustache: eye(40) + eye(60) + '<path d="M50 58q-8-6-16 4q10 7 16 0q6 7 16 0q-8-10-16-4z" fill="#201827"/>',
    sleepy: line('M35 47h10M55 47h10') + line('M44 64h12'),
  }[look.face] || '';
  const hat = {
    tophat: '<path d="M33 18V-8h34v26h12v7H21v-7z" fill="#15101c" stroke="#fff3" /><path d="M33 9h34v8H33z" fill="#c4203a"/>',
    visor: '<path d="M18 31q32-24 64 0l10 5q-42-14-84 0z" fill="#1f9d6b" stroke="#0c4a31" stroke-width="2"/>',
    crown: '<path d="M27 22V-4l12 12L50-8l11 16L73-4v26z" fill="#ffd34d" stroke="#8a6414" stroke-width="2.5"/>',
    cowboy: '<path d="M31 20q0-30 19-22q19-8 19 22z" fill="#8a5a33"/><path d="M6 15q44 22 88 0q-8 19-44 17Q14 34 6 15z" fill="#6b4226"/>',
    headphones: '<path d="M12 52Q10 4 50 4t38 48" fill="none" stroke="#15101c" stroke-width="7"/><rect x="3" y="42" width="15" height="27" rx="6" fill="#e7b54a"/><rect x="82" y="42" width="15" height="27" rx="6" fill="#e7b54a"/>',
    bow: '<path d="M50 14L27 2v24zM50 14L73 2v24z" fill="#ec5fb0" stroke="#7d1f55" stroke-width="2"/><circle cx="50" cy="14" r="6" fill="#7d1f55"/>',
    halo: '<ellipse cx="50" cy="0" rx="25" ry="7" fill="none" stroke="#ffe27a" stroke-width="5"/>',
    beanie: '<path d="M22 29Q24-2 50-2t28 31q-28-11-56 0z" fill="#3b6fd6"/><circle cx="50" cy="-4" r="7" fill="#e8e4da"/>',
    horns: '<path d="M27 24Q14 8 22-6q4 14 20 18zM73 24q13-16 5-30q-4 14-20 18z" fill="#c4203a"/>',
  }[look.hat] || '';
  const color = COLORS.includes(look.color) ? look.color : COLORS[0];
  return `<svg class="avatar ${cls}" viewBox="0 -14 100 112" aria-hidden="true">
    <circle cx="50" cy="52" r="42" fill="${color}"/>
    <circle cx="50" cy="52" r="37" fill="none" stroke="#fff" stroke-width="9" stroke-dasharray="12 17"/>
    <circle cx="50" cy="52" r="30" fill="#f6e7cf"/>${face}${hat}</svg>`;
}

// ---------- state ----------
const profile = store(localStorage, 'ij-profile') || { name: '', look: { color: COLORS[Math.floor(Math.random() * 10)], hat: 'none', face: 'smile' } };
let session = store(sessionStorage, 'ij-session');
const linked = new URLSearchParams(location.search).get('room');
if (session && linked && linked.toUpperCase() !== session.code) session = null; // followed a link to another room
let S = null;          // latest view from the server
let source = null;
let screen = '';
let urls = [];
let online = false;
const ui = { tab: 'slots', bet: 50, last: {}, target: null, spinning: false, sabKind: null, number: 7, night: 0 };
let clockAt = 0;
const msLeft = (ms) => Math.max(0, ms - (performance.now() - clockAt));
const secs = (ms) => Math.ceil(msLeft(ms) / 1000);
const clock = (ms) => { const s = secs(ms); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

async function post(url, body) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (j.error) { toast(j.error); return null; }
    return j;
  } catch {
    toast('Cannot reach the game server');
    return null;
  }
}

async function act(type, data) {
  const j = await post('/api/act', { code: session.code, token: session.token, type, data });
  if (j?.gone) leaveLocal('That room has closed');
  return j;
}

function connect() {
  source?.close();
  source = new EventSource(`/events?code=${session.code}&token=${session.token}`);
  source.onmessage = (e) => { S = JSON.parse(e.data); clockAt = performance.now(); render(); };
  source.addEventListener('gone', () => leaveLocal('That room has closed'));
}

function leaveLocal(msg) {
  source?.close();
  session = null;
  S = null;
  try { sessionStorage.removeItem('ij-session'); } catch { /* private mode */ }
  history.replaceState(null, '', '/');
  render();
  if (msg) toast(msg);
}

// Only touch the DOM when a section actually changed, so typing is not interrupted.
function set(id, html) {
  const el = document.getElementById(id);
  if (!el || el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}

const byId = (id) => S.players.find((p) => p.id === id);

function lookEditor(look) {
  return `<div class="center">${avatar(look)}</div>
    <div class="swatches">${COLORS.map((c) => `<button class="swatch ${c === look.color ? 'on' : ''}" style="background:${c}" data-do="look" data-key="color" data-val="${c}" aria-label="Colour ${c}"></button>`).join('')}</div>
    <h3>Hat</h3><div class="row chips">${Object.entries(HATS).map(([k, v]) => `<button class="${k === look.hat ? 'on' : ''}" data-do="look" data-key="hat" data-val="${k}">${v}</button>`).join('')}</div>
    <h3 style="margin-top:10px">Face</h3><div class="row chips">${Object.entries(FACES).map(([k, v]) => `<button class="${k === look.face ? 'on' : ''}" data-do="look" data-key="face" data-val="${k}">${v}</button>`).join('')}</div>`;
}

const chatBox = (hint, tall = '') => `<h3>${hint}</h3><div class="log ${tall}" id="log" aria-live="polite"></div>
  <form class="row" id="chatform"><input class="grow" type="text" id="chat" maxlength="200" placeholder="Say something…" autocomplete="off" style="width:auto"><button>Send</button></form>`;

function drawChat() {
  const log = $('#log');
  if (!log) return;
  const stick = !log._html || log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  set('log', S.chat.map((m) => m.sys
    ? `<div class="msg sys">${esc(m.text)}</div>`
    : `<div class="msg ${m.ghost ? 'ghost' : ''}"><b style="color:${byId(m.who)?.look.color || '#ccc'}">${esc(m.name)}${m.ghost ? ' (out)' : ''}:</b> ${esc(m.text)}</div>`).join(''));
  if (stick) log.scrollTop = log.scrollHeight;
}

function feedList() {
  if (!S.feed?.length) return '<p class="dim">No bets yet.</p>';
  return `<ul class="feed">${[...S.feed].reverse().map((f) => {
    const p = f.who && byId(f.who);
    return `<li>${p ? avatar(p.look, 'mini') : '<span style="width:26px;text-align:center">❔</span>'}<div><b>${p ? esc(p.name) : 'Someone'}</b> · ${gameName(f.game)} · $${f.bet}<br><span class="dim">${esc(f.detail)}</span></div>${signed(f.net)}</li>`;
  }).join('')}</ul>`;
}

function ledgerTable() {
  const rows = S.players.filter((p) => !p.spectator).map((p) => ({ p, ...(S.ledger?.[p.id] || { net: 0, plays: 0 }) }));
  if (S.ledger?.['?']) rows.push({ p: null, ...S.ledger['?'] });
  return `<table><tr><th>Player</th><th class="num">Plays</th><th class="num">Net</th></tr>${rows.map((r) =>
    `<tr><td>${r.p ? esc(r.p.name) : '🌑 In the dark'}</td><td class="num">${r.plays}</td><td class="num">${signed(r.net)}</td></tr>`).join('')}</table>`;
}

const hud = () => `<div class="hud"><div class="row"><div class="grow"><span class="bank" id="bank"></span> <span class="dim" id="goal"></span></div><div class="center"><div class="small dim" id="phaseName"></div><div class="timer" id="timer"></div></div></div><div class="bar"><i id="bar"></i></div></div>`;

function drawHud(name) {
  set('bank', money(S.bank));
  set('goal', `of ${money(S.goal)} goal`);
  set('phaseName', name);
  const bar = $('#bar');
  if (bar) bar.style.width = `${Math.min(100, (100 * S.bank) / S.goal)}%`;
}

// ---------- screens ----------
const screens = {
  home: {
    build() {
      const code = new URLSearchParams(location.search).get('room') || '';
      app.innerHTML = `<h1>INSIDE JOB</h1>
        <p class="center dim">One shared bankroll. One goal. One of you wants it all to burn.</p>
        <div class="grid2">
          <div class="card"><h2>Play</h2>
            <p><label>Your name<input type="text" id="name" maxlength="14" autocomplete="nickname" value="${esc(profile.name)}"></label></p>
            <form class="row" id="joinform"><input class="grow" type="text" id="code" maxlength="4" placeholder="Room code" value="${esc(code.toUpperCase().slice(0, 4))}" autocapitalize="characters" autocomplete="off" style="text-transform:uppercase;width:auto" aria-label="Room code"><button class="primary">Join</button></form>
            <p class="center dim">or</p>
            <button data-do="create" style="width:100%">Create a private room</button>
          </div>
          <div class="card"><h2>Your look</h2><div id="look"></div></div>
        </div>
        <div class="card"><h2>How to play</h2>
          <p><b>The crew</b> gambles from one shared bank and must reach the goal before the last night ends. Smart bets pay off over time.</p>
          <p><b>The saboteur</b> (one of you, chosen secretly) wants the bank to miss the goal: by betting badly, rigging machines, jinxing people and cutting the lights.</p>
          <p class="dim">After each night you discuss and vote. Throw out the saboteur and the crew wins at once. All money is pretend.</p></div>`;
    },
    update() { set('look', lookEditor(profile.look)); },
  },

  lobby: {
    build() {
      app.innerHTML = `<div class="card center"><h3>Room code</h3><div class="code">${esc(S.code)}</div><div id="share"></div></div>
        <div class="card"><h3 id="count"></h3><div class="people" id="people"></div></div>
        <div class="grid2">
          <div><div class="card">${chatBox('Lobby chat')}</div><div class="card"><h2>Your look</h2><div id="look"></div></div></div>
          <div class="card settings"><h2>House rules</h2><div id="settings"></div></div>
        </div>
        <div id="startbar"></div>
        <p class="center"><button data-do="leave">Leave room</button></p>`;
    },
    update() {
      const host = S.you === S.host;
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
      const base = local && urls[0] ? urls[0] : location.origin;
      const others = local ? urls.slice(1) : [];
      set('share', `<p class="dim">${online ? 'Send your friends this link:' : 'On the same Wi-Fi, open:'}</p><span class="url">${esc(base)}/?room=${esc(S.code)}</span>${others.length ? `<p class="small dim">If that does not load, try ${others.map(esc).join(' or ')}</p>` : ''}`);
      set('count', `Players ${S.players.length}/10`);
      set('people', S.players.map((p) => `<div class="person ${p.connected ? '' : 'out'}">${avatar(p.look)}<b>${esc(p.name)}</b><span class="small dim">${p.id === S.host ? '★ host' : p.id === S.you ? 'you' : '&nbsp;'}</span></div>`).join(''));
      set('look', lookEditor(byId(S.you).look));
      const s = S.settings;
      const sel = (key, label, values, fmt = (v) => v) => {
        const all = values.includes(s[key]) ? values : [...values, s[key]];
        return `<label>${label}<select data-setting="${key}" ${host ? '' : 'disabled'}>${all.map((v) => `<option value="${v}" ${v === s[key] ? 'selected' : ''}>${fmt(v)}</option>`).join('')}</select></label>`;
      };
      const yes = (v) => (v ? 'Yes' : 'No');
      set('settings', sel('difficulty', 'Difficulty', ['easy', 'normal', 'hard']) + sel('nights', 'Nights', [3, 4, 5, 6, 8]) +
        sel('plays', 'Bets per player per night', [3, 4, 6, 8, 10]) + sel('floorSecs', 'Night length', [60, 90, 120, 180], (v) => `${v}s`) +
        sel('talkSecs', 'Discussion', [30, 60, 90, 120, 180], (v) => `${v}s`) + sel('voteSecs', 'Voting', [20, 30, 45, 60], (v) => `${v}s`) +
        sel('startBank', 'Starting bank', [500, 1000, 2000], money) + sel('maxBet', 'Table limit', [50, 100, 200], money) +
        sel('sabotages', 'Sabotages per night', [1, 2, 3, 4]) + sel('revealRole', 'Reveal role when voted out', [true, false], yes) +
        sel('anonVotes', 'Secret ballot', [false, true], yes) +
        `<p class="dim small">Goal with these rules: <b>${money(S.goalPreview)}</b></p>`);
      set('startbar', host
        ? `<button class="primary" style="width:100%" data-do="start" ${S.players.length < 3 ? 'disabled' : ''}>${S.players.length < 3 ? 'Waiting for at least 3 players' : 'Start the game'}</button>`
        : '<p class="center dim">Waiting for the host to start…</p>');
      drawChat();
    },
  },

  reveal: {
    build() {
      app.innerHTML = `<div class="card hero secret"><h2>Your role is secret</h2><p class="dim">Check nobody is looking, then hold the button.</p>
        <button class="primary" id="peek">Hold to see your role</button><div id="role" style="min-height:120px;margin-top:20px"></div><p class="dim">Doors open in <span id="timer"></span></p></div>`;
    },
    update() {},
  },

  floor: {
    build() {
      app.innerHTML = `${hud()}<div id="banners"></div><div class="grid2"><div>
          <div class="tabs" id="tabs"></div><div id="panel"></div><div class="card" id="betbox"></div></div>
          <div><div class="card"><h3>Live bets</h3><div id="feed"></div></div><div class="card"><h3>The table</h3><div id="who"></div></div></div></div>`;
    },
    update() {
      drawHud(`Night ${S.night}/${S.settings.nights}`);
      const me = S.me;
      const playing = byId(S.you).alive && !byId(S.you).spectator;
      set('banners', [
        !playing ? '<div class="banner">You are out. Watch quietly.</div>' : '',
        me.frozen ? '<div class="banner">🧊 Your hands are frozen. Wait a moment.</div>' : '',
        S.blackout ? '<div class="banner">🌑 Lights out! Bets are anonymous right now.</div>' : '',
      ].join(''));
      set('tabs', Object.entries(GAMES).map(([k, v]) => `<button class="${ui.tab === k ? 'on' : ''} ${S.closed[k] ? 'closed' : ''}" data-do="tab" data-val="${k}">${v}</button>`).join(''));
      set('panel', playing ? panels[ui.tab]() : '');
      const max = Math.min(S.settings.maxBet, S.bank);
      ui.bet = Math.max(S.minBet, Math.min(ui.bet, max));
      const box = $('#betbox');
      box.hidden = !playing || ui.tab === 'backroom';
      const key = `${max}`;
      if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.innerHTML = `<div class="row"><b class="grow">Bet <span id="betv">$${ui.bet}</span></b><span class="dim" id="plays"></span></div><input type="range" id="bet" min="${S.minBet}" max="${Math.max(S.minBet, max)}" step="5" value="${ui.bet}" aria-label="Bet size">`;
      }
      set('plays', `${me.playsLeft} bets left tonight`);
      set('feed', feedList());
      set('who', `<table>${S.players.filter((p) => !p.spectator).map((p) => `<tr><td>${avatar(p.look, 'mini')} ${esc(p.name)}${p.id === S.you ? ' (you)' : ''}</td><td class="num dim">${p.alive ? `${p.playsLeft ?? '?'} left` : 'out'}</td></tr>`).join('')}</table>
        <p><button class="danger" style="width:100%" data-do="meeting" ${!playing || me.meetingUsed ? 'disabled' : ''}>🚨 Emergency meeting</button></p>`);
    },
  },

  meeting: {
    build() {
      app.innerHTML = `${hud()}<div id="verdict"></div><div class="grid2"><div>
        <div class="card"><div class="people" id="people"></div><div id="votebar" style="margin-top:12px"></div></div>
        <div class="card">${chatBox('Discussion', 'tall')}</div></div>
        <div><div class="card"><h3>Tonight's takings</h3><div id="ledger"></div></div><div class="card"><h3>Every bet</h3><div id="feed"></div></div></div></div>`;
    },
    update() {
      drawHud({ talk: 'Discuss', vote: 'Vote now', eject: 'Result' }[S.phase]);
      const me = byId(S.you);
      const can = me.alive && !me.spectator;
      const voting = S.phase === 'vote' && can && !S.myVote;
      set('people', S.players.filter((p) => !p.spectator).map((p) => {
        const n = S.eject?.counts[p.id];
        const from = S.eject?.votes ? Object.entries(S.eject.votes).filter(([, t]) => t === p.id).map(([v]) => esc(byId(v)?.name)).join(', ') : '';
        const note = !p.alive ? 'out' : n ? `${n} vote${n > 1 ? 's' : ''}` : p.voted ? '✓ voted' : '&nbsp;';
        return `<button class="person ${p.alive ? '' : 'out'} ${(S.myVote || ui.target) === p.id ? 'sel' : ''}" data-do="target" data-val="${p.id}" ${voting && p.alive ? '' : 'disabled'}>${avatar(p.look)}<b>${esc(p.name)}</b><span class="small">${note}</span>${from ? `<span class="small dim" style="display:block">${from}</span>` : ''}</button>`;
      }).join(''));
      let bar = '';
      if (!can) bar = '<p class="dim">You are watching. Your chat is only seen by others who are out.</p>';
      else if (S.phase === 'talk') bar = `<button style="width:100%" data-do="ready" ${S.ready ? 'disabled' : ''}>${S.ready ? 'Waiting for the others…' : 'Ready to vote'}</button>`;
      else if (voting) bar = `<div class="row"><button class="primary grow" data-do="vote" ${ui.target ? '' : 'disabled'}>${ui.target ? `Vote out ${esc(byId(ui.target)?.name)}` : 'Tap a player'}</button><button data-do="skip">Skip vote</button></div>`;
      else if (S.phase === 'vote') bar = '<p class="dim">Vote locked in.</p>';
      set('votebar', bar);
      const e = S.eject;
      set('verdict', e ? `<div class="card center"><h2>${e.name ? `${esc(e.name)} was thrown out` : e.tied ? 'Tied vote: nobody leaves' : 'Nobody was thrown out'}</h2>${e.name && e.wasImposter !== null ? `<p class="${e.wasImposter ? 'good' : 'bad'}">${e.wasImposter ? 'They WERE the saboteur.' : 'They were NOT the saboteur.'}</p>` : ''}${e.counts.skip ? `<p class="dim">${e.counts.skip} skipped</p>` : ''}</div>` : '');
      set('ledger', ledgerTable());
      set('feed', feedList());
      drawChat();
    },
  },

  over: {
    build() {
      app.innerHTML = `<div class="card center" id="result"></div><div class="grid2"><div><div class="card"><h3>Money won and lost</h3><div id="totals"></div></div><div class="card">${chatBox('Post-game chat')}</div></div><div class="card"><h3>What the saboteur did</h3><div id="sabs"></div></div></div><div id="again"></div>`;
    },
    update() {
      const imp = byId(S.imposter);
      const youWon = S.role !== 'spectator' && (S.role === 'imposter') === (S.result.winner === 'imposter');
      set('result', `<h1>${S.result.winner === 'crew' ? 'CREW WINS' : 'SABOTEUR WINS'}</h1>${S.role === 'spectator' ? '' : `<p class="${youWon ? 'good' : 'bad'}"><b>${youWon ? 'You won' : 'You lost'}</b></p>`}<p>${esc(S.result.reason)}</p>${imp ? `${avatar(imp.look)}<p><b>${esc(imp.name)}</b> was the saboteur.</p>` : ''}<p class="dim">Final bank ${money(S.bank)} of ${money(S.goal)} · ${S.history.map(money).join(' → ')}</p>`);
      set('totals', `<table>${S.players.filter((p) => !p.spectator).sort((a, b) => b.net - a.net).map((p) => `<tr><td>${avatar(p.look, 'mini')} ${esc(p.name)}</td><td class="num">${signed(p.net)}</td></tr>`).join('')}</table>`);
      set('sabs', S.sabLog.length ? `<table>${S.sabLog.map((x) => `<tr><td class="dim">Night ${x.night}</td><td>${esc(x.label)}</td></tr>`).join('')}</table>` : '<p class="dim">No sabotage was used.</p>');
      set('again', S.you === S.host ? '<button class="primary" style="width:100%" data-do="lobby">Back to lobby</button>' : '<p class="center dim">Waiting for the host…</p>');
      drawChat();
    },
  },
};

// ---------- casino panels ----------
const rank = (r) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[r] || r);
const pc = (c) => `<span class="pc ${'♥♦'.includes(c.s) ? 'red' : ''}">${rank(c.r)}${c.s}</span>`;
const outcome = (g) => {
  const r = ui.last[g];
  return `<div class="outcome">${r ? (r.net > 0 ? `<span class="good">Won $${r.net}</span>` : r.net < 0 ? `<span class="bad">Lost $${-r.net}</span>` : 'Money back') : ''}</div>`;
};
const blocked = () => S.me.frozen > 0 || S.me.playsLeft <= 0 || S.bank < S.minBet || ui.spinning;
const shut = (g) => (S.closed[g] ? '<p class="bad"><b>⚠ Out of order</b></p>' : '');

const panels = {
  slots() {
    const r = ui.last.slots;
    const reels = ui.spinning ? ['🍋', '💎', '🔔'] : r?.reels || ['7️⃣', '7️⃣', '7️⃣'];
    return `<div class="table"><div class="reels ${ui.spinning ? 'spin' : ''}">${reels.map((x) => `<span>${x}</span>`).join('')}</div>${ui.spinning ? '<div class="outcome">…</div>' : outcome('slots')}
      ${shut('slots')}<div class="row"><button class="primary" data-do="slots" ${blocked() || S.closed.slots ? 'disabled' : ''}>Pull the lever</button></div>
      <p class="small">Any pair gives your bet back. Triples: 🍒 5× · 🍋 7× · 🔔 12× · 💎 25× · 7️⃣ 60×</p></div>`;
  },
  highlow() {
    const { card, odds } = S.me;
    const r = ui.last.highlow;
    const btn = (call, label) => `<button data-do="highlow" data-val="${call}" ${blocked() || S.closed.highlow || !odds[call] ? 'disabled' : ''}>${label}<br><span class="small">${odds[call] ? `returns ${odds[call]}×` : 'impossible'}</span></button>`;
    return `<div class="table"><p>Will the next card be higher or lower? (Ace is high.)</p>${pc(card)}${outcome('highlow')}<div class="small">${r ? `Last: ${rank(r.from.r)}${r.from.s} then ${rank(r.next.r)}${r.next.s}` : '&nbsp;'}</div>
      ${shut('highlow')}<div class="row">${btn('higher', '▲ Higher')}${btn('lower', '▼ Lower')}</div><p class="small">A tie returns your bet. Long shots pay badly for what they risk.</p></div>`;
  },
  blackjack() {
    const h = S.me.hand;
    const r = ui.last.blackjack;
    const cards = h?.cards || r?.cards;
    const dealer = h?.dealer || r?.dealer;
    const btn = (move, label, off) => `<button data-do="move" data-val="${move}" ${off || S.me.frozen ? 'disabled' : ''}>${label}</button>`;
    return `<div class="table">${cards ? `<div class="small">Dealer</div><div>${dealer.map(pc).join('')}</div><div class="small">You${h ? ` · ${h.value} · $${h.bet} riding` : ''}</div><div>${cards.map(pc).join('')}</div>` : '<p>Beat the dealer without going over 21.</p>'}
      ${h ? '' : outcome('blackjack')}${shut('blackjack')}<div class="row">${h
        ? btn('hit', 'Hit') + btn('stand', 'Stand') + btn('double', 'Double', h.cards.length !== 2 || S.bank < h.bet)
        : `<button class="primary" data-do="deal" ${blocked() || S.closed.blackjack ? 'disabled' : ''}>Deal</button>`}</div>
      <p class="small">Wins return 2.2×, blackjack 2.5×. Dealer stands on 17.</p></div>`;
  },
  roulette() {
    const r = ui.last.roulette;
    const off = blocked() || S.closed.roulette ? 'disabled' : '';
    const btn = (type, label, mult) => `<button data-do="roulette" data-val="${type}" ${off}>${label}<br><span class="small">${mult}</span></button>`;
    return `<div class="table"><div class="pc ${r?.colour === 'red' ? 'red' : ''}" style="min-width:90px;font-size:36px">${r ? r.number : '?'}</div><div class="small">${r ? r.colour : 'Place a bet to spin'}</div>${outcome('roulette')}${shut('roulette')}
      <div class="row">${btn('red', '🔴 Red', '2.2×')}${btn('black', '⚫ Black', '2.2×')}</div>
      <div class="row">${btn('low', '1–12', '3.3×')}${btn('mid', '13–24', '3.3×')}${btn('high', '25–36', '3.3×')}</div>
      <div class="row"><label>Number <select data-number>${Array.from({ length: 37 }, (_, i) => `<option ${i === ui.number ? 'selected' : ''}>${i}</option>`).join('')}</select></label>${btn('number', 'Single number', '26× (poor odds)')}</div></div>`;
  },
  backroom() {
    const me = S.me;
    let html = `<div class="card"><h2>Inspect a machine</h2><p class="dim small">Once a night. Tells you privately if a game is rigged right now, and fixes it.</p>
      <div class="row">${['slots', 'highlow', 'blackjack', 'roulette'].map((g) => `<button data-do="inspect" data-val="${g}" ${me.inspected ? 'disabled' : ''}>${gameName(g)}</button>`).join('')}</div>
      ${ui.inspection ? `<p class="${ui.inspection.rigged ? 'bad' : 'good'}"><b>${gameName(ui.inspection.game)} ${ui.inspection.rigged ? 'WAS rigged. Now fixed.' : 'looks clean.'}</b></p>` : ''}</div>`;
    const sab = S.sab;
    if (!sab) return html;
    const kinds = { rig: ['Rig a game', 'Players mostly lose on it for 35s. Nobody can tell.'], close: ['Break a game', 'Out of order for 25s. Everyone notices.'], jinx: ['Jinx a player', 'Their next 2 bets probably lose. Makes them look guilty.'], freeze: ['Freeze a player', 'They cannot bet for 20s.'], blackout: ['Cut the lights', 'Bets are anonymous for 30s.'] };
    const off = sab.left <= 0 || sab.ready > 0;
    const k = ui.sabKind;
    let targets = '';
    if (k === 'rig' || k === 'close') targets = ['slots', 'highlow', 'blackjack', 'roulette'].map((g) => `<button class="danger" data-do="sab" data-val="${g}" ${off ? 'disabled' : ''}>${gameName(g)}</button>`).join('');
    if (k === 'jinx' || k === 'freeze') targets = S.players.filter((p) => p.alive && !p.spectator && p.id !== S.you).map((p) => `<button class="danger" data-do="sab" data-val="${p.id}" ${off ? 'disabled' : ''}>${esc(p.name)}</button>`).join('');
    if (k === 'blackout') targets = `<button class="danger" data-do="sab" data-val="" ${off ? 'disabled' : ''}>Do it</button>`;
    html += `<div class="card"><h2>Dirty work</h2><p class="small"><b>${sab.left}</b> left tonight${sab.ready ? ' · <span id="sabwait">recharging</span>' : ''}${sab.rigged.length ? ` · rigged now: ${sab.rigged.map(gameName).join(', ')}` : ''}</p>
      <div class="row chips">${Object.entries(kinds).map(([key, [label]]) => `<button class="${k === key ? 'on' : ''}" data-do="sabkind" data-val="${key}">${label}</button>`).join('')}</div>
      ${k ? `<p class="dim small">${kinds[k][1]}</p><div class="row">${targets}</div>` : ''}</div>`;
    return html;
  },
};

// ---------- render ----------
function render() {
  const name = !S ? 'home' : ['talk', 'vote', 'eject'].includes(S.phase) ? 'meeting' : S.phase;
  if (name !== screen) {
    screen = name;
    ui.target = null;
    screens[name].build();
    scrollTo(0, 0);
  }
  if (S?.night && S.night !== ui.night) Object.assign(ui, { night: S.night, last: {}, inspection: null, sabKind: null });
  if (S?.phase !== 'vote') ui.target = null;
  screens[name].update();
  tickClock();
}

function tickClock() {
  const t = $('#timer');
  if (t && S?.left != null) t.textContent = clock(S.left);
  const w = $('#sabwait');
  if (w && S?.sab) w.textContent = `recharging ${secs(S.sab.ready)}s`;
}
setInterval(tickClock, 250);

async function play(type, data) {
  const game = type === 'deal' || type === 'move' ? 'blackjack' : type;
  if (type === 'slots') { ui.spinning = true; render(); }
  const started = performance.now();
  const j = await act(type, data);
  if (type === 'slots') await new Promise((r) => setTimeout(r, Math.max(0, 600 - (performance.now() - started))));
  ui.spinning = false;
  if (j?.result) ui.last[game] = j.result;
  else if (j && type === 'deal') delete ui.last[game];
  if (S) render();
}

async function enter(url, extra) {
  profile.name = $('#name').value.trim();
  store(localStorage, 'ij-profile', profile);
  if (!profile.name) return toast('Enter a name first');
  const j = await post(url, { name: profile.name, look: profile.look, ...extra });
  if (!j) return;
  session = store(sessionStorage, 'ij-session', { code: j.code, token: j.token }) || { code: j.code, token: j.token };
  history.replaceState(null, '', `/?room=${j.code}`);
  connect();
}

app.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (!b || b.disabled) return;
  const { do: what, val, key } = b.dataset;
  const bet = ui.bet;
  switch (what) {
    case 'create': return enter('/api/create');
    case 'look': {
      const look = { ...(S ? byId(S.you).look : profile.look), [key]: val };
      profile.look = look;
      store(localStorage, 'ij-profile', profile);
      return S ? act('look', look) : render();
    }
    case 'start': case 'meeting': case 'ready': case 'lobby': return act(what);
    case 'leave': return act('leave').then(() => leaveLocal());
    case 'tab': ui.tab = val; return render();
    case 'slots': return play('slots', { bet });
    case 'highlow': return play('highlow', { bet, call: val });
    case 'roulette': return play('roulette', { bet, pickType: val, number: ui.number });
    case 'deal': return play('deal', { bet });
    case 'move': return play('move', { move: val });
    case 'inspect': return act('inspect', { game: val }).then((j) => { if (j?.result) { ui.inspection = j.result; render(); } });
    case 'sabkind': ui.sabKind = val; return render();
    case 'sab': return act('sabotage', { kind: ui.sabKind, target: val }).then((j) => { if (j) toast('Done. Act natural.'); });
    case 'target': ui.target = val; return render();
    case 'vote': return act('vote', { target: ui.target });
    case 'skip': return act('vote', { target: 'skip' });
  }
});

app.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'joinform') return enter('/api/join', { code: $('#code').value });
  const input = $('#chat');
  const text = input.value.trim();
  if (text) act('say', { text }).then((j) => { if (j && input.value.trim() === text) input.value = ''; });
});

app.addEventListener('input', (e) => {
  if (e.target.id === 'bet') { ui.bet = Number(e.target.value); $('#betv').textContent = `$${ui.bet}`; }
  if (e.target.id === 'name') { profile.name = e.target.value; store(localStorage, 'ij-profile', profile); }
});

app.addEventListener('change', (e) => {
  const key = e.target.dataset.setting;
  if (key) {
    const v = e.target.value;
    act('settings', { [key]: v === 'true' ? true : v === 'false' ? false : v });
  }
  if ('number' in e.target.dataset) ui.number = Number(e.target.value);
});

// Press and hold to peek at your role.
const peek = (on) => {
  if (!S || S.phase !== 'reveal') return;
  set('role', !on ? '' : S.role === 'imposter'
    ? '<h2 class="bad">You are the SABOTEUR</h2><p>Stop the team reaching the goal. Your tools are in the Backroom. Do not get caught.</p>'
    : S.role === 'crew' ? `<h2 class="good">You are CREW</h2><p>Grow the bank to ${money(S.goal)} and find the saboteur.</p>` : '<h2>You are watching this one</h2>');
};
app.addEventListener('pointerdown', (e) => { if (e.target.id === 'peek') peek(true); });
addEventListener('pointerup', () => peek(false));
addEventListener('pointercancel', () => peek(false));
app.addEventListener('keydown', (e) => { if (e.target.id === 'peek' && (e.key === ' ' || e.key === 'Enter')) peek(true); });
app.addEventListener('keyup', (e) => { if (e.target.id === 'peek') peek(false); });
app.addEventListener('contextmenu', (e) => { if (e.target.id === 'peek') e.preventDefault(); });

fetch('/api/info').then((r) => r.json()).then((j) => { urls = j.urls; online = j.online; if (S) render(); }).catch(() => {});
render();
if (session) connect();

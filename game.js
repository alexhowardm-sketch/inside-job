'use strict';
// Game rules. No networking here, so it can be tested on its own.
const crypto = require('crypto');

const COLORS = ['#e5484d', '#f5a524', '#f2e14c', '#46c46e', '#2fc6c0', '#4c8dff', '#8f6bff', '#ec5fb0', '#e8e4da', '#a0744f'];
const HATS = ['none', 'tophat', 'visor', 'crown', 'cowboy', 'headphones', 'bow', 'halo', 'beanie', 'horns'];
const FACES = ['smile', 'shades', 'wink', 'monocle', 'grumpy', 'surprised', 'moustache', 'sleepy'];
const GAMES = ['slots', 'highlow', 'blackjack', 'roulette'];
const GAME_NAMES = { slots: 'Slots', highlow: 'High-Low', blackjack: 'Blackjack', roulette: 'Roulette' };
const RED = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
const SYMBOLS = ['🍒', '🍋', '🔔', '💎', '7️⃣'];
const WEIGHTS = [34, 28, 20, 12, 6];
const TRIPLE = [5, 7, 12, 25, 60]; // total returned, as a multiple of the bet

const DEFAULTS = {
  nights: 5, floorSecs: 90, talkSecs: 60, voteSecs: 30, plays: 6,
  startBank: 1000, maxBet: 100, difficulty: 'normal', sabotages: 2,
  revealRole: true, anonVotes: false,
};
const LIMITS = {
  nights: [2, 10], floorSecs: [30, 300], talkSecs: [15, 300], voteSecs: [15, 120], plays: [2, 15],
  startBank: [200, 10000], maxBet: [20, 1000], sabotages: [1, 5],
};
const MIN_BET = 10;
const DIFFICULTY = { easy: 0.03, normal: 0.045, hard: 0.06 };
const SAB = {
  rig: { secs: 35 }, close: { secs: 25 }, blackout: { secs: 30 },
  jinx: { plays: 2 }, freeze: { secs: 20 },
};
const SAB_COOLDOWN = 12000;

const rand = (n) => crypto.randomInt(n);
const chance = (p) => crypto.randomInt(1e6) < p * 1e6;
const pick = (a) => a[rand(a.length)];
const clampInt = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);
const fail = (msg) => { const e = new Error(msg); e.user = true; throw e; };
const cleanText = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim().slice(0, n);

function goalFor(s, playerCount) {
  const raw = s.startBank + DIFFICULTY[s.difficulty] * (playerCount - 1) * s.plays * s.nights * s.maxBet;
  return Math.round(raw / 50) * 50;
}

class Room {
  constructor(code, now = Date.now) {
    this.code = code;
    this.now = now;
    this.players = [];
    this.settings = { ...DEFAULTS };
    this.phase = 'lobby';
    this.chat = [];
    this.seq = 0;
    this.hostId = null;
    this.dirty = true;
    this.lastActive = now();
  }

  // ---------- players ----------
  player(id) { return this.players.find((p) => p.id === id); }
  alive() { return this.players.filter((p) => p.alive && !p.spectator); }

  join(name, look = {}) {
    name = cleanText(name, 14);
    if (!name) fail('Enter a name');
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) fail('That name is taken in this room');
    if (this.players.length >= 10) fail('Room is full (10 players)');
    const used = this.players.map((p) => p.look.color);
    const p = {
      id: crypto.randomBytes(4).toString('hex'),
      token: crypto.randomBytes(16).toString('hex'),
      name, connected: true, goneAt: null,
      spectator: this.phase !== 'lobby', alive: this.phase === 'lobby',
      look: { color: COLORS.find((c) => !used.includes(c)) || COLORS[0], hat: 'none', face: 'smile' },
    };
    this.players.push(p);
    this.setLook(p, look);
    if (!this.hostId) this.hostId = p.id;
    this.system(`${name} joined`);
    return p;
  }

  setLook(p, look = {}) {
    if (COLORS.includes(look.color)) p.look.color = look.color;
    if (HATS.includes(look.hat)) p.look.hat = look.hat;
    if (FACES.includes(look.face)) p.look.face = look.face;
    this.dirty = true;
  }

  remove(id) {
    const p = this.player(id);
    if (!p) return;
    const inGame = this.phase !== 'lobby' && this.phase !== 'over' && !p.spectator;
    this.system(`${p.name} left`);
    this.players = this.players.filter((x) => x !== p);
    if (this.hostId === id) this.hostId = (this.players.find((x) => x.connected) || this.players[0])?.id || null;
    if (inGame) {
      if (id === this.imposterId) this.finish('crew', `${p.name} was the saboteur and walked out.`);
      else if (this.alive().length <= 2) this.finish('imposter', 'Too few players left to outvote the saboteur.');
    }
  }

  setConnected(id, on) {
    const p = this.player(id);
    if (!p || p.connected === on) return;
    p.connected = on;
    p.goneAt = on ? null : this.now();
    this.dirty = true;
  }

  // ---------- lobby ----------
  updateSettings(p, s = {}) {
    if (p.id !== this.hostId) fail('Only the host can change settings');
    if (this.phase !== 'lobby') fail('Game already running');
    for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
      if (k in s) this.settings[k] = clampInt(s[k], lo, hi, this.settings[k]);
    }
    if (Object.hasOwn(DIFFICULTY, s.difficulty)) this.settings.difficulty = s.difficulty;
    for (const k of ['revealRole', 'anonVotes']) if (k in s) this.settings[k] = !!s[k];
    this.dirty = true;
  }

  start(p) {
    if (p.id !== this.hostId) fail('Only the host can start');
    if (this.phase !== 'lobby') fail('Game already running');
    const ready = this.players.filter((x) => x.connected);
    if (ready.length < 3) fail('You need at least 3 players');
    this.players = ready;
    for (const x of this.players) Object.assign(x, { alive: true, spectator: false, meetingUsed: false, net: 0 });
    this.imposterId = pick(this.players).id;
    this.bank = this.settings.startBank;
    this.goal = goalFor(this.settings, this.players.length);
    this.night = 0;
    this.chat = [];
    this.sabLog = [];
    this.history = [this.bank];
    this.result = null;
    this.eject = null;
    this.phase = 'reveal';
    this.endsAt = this.now() + 6000;
    this.dirty = true;
  }

  backToLobby(p) {
    if (p.id !== this.hostId) fail('Only the host can do that');
    this.phase = 'lobby';
    this.endsAt = null;
    this.chat = [];
    this.players = this.players.filter((x) => x.connected);
    for (const x of this.players) Object.assign(x, { alive: true, spectator: false });
    this.dirty = true;
  }

  // ---------- night (casino floor) ----------
  startNight() {
    this.night += 1;
    this.phase = 'floor';
    this.endsAt = this.now() + this.settings.floorSecs * 1000;
    this.feed = [];
    this.ledger = {};
    this.rigged = {};
    this.closed = {};
    this.blackoutUntil = 0;
    this.sabLeft = this.settings.sabotages;
    this.sabReadyAt = this.now() + 5000;
    for (const p of this.players) {
      Object.assign(p, { playsLeft: p.alive && !p.spectator ? this.settings.plays : 0, inspected: false, jinx: 0, frozenUntil: 0, hand: null, card: this.drawCard(), lastPlayAt: 0 });
    }
    this.dirty = true;
  }

  requireFloor(p) {
    if (this.phase !== 'floor') fail('The tables are closed');
    if (!p.alive || p.spectator) fail('You are only watching');
  }

  takeBet(p, game, amount) {
    this.requireFloor(p);
    if (!GAMES.includes(game)) fail('Unknown game');
    const t = this.now();
    if (p.frozenUntil > t) fail('Your hands are frozen!');
    if ((this.closed[game] || 0) > t) fail(`${GAME_NAMES[game]} is out of order`);
    if (p.playsLeft <= 0) fail('No plays left tonight');
    if (t - p.lastPlayAt < 1500) fail('Slow down a moment');
    if (p.hand) fail('Finish your blackjack hand first');
    const top = Math.min(this.settings.maxBet, this.bank);
    const bet = Math.round(+amount);
    if (!Number.isFinite(bet) || bet < MIN_BET || bet > top) fail(`Bet between $${MIN_BET} and $${top}`);
    p.playsLeft -= 1;
    p.lastPlayAt = t;
    this.bank -= bet;
    return bet;
  }

  // True if this particular play should be bent against the player.
  isBent(p, game) {
    if (p.jinx > 0) { p.jinx -= 1; return chance(0.85); }
    return (this.rigged[game] || 0) > this.now() && chance(0.75);
  }

  settle(p, game, bet, returned, detail) {
    returned = Math.round(returned);
    this.bank += returned;
    const net = returned - bet;
    const hidden = this.blackoutUntil > this.now();
    const key = hidden ? '?' : p.id;
    p.net += net;
    const row = (this.ledger[key] ||= { net: 0, plays: 0 });
    row.net += net;
    row.plays += 1;
    this.feed.push({ n: ++this.seq, who: hidden ? null : p.id, game, bet, net, detail: hidden ? 'lights out' : detail });
    if (this.feed.length > 60) this.feed.shift();
    this.dirty = true;
    this.checkBank();
    return { game, bet, net, detail };
  }

  checkBank() {
    if (this.phase !== 'floor') return;
    if (this.players.some((p) => p.hand)) return; // money is still on the table
    if (this.bank >= this.goal) this.finish('crew', `The team hit the $${this.goal} goal.`);
    else if (this.bank < MIN_BET) this.finish('imposter', 'The shared bank is empty.');
  }

  drawCard() { return { r: 2 + rand(13), s: pick(['♠', '♥', '♦', '♣']) }; }

  playSlots(p, { bet }) {
    bet = this.takeBet(p, 'slots', bet);
    const bent = this.isBent(p, 'slots');
    const spin = () => [0, 1, 2].map(() => {
      let x = rand(100), i = 0;
      while (x >= WEIGHTS[i]) x -= WEIGHTS[i++];
      return i;
    });
    const mult = (r) => {
      if (r[0] === r[1] && r[1] === r[2]) return TRIPLE[r[0]];
      if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) return 1; // a pair is money back
      return 0;
    };
    let reels = spin();
    for (let i = 0; bent && mult(reels) > 0 && i < 50; i++) reels = spin();
    const faces = reels.map((i) => SYMBOLS[i]);
    return { ...this.settle(p, 'slots', bet, bet * mult(reels), faces.join(' ')), reels: faces };
  }

  // Return multiple for a call: likely calls are good value, long shots are bad value.
  static highLowMult(rank, call) {
    const wins = call === 'higher' ? 14 - rank : rank - 2;
    if (wins === 0) return 0;
    const pWin = wins / 13, pTie = 1 / 13;
    const edge = wins >= 6 ? 0.1 : -0.3;
    return Math.round(((1 + edge - pTie) / pWin) * 100) / 100;
  }

  playHighLow(p, { bet, call }) {
    if (call !== 'higher' && call !== 'lower') fail('Call higher or lower');
    this.requireFloor(p);
    const from = p.card;
    const mult = Room.highLowMult(from.r, call);
    if (!mult) fail('That call cannot win');
    bet = this.takeBet(p, 'highlow', bet);
    const bent = this.isBent(p, 'highlow');
    const won = (c) => (call === 'higher' ? c.r > from.r : c.r < from.r);
    let next = this.drawCard();
    for (let i = 0; bent && (won(next) || next.r === from.r) && i < 80; i++) next = this.drawCard();
    const returned = next.r === from.r ? bet : won(next) ? bet * mult : 0;
    p.card = next;
    const label = (c) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[c.r] || c.r) + c.s;
    return { ...this.settle(p, 'highlow', bet, returned, `called ${call} on ${label(from)}, got ${label(next)}`), from, next };
  }

  playRoulette(p, { bet, pickType, number }) {
    const types = ['red', 'black', 'low', 'mid', 'high', 'number'];
    if (!types.includes(pickType)) fail('Pick a bet');
    const num = clampInt(number, 0, 36, 7);
    bet = this.takeBet(p, 'roulette', bet);
    const bent = this.isBent(p, 'roulette');
    const mult = (n) => {
      if (pickType === 'number') return n === num ? 26 : 0;
      if (pickType === 'red') return RED.includes(n) ? 2.2 : 0;
      if (pickType === 'black') return n && !RED.includes(n) ? 2.2 : 0;
      const [lo, hi] = { low: [1, 12], mid: [13, 24], high: [25, 36] }[pickType];
      return n >= lo && n <= hi ? 3.3 : 0;
    };
    let n = rand(37);
    for (let i = 0; bent && mult(n) > 0 && i < 50; i++) n = rand(37);
    const colour = n === 0 ? 'green' : RED.includes(n) ? 'red' : 'black';
    const on = { number: `number ${num}`, low: '1–12', mid: '13–24', high: '25–36' }[pickType] || pickType;
    return { ...this.settle(p, 'roulette', bet, bet * mult(n), `bet ${on}, landed ${n} ${colour}`), number: n, colour };
  }

  static handValue(cards) {
    let total = 0, aces = 0;
    for (const c of cards) {
      total += c.r === 14 ? 11 : Math.min(c.r, 10);
      if (c.r === 14) aces++;
    }
    while (total > 21 && aces) { total -= 10; aces--; }
    return total;
  }

  dealBlackjack(p, { bet }) {
    bet = this.takeBet(p, 'blackjack', bet);
    const bent = this.isBent(p, 'blackjack');
    p.hand = { bet, bent, cards: [this.drawCard(), this.drawCard()], dealer: [this.drawCard()], moves: [], doubled: false };
    this.dirty = true;
    if (Room.handValue(p.hand.cards) === 21) return this.finishHand(p);
    return null;
  }

  moveBlackjack(p, { move }) {
    this.requireFloor(p);
    const h = p.hand;
    if (!h) fail('No hand in play');
    if (p.frozenUntil > this.now()) fail('Your hands are frozen!');
    if (!['hit', 'stand', 'double'].includes(move)) fail('Unknown move');
    const value = Room.handValue(h.cards);
    if (move === 'double') {
      if (h.cards.length !== 2) fail('You can only double on your first two cards');
      if (this.bank < h.bet) fail('The bank cannot cover a double');
      this.bank -= h.bet;
      h.bet *= 2;
      h.doubled = true;
    }
    h.moves.push(`${move} on ${value}`);
    this.dirty = true;
    if (move !== 'stand') {
      let c = this.drawCard();
      for (let i = 0; h.bent && value >= 12 && Room.handValue([...h.cards, c]) <= 21 && i < 30; i++) c = this.drawCard();
      h.cards.push(c);
      if (move === 'hit' && Room.handValue(h.cards) < 21) return null;
    }
    return this.finishHand(p);
  }

  finishHand(p) {
    const h = p.hand;
    const mine = Room.handValue(h.cards);
    const natural = mine === 21 && h.cards.length === 2;
    const drawDealer = () => {
      const d = [...h.dealer];
      while (Room.handValue(d) < 17) d.push(this.drawCard());
      return d;
    };
    let dealer = drawDealer();
    const beats = (d) => Room.handValue(d) <= 21 && Room.handValue(d) > mine;
    for (let i = 0; h.bent && mine <= 21 && !natural && !beats(dealer) && i < 40; i++) dealer = drawDealer();
    const theirs = Room.handValue(dealer);
    let returned = 0;
    if (mine <= 21) {
      if (natural && theirs !== 21) returned = h.bet * 2.5;
      else if (theirs > 21 || mine > theirs) returned = h.bet * 2.2;
      else if (mine === theirs) returned = h.bet;
    }
    p.hand = null;
    const how = h.moves.length ? h.moves.join(', ') : 'blackjack!';
    const end = mine > 21 ? 'bust' : `${mine} v ${theirs}`;
    return { ...this.settle(p, 'blackjack', h.bet, returned, `${how} → ${end}`), cards: h.cards, dealer };
  }

  closeHands() {
    for (const p of this.players) {
      if (!p.hand) continue;
      p.hand.moves.push('auto-stand');
      this.finishHand(p);
    }
  }

  inspect(p, { game }) {
    this.requireFloor(p);
    if (!GAMES.includes(game)) fail('Unknown game');
    if (p.inspected) fail('You already inspected tonight');
    p.inspected = true;
    const was = (this.rigged[game] || 0) > this.now();
    delete this.rigged[game];
    this.dirty = true;
    return { game, rigged: was };
  }

  sabotage(p, { kind, target }) {
    this.requireFloor(p);
    if (p.id !== this.imposterId) fail('Nice try');
    if (!Object.hasOwn(SAB, kind)) fail('Unknown sabotage');
    const t = this.now();
    if (this.sabLeft <= 0) fail('No sabotages left tonight');
    if (t < this.sabReadyAt) fail('Sabotage is recharging');
    let label;
    if (kind === 'rig' || kind === 'close') {
      if (!GAMES.includes(target)) fail('Pick a game');
      (kind === 'rig' ? this.rigged : this.closed)[target] = t + SAB[kind].secs * 1000;
      label = `${kind === 'rig' ? 'Rigged' : 'Broke'} ${GAME_NAMES[target]}`;
    } else if (kind === 'blackout') {
      this.blackoutUntil = t + SAB.blackout.secs * 1000;
      label = 'Cut the lights';
    } else {
      const victim = this.player(target);
      if (!victim || !victim.alive || victim.spectator || victim === p) fail('Pick another player');
      if (kind === 'jinx') victim.jinx = SAB.jinx.plays;
      else victim.frozenUntil = t + SAB.freeze.secs * 1000;
      label = `${kind === 'jinx' ? 'Jinxed' : 'Froze'} ${victim.name}`;
    }
    this.sabLeft -= 1;
    this.sabReadyAt = t + SAB_COOLDOWN;
    this.sabLog.push({ night: this.night, label });
    this.dirty = true;
  }

  // ---------- meetings ----------
  callMeeting(p) {
    this.requireFloor(p);
    if (p.meetingUsed) fail('You already used your emergency meeting');
    p.meetingUsed = true;
    const left = this.endsAt - this.now();
    this.startMeeting(p, left);
  }

  startMeeting(caller, floorLeft = 0) {
    this.closeHands();
    this.checkBank();
    if (this.phase !== 'floor') return;
    this.resume = caller && floorLeft > 5000 ? floorLeft : 0;
    this.phase = 'talk';
    this.endsAt = this.now() + this.settings.talkSecs * 1000;
    this.votes = {};
    this.ready = new Set();
    this.system(caller ? `${caller.name} called an emergency meeting!` : `Night ${this.night} is over. Who is working against you?`);
  }

  skipTalk(p) {
    if (this.phase !== 'talk' || !p.alive || p.spectator) return;
    this.ready.add(p.id);
    this.dirty = true;
    if (this.alive().every((x) => !x.connected || this.ready.has(x.id))) this.startVote();
  }

  startVote() {
    this.phase = 'vote';
    this.endsAt = this.now() + this.settings.voteSecs * 1000;
    this.dirty = true;
  }

  vote(p, { target }) {
    if (this.phase !== 'vote') fail('Voting is not open');
    if (!p.alive || p.spectator) fail('You cannot vote');
    if (this.votes[p.id]) fail('You already voted');
    if (target !== 'skip' && !this.alive().some((x) => x.id === target)) fail('Pick a player');
    this.votes[p.id] = target;
    this.dirty = true;
    this.maybeTally();
  }

  maybeTally() {
    if (this.alive().every((x) => !x.connected || this.votes[x.id])) this.tally();
  }

  tally() {
    const counts = {};
    for (const [voter, target] of Object.entries(this.votes)) {
      if (this.player(voter)) counts[target] = (counts[target] || 0) + 1;
    }
    const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const top = ranked[0];
    const tied = ranked.length > 1 && ranked[1][1] === top[1];
    const out = top && !tied && top[0] !== 'skip' ? this.player(top[0]) : null;
    if (out) out.alive = false;
    this.eject = {
      id: out?.id || null,
      name: out?.name || null,
      tied: !!tied,
      wasImposter: out ? out.id === this.imposterId : false,
      counts,
      votes: this.settings.anonVotes ? null : { ...this.votes },
    };
    this.phase = 'eject';
    this.endsAt = this.now() + 7000;
    this.dirty = true;
  }

  afterEject() {
    if (this.eject.wasImposter) return this.finish('crew', `${this.eject.name} was the saboteur and got thrown out.`);
    if (this.alive().length <= 2) return this.finish('imposter', 'Too few players left to outvote the saboteur.');
    if (this.resume) {
      this.phase = 'floor';
      this.endsAt = this.now() + this.resume;
      this.dirty = true;
      return;
    }
    this.history.push(this.bank);
    if (this.night >= this.settings.nights) return this.finish('imposter', 'The nights ran out before the goal was reached.');
    this.startNight();
  }

  finish(winner, reason) {
    if (this.history[this.history.length - 1] !== this.bank) this.history.push(this.bank);
    this.phase = 'over';
    this.endsAt = null;
    this.result = { winner, reason };
    this.dirty = true;
  }

  // ---------- chat ----------
  system(text) {
    this.chat.push({ n: ++this.seq, sys: true, text });
    if (this.chat.length > 80) this.chat.shift();
    this.dirty = true;
  }

  say(p, { text }) {
    if (this.phase === 'floor' || this.phase === 'reveal') fail('No talking at the tables');
    text = cleanText(text, 200);
    if (!text) return;
    if (this.now() - (p.lastSaidAt || 0) < 500) fail('Slow down a moment');
    p.lastSaidAt = this.now();
    const ghost = (this.phase === 'talk' || this.phase === 'vote' || this.phase === 'eject') && (!p.alive || p.spectator);
    this.chat.push({ n: ++this.seq, who: p.id, name: p.name, text, ghost });
    if (this.chat.length > 80) this.chat.shift();
    this.dirty = true;
  }

  // ---------- clock ----------
  tick() {
    const t = this.now();
    for (const p of [...this.players]) {
      if (p.connected) continue;
      if (this.phase === 'lobby' && t - p.goneAt > 20000) this.remove(p.id);
      else if (p.id === this.hostId && t - p.goneAt > 15000) {
        const next = this.players.find((x) => x.connected);
        if (next) { this.hostId = next.id; this.dirty = true; }
      }
    }
    // Timed effects expiring need a fresh view too.
    const active = this.phase === 'floor'
      ? [this.blackoutUntil, this.sabReadyAt, ...Object.values(this.closed), ...this.players.map((p) => p.frozenUntil)].filter((x) => x > t).length
      : 0;
    if (active !== this.activeFx) { this.activeFx = active; this.dirty = true; }

    if (this.phase === 'floor') {
      const done = this.alive().every((p) => !p.connected || (p.playsLeft === 0 && !p.hand));
      if (t >= this.endsAt) this.startMeeting(null);
      else if (done && this.endsAt - t > 8000) { this.endsAt = t + 8000; this.dirty = true; }
    } else if (this.phase === 'vote') {
      this.maybeTally();
      if (this.phase === 'vote' && t >= this.endsAt) this.tally();
    } else if (this.endsAt && t >= this.endsAt) {
      if (this.phase === 'reveal') this.startNight();
      else if (this.phase === 'talk') this.startVote();
      else if (this.phase === 'eject') this.afterEject();
    }
  }

  // ---------- what one player is allowed to see ----------
  view(me) {
    const t = this.now();
    const left = (until) => Math.max(0, (until || 0) - t);
    const over = this.phase === 'over';
    const isImp = this.phase !== 'lobby' && me.id === this.imposterId;
    const meeting = ['talk', 'vote', 'eject'].includes(this.phase);
    const seesGhosts = !me.alive || me.spectator || !meeting;
    const v = {
      code: this.code, phase: this.phase, you: me.id, host: this.hostId,
      settings: this.settings, left: this.endsAt ? left(this.endsAt) : null,
      players: this.players.map((p) => ({
        id: p.id, name: p.name, look: p.look, connected: p.connected, alive: p.alive, spectator: p.spectator,
        voted: this.phase === 'vote' && !!this.votes[p.id],
        playsLeft: this.phase === 'floor' && (p === me || !(this.blackoutUntil > t)) ? p.playsLeft : undefined,
        net: over && !p.spectator ? p.net : undefined,
      })),
      chat: this.chat.filter((m) => !m.ghost || seesGhosts).slice(-50),
    };
    if (this.phase === 'lobby') {
      v.goalPreview = goalFor(this.settings, Math.max(3, this.players.length));
      return v;
    }
    Object.assign(v, { bank: this.bank, goal: this.goal, night: this.night, minBet: MIN_BET });
    // Voted-out crew never learn the role early.
    v.role = me.spectator ? 'spectator' : isImp ? 'imposter' : 'crew';
    if (this.night > 0) {
      v.feed = this.feed.slice(-40);
      v.ledger = this.ledger;
    }
    if (this.phase === 'floor') {
      const closed = {};
      for (const g of GAMES) if (left(this.closed[g])) closed[g] = left(this.closed[g]);
      const odds = { higher: Room.highLowMult(me.card.r, 'higher'), lower: Room.highLowMult(me.card.r, 'lower') };
      v.closed = closed;
      v.blackout = left(this.blackoutUntil);
      v.me = {
        playsLeft: me.playsLeft, inspected: me.inspected, meetingUsed: me.meetingUsed,
        frozen: left(me.frozenUntil), card: me.card, odds,
        hand: me.hand && { bet: me.hand.bet, cards: me.hand.cards, dealer: me.hand.dealer, value: Room.handValue(me.hand.cards) },
      };
      if (isImp) {
        v.sab = {
          left: this.sabLeft, ready: left(this.sabReadyAt),
          rigged: GAMES.filter((g) => left(this.rigged[g])),
        };
      }
    }
    if (meeting) {
      v.myVote = this.votes[me.id] || null;
      v.ready = this.ready.has(me.id);
    }
    if (this.phase === 'eject') {
      const e = this.eject;
      v.eject = { id: e.id, name: e.name, tied: e.tied, counts: e.counts, votes: e.votes, wasImposter: this.settings.revealRole && e.id ? e.wasImposter : null };
    }
    if (over) {
      Object.assign(v, { result: this.result, imposter: this.imposterId, sabLog: this.sabLog, history: this.history });
    }
    return v;
  }

  act(p, type, data = {}) {
    this.lastActive = this.now();
    const table = {
      look: () => { if (this.phase !== 'lobby') fail('Change your look in the lobby'); this.setLook(p, data); },
      settings: () => this.updateSettings(p, data),
      start: () => this.start(p),
      lobby: () => this.backToLobby(p),
      slots: () => this.playSlots(p, data),
      highlow: () => this.playHighLow(p, data),
      roulette: () => this.playRoulette(p, data),
      deal: () => this.dealBlackjack(p, data),
      move: () => this.moveBlackjack(p, data),
      inspect: () => this.inspect(p, data),
      sabotage: () => this.sabotage(p, data),
      meeting: () => this.callMeeting(p),
      ready: () => this.skipTalk(p),
      vote: () => this.vote(p, data),
      say: () => this.say(p, data),
      leave: () => this.remove(p.id),
    };
    if (!Object.hasOwn(table, type)) fail('Unknown action');
    return table[type]() ?? null;
  }
}

module.exports = { Room, goalFor, COLORS, HATS, FACES, GAMES };

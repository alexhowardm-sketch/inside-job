'use strict';
// Inside Job — run with:  node server.js
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Room } = require('./game');

const PORT = Number(process.env.PORT) || 3000;
// Works with the web files in public/ or sitting next to this one.
const PUBLIC = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname;
// On a web host (Render sets RENDER itself) players arrive over the internet.
const ONLINE = Boolean(process.env.RENDER || process.env.ONLINE);
const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};
const rooms = new Map();
const streams = new Map(); // player token -> Set of open responses

// ---------- local network only ----------
const toInt = (ip) => ip.split('.').reduce((a, b) => ((a << 8) | Number(b)) >>> 0, 0);
function isLocal(addr = '') {
  const ip = addr.replace(/^::ffff:/, '');
  if (ip === '::1' || /^(fe80|fc|fd)/i.test(ip)) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) return true;
  // Some schools and offices use other address ranges: allow our own subnet.
  return Object.values(os.networkInterfaces()).flat().some((n) => {
    if (n.family !== 'IPv4' || !ip.includes('.')) return false;
    const mask = toInt(n.netmask);
    return mask !== 0 && ((toInt(ip) & mask) >>> 0) === ((toInt(n.address) & mask) >>> 0);
  });
}

function lanAddresses() {
  const found = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const n of list) {
      if (n.family !== 'IPv4' || n.internal) continue;
      const virtual = /vethernet|virtual|vmware|vbox|docker|wsl|tun|tap|utun|tailscale/i.test(name);
      const score = (virtual ? 10 : 0) + (n.address.startsWith('192.168.') ? 0 : n.address.startsWith('10.') ? 1 : 2);
      found.push({ score, url: `http://${n.address}:${PORT}` });
    }
  }
  return found.sort((a, b) => a.score - b.score).map((f) => f.url);
}

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join('');
  while (rooms.has(code));
  return code;
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function broadcast(room) {
  room.dirty = false;
  for (const p of room.players) {
    const set = streams.get(p.token);
    if (!set) continue;
    const msg = `data: ${JSON.stringify(room.view(p))}\n\n`;
    for (const res of set) res.write(msg);
  }
}

const find = (code, token) => {
  const room = rooms.get(String(code || '').toUpperCase());
  return { room, player: room?.players.find((p) => p.token === token) };
};

function handle(url, body) {
  if (url === '/api/create') {
    if (rooms.size >= 50) throw Object.assign(new Error('Too many rooms open'), { user: true });
    const room = new Room(newCode());
    const p = room.join(body.name, body.look);
    rooms.set(room.code, room);
    return { code: room.code, token: p.token };
  }
  if (url === '/api/join') {
    const room = rooms.get(String(body.code || '').toUpperCase().trim());
    if (!room) throw Object.assign(new Error('No room with that code'), { user: true });
    const p = room.join(body.name, body.look);
    broadcast(room);
    return { code: room.code, token: p.token };
  }
  if (url === '/api/act') {
    const { room, player } = find(body.code, body.token);
    if (!player) return { gone: true };
    const result = room.act(player, String(body.type), body.data || {});
    if (room.dirty) broadcast(room);
    return { ok: true, result };
  }
  return null;
}

const server = http.createServer((req, res) => {
  if (!ONLINE && !isLocal(req.socket.remoteAddress)) {
    res.writeHead(403);
    return res.end('This game is only open to people on the same Wi-Fi.');
  }
  const url = new URL(req.url, 'http://x');

  if (req.method === 'GET' && url.pathname === '/events') {
    const { room, player } = find(url.searchParams.get('code'), url.searchParams.get('token'));
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    if (!player) return res.end('event: gone\ndata: {}\n\n');
    if (!streams.has(player.token)) streams.set(player.token, new Set());
    streams.get(player.token).add(res);
    res.write('retry: 1500\n\n');
    room.setConnected(player.id, true);
    broadcast(room);
    req.on('close', () => {
      const set = streams.get(player.token);
      set?.delete(res);
      if (set && !set.size) {
        streams.delete(player.token);
        room.setConnected(player.id, false);
      }
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/info') return send(res, 200, { urls: ONLINE ? [] : lanAddresses(), online: ONLINE });

  if (req.method === 'GET' && Object.hasOwn(FILES, url.pathname)) {
    const [file, type] = FILES[url.pathname];
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-cache' });
    return fs.createReadStream(path.join(PUBLIC, file)).pipe(res);
  }

  if (req.method === 'POST') {
    // Requiring JSON stops other websites from posting here behind your back.
    if (!String(req.headers['content-type']).startsWith('application/json')) return send(res, 415, { error: 'JSON only' });
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 4000) req.destroy(); });
    req.on('end', () => {
      try {
        const out = handle(url.pathname, JSON.parse(raw || '{}') || {});
        if (out) send(res, 200, out);
        else send(res, 404, { error: 'Not found' });
      } catch (e) {
        if (!e.user) console.error(e);
        send(res, 400, { error: e.user ? e.message : 'Something went wrong' });
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

setInterval(() => {
  for (const room of rooms.values()) {
    try {
      room.tick();
      if (room.dirty) broadcast(room);
      const empty = !room.players.some((p) => p.connected);
      if (!room.players.length || (empty && Date.now() - room.lastActive > 30 * 60 * 1000)) rooms.delete(room.code);
    } catch (e) {
      console.error(e);
    }
  }
}, 400);
setInterval(() => { for (const set of streams.values()) for (const res of set) res.write(': ping\n\n'); }, 15000);

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Try:  PORT=3001 node server.js` : e.message);
  process.exit(1);
});
server.listen(PORT, () => {
  console.log('\n  INSIDE JOB is running.\n');
  console.log(`  On this computer:   http://localhost:${PORT}`);
  for (const u of lanAddresses()) console.log(`  Others on Wi-Fi:    ${u}`);
  console.log('\n  Keep this window open while you play. Ctrl+C to stop.\n');
});

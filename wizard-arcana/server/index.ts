import express from 'express';
import http from 'http';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { Server, Socket } from 'socket.io';
import * as E from '../src/shared/engine';

const PORT = Number(process.env.PORT || 3000);
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
interface Seat { id: string; receipts?: string[]; name: string; avatar: number; token: string; connected: boolean; sid?: string }
interface Room { matchId?: string; code: string; seats: Seat[]; host: number; started: boolean; opts: E.Opts; state: E.State | null }
const rooms = new Map<string, Room>();

let redis: any = null;
if (process.env.REDIS_URL) {
  const { default: IORedis } = await import('ioredis');
  redis = new IORedis(process.env.REDIS_URL);
  const keys = await redis.keys('wa:room:*');
  for (const k of keys) { const r: Room = JSON.parse(await redis.get(k)); r.seats.forEach((s) => { s.id ??= crypto.randomUUID(); s.connected = false; s.sid = undefined; }); rooms.set(r.code, r); }
  console.log(`Restored ${rooms.size} room(s) from Redis`);
} else console.log('REDIS_URL not set: games are in memory only and are lost on restart.');
let persistenceHealthy = true;
const save = (r: Room) => redis?.set('wa:room:' + r.code, JSON.stringify(r), 'EX', 3 * 86400).then(() => { persistenceHealthy = true; }).catch((error: Error) => { persistenceHealthy = false; console.error('Room persistence failed', error.message); });

const app = express();
app.get('/health', (_q, res) => res.json({ ok: true, rooms: rooms.size, persistent: !!redis && persistenceHealthy }));
const dist = path.resolve('dist/client');
app.use(express.static(dist));
app.get('*', (_q, res) => (fs.existsSync(dist) ? res.sendFile(path.join(dist, 'index.html')) : res.status(404).send('Run npm run build')));
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 30000 });

const clean = (s: any) => String(s ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) || 'Wizard';
const seatChannel = (r: Room, seat: Seat) => `wa:room:${r.code}:seat:${seat.id}`;
const newCode = () => { let c; do c = Array.from({ length: 6 }, () => ALPHA[crypto.randomInt(ALPHA.length)]).join(''); while (rooms.has(c)); return c; };

function push(r: Room) {
  r.seats.forEach((s, i) => s.sid && io.to(seatChannel(r, s)).emit('room', {
    code: r.code, matchId: r.matchId, host: r.host, started: r.started, opts: r.opts, me: i,
    seats: r.seats.map((x) => ({ id: x.id, name: x.name, avatar: x.avatar, connected: x.connected })),
    game: r.state ? E.view(r.state, i) : null,
  }));
  save(r);
}
io.on('connection', (sock: Socket) => {
  let hits = 0; const iv = setInterval(() => (hits = 0), 10000);
  const guard = (f: (...a: any[]) => void) => (...a: any[]) => { if (++hits > 200) { const ack = a[a.length - 1]; if (typeof ack === 'function') ack({ error: 'Too many requests. Try again shortly.' }); return; } try { f(...a); } catch (e) { console.error(e); } };
  const activeRoom = () => {
    const room = rooms.get(sock.data.code);
    return room?.seats[sock.data.seat]?.sid === sock.id ? room : undefined;
  };
  const bind = (r: Room, i: number) => {
    const old = r.seats[i].sid;
    if (old && old !== sock.id) {
      const previous = io.sockets.sockets.get(old);
      if (previous) { previous.leave(seatChannel(r, r.seats[i])); previous.data = {}; previous.emit('replaced'); }
    }
    sock.join(seatChannel(r, r.seats[i]));
    r.seats[i].sid = sock.id; r.seats[i].connected = true; sock.data = { code: r.code, seat: i }; push(r);
  };
  sock.on('create', guard((d, ack) => {
    if (activeRoom()) return ack?.({ error: 'You are already seated in a room.' });
    const r: Room = { code: newCode(), seats: [], host: 0, started: false, opts: { plusMinus: false }, state: null };
    const token = crypto.randomBytes(24).toString('hex');
    r.seats.push({ id: crypto.randomUUID(), name: clean(d?.name), avatar: d?.avatar | 0, token, connected: true });
    rooms.set(r.code, r); ack?.({ code: r.code, token }); bind(r, 0);
  }));
  sock.on('join', guard((d, ack) => {
    if (activeRoom()) return ack?.({ error: 'You are already seated in a room.' });
    const r = rooms.get(String(d?.code || '').trim().toUpperCase());
    if (!r) return ack?.({ error: 'Room not found.' });
    if (r.started) return ack?.({ error: 'Game already started.' });
    if (r.seats.length >= 6) return ack?.({ error: 'Room is full.' });
    const token = crypto.randomBytes(24).toString('hex');
    r.seats.push({ id: crypto.randomUUID(), name: clean(d?.name), avatar: d?.avatar | 0, token, connected: true });
    ack?.({ code: r.code, token }); bind(r, r.seats.length - 1);
  }));
  sock.on('resume', guard((d, ack) => {
    const r = rooms.get(String(d?.code || '').toUpperCase());
    const i = r ? r.seats.findIndex((s) => s.token === d?.token) : -1;
    if (!r || i < 0) return ack?.({ error: 'Session expired.' });
    if (activeRoom() && (r.code !== sock.data.code || i !== sock.data.seat)) return ack?.({ error: 'You are already seated in a room.' });
    const current = r.seats[i].sid;
    if (current && current !== sock.id && io.sockets.sockets.has(current) && d?.takeover !== true)
      return ack?.({ error: 'This seat is active in another tab. Join as a new player or explicitly move your seat here.', occupied: true });
    ack?.({ ok: true }); bind(r, i);
  }));
  sock.on('opts', guard((d, ack) => {
    const r = activeRoom();
    if (!r || r.started || sock.data.seat !== r.host) return ack?.({ error: 'Only the host can change lobby settings.' });
    const opts: E.Opts = { plusMinus: d?.plusMinus === true, format: d?.format ?? 'classic', mode: d?.mode ?? 'classic', specials: d?.specials ?? [] };
    const error = E.optionsError(opts);
    if (error) return ack?.({ error });
    if (opts.mode === 'classic') opts.specials = [];
    r.opts = opts;
    push(r); ack?.({ ok: true });
  }));
  sock.on('start', guard((_d, ack) => {
    const r = activeRoom();
    if (!r || sock.data.seat !== r.host) return ack?.({ error: 'Only the host can start the game.' });
    if (r.started && r.state?.phase !== 'done') return ack?.({ error: 'The game has already started.' });
    if (r.seats.length < 3) return ack?.({ error: 'Need at least 3 players.' });
    if (r.seats.some((seat) => !seat.connected)) return ack?.({ error: 'Wait for everyone to reconnect before starting.' });
    r.state = E.newGame(r.seats.length, r.opts); r.matchId = crypto.randomUUID(); r.seats.forEach(seat => seat.receipts = []); r.started = true; push(r); ack?.({ ok: true });
  }));
  sock.on('act', guard((d, ack) => {
    const r = activeRoom();
    if (!r?.state) return ack?.({ error: 'No active game.' });
    const seat = r.seats[sock.data.seat];
    if (typeof d?.id !== 'string' || d.id.length > 100 || !d.id || !Number.isInteger(d.revision) || d.matchId !== r.matchId) return ack?.({ error: 'Refresh the table before submitting an action.' });
    if (seat.receipts?.includes(d.id)) return ack?.({ error: null });
    const simultaneousPass = r.state.phase === 'pass' && d.type === 'pass' && d.passId === r.state.passId;
    if (d.revision !== (r.state.revision ?? 0) && !simultaneousPass) { push(r); return ack?.({ error: 'The table changed. Review your action and try again.' }); }
    if (typeof d?.type !== 'string' || (typeof d.value !== 'number' && (d.type !== 'witch' || !d.value || !Number.isInteger(d.value.give) || !Number.isInteger(d.value.take)))) return ack?.({ error: 'Invalid action.' });
    const error = E.act(r.state, sock.data.seat, d.type, d.value);
    if (!error) { seat.receipts = [...(seat.receipts ?? []), d.id].slice(-128); push(r); }
    ack?.({ error });
  }));
  sock.on('leave', guard((_d, ack) => {
    const r = activeRoom();
    if (!r || r.started) return ack?.({ error: 'You can leave directly from the lobby.' });
    sock.leave(seatChannel(r, r.seats[sock.data.seat]));
    r.seats.splice(sock.data.seat, 1); r.host = 0; sock.data = {};
    r.seats.forEach((seat, i) => {
      const connection = seat.sid ? io.sockets.sockets.get(seat.sid) : undefined;
      if (connection) connection.data.seat = i;
    });
    if (!r.seats.length) { rooms.delete(r.code); redis?.del('wa:room:' + r.code); }
    else push(r);
    ack?.({ ok: true });
  }));
  // Disconnect NEVER forfeits a seat; the player simply resumes with their own token.
  sock.on('disconnect', () => {
    clearInterval(iv);
    const r = rooms.get(sock.data?.code); const s = r?.seats[sock.data?.seat];
    if (r && s && s.sid === sock.id) { s.id ??= crypto.randomUUID(); s.connected = false; s.sid = undefined; push(r); }
  });
});
server.listen(PORT, () => console.log(`Wizard Arcana on :${PORT}`));
const stop = async () => { await Promise.all([...rooms.values()].map((r) => save(r))); server.close(); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);

// Start the application first, then run: node tests/smoke.mjs
import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { io } from 'socket.io-client';
import { tsImport } from 'tsx/esm/api';
const { botAction } = await tsImport('../src/shared/bot.ts', import.meta.url);
const { SPECIALS, canAct } = await tsImport('../src/shared/engine.ts', import.meta.url);

const url = process.env.URL || 'http://localhost:3000';
const classic = process.env.RULE_MODE === 'classic';
const sockets = [];
const latest = new Map();
const call = (socket, event, data) => socket.timeout(3000).emitWithAck(event, data);
const room = (socket) => latest.get(socket);
const updateFor = (socket) => once(socket, 'room', { signal: AbortSignal.timeout(3000) });
async function gameUpdateFor(socket, revision) {
  for await (const [state] of on(socket, 'room', { signal: AbortSignal.timeout(3000) })) {
    if (state.game?.revision === revision) return;
  }
}
let actionNumber = 0;
function payload(socket, move) {
  const { game, matchId } = room(socket);
  return { ...move, id: `smoke-${++actionNumber}`, revision: game.revision, matchId, passId: game.passId };
}

async function connect() {
  const socket = io(url, { transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  socket.on('room', (state) => latest.set(socket, state));
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Could not connect to ' + url)), 4000);
    socket.once('connect', () => { clearTimeout(timeout); resolve(); });
    socket.once('connect_error', (error) => { clearTimeout(timeout); reject(error); });
  });
  return socket;
}

try {
  const host = await connect();
  const departed = await connect();
  const remaining = await connect();
  const guest = await connect();
  const created = await call(host, 'create', { name: 'Ann' });
  const joined = [];
  for (const [socket, name] of [[departed, 'Bob'], [remaining, 'Cy'], [guest, 'Dee']]) {
    const joinedRoom = once(socket, 'room', { signal: AbortSignal.timeout(3000) });
    const response = await call(socket, 'join', { name, code: created.code });
    assert.ok(response.token, response.error);
    joined.push(response);
    await joinedRoom;
  }
  assert.match(created.code, /^[A-Z2-9]{6}$/);
  assert.equal(room(guest).me, 3);

  const reindexed = once(guest, 'room', { signal: AbortSignal.timeout(3000) });
  assert.equal((await call(departed, 'leave', {})).ok, true);
  assert.equal((await reindexed)[0].me, 2);
  assert.equal((await call(guest, 'opts', { format: 'quick' })).error, 'Only the host can change lobby settings.');

  const options = { format: 'quick', mode: classic ? 'classic' : 'anniversary', specials: classic ? [] : SPECIALS.map(card => card.id), plusMinus: true };
  assert.match((await call(host, 'opts', { ...options, mode: 'anniversary', specials: ['special-dragon'] })).error, /together/);
  const selected = updateFor(guest);
  assert.equal((await call(host, 'opts', options)).ok, true);
  assert.deepEqual((await selected)[0].opts, options);
  const guestStarted = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Guest did not receive the active game.')), 3000);
    const inspect = (state) => {
      if (!state.game) return;
      guest.off('room', inspect);
      clearTimeout(timeout);
      resolve(state.game);
    };
    guest.on('room', inspect);
  });
  assert.equal((await call(host, 'start', {})).ok, true);
  const game = await guestStarted;
  assert.equal(game.rounds, 6);
  assert.deepEqual(game.opts, options);
  assert.match((await call(host, 'opts', { mode: 'classic' })).error, /Only the host/);
  assert.equal('stock' in game, false);
  assert.equal('passChoices' in game, false);
  assert.equal(game.hand.length, 1);
  assert.equal('hands' in game, false);
  assert.equal('token' in room(guest).seats[0], false);

  const restored = await connect();
  assert.equal((await call(restored, 'resume', { code: created.code, token: 'invalid' })).error, 'Session expired.');
  assert.equal((await call(restored, 'resume', { code: created.code, token: joined[2].token })).occupied, true);
  assert.equal(room(guest).seats[2].connected, true);
  const replaced = once(guest, 'replaced', { signal: AbortSignal.timeout(3000) });
  const restoredRoom = once(restored, 'room', { signal: AbortSignal.timeout(3000) });
  assert.equal((await call(restored, 'resume', { code: created.code, token: joined[2].token, takeover: true })).ok, true);
  await replaced;
  const [state] = await restoredRoom;
  assert.equal(state.me, 2);
  assert.deepEqual(state.game.hand, game.hand);
  assert.equal((await call(guest, 'act', { type: 'bid', value: 0 })).error, 'No active game.');

  const lost = updateFor(host);
  restored.disconnect();
  assert.equal((await lost)[0].seats[2].connected, false);
  const reloaded = await connect();
  const rehydrated = updateFor(reloaded);
  assert.equal((await call(reloaded, 'resume', { code: created.code, token: joined[2].token })).ok, true);
  assert.deepEqual((await rehydrated)[0].game, state.game);

  const players = [host, remaining, reloaded];
  const firstView = room(host).game;
  const first = players[firstView.turn];
  const action = payload(first, botAction(room(first).game));
  const updates = players.map(player => gameUpdateFor(player, firstView.revision + 1));
  const duplicate = await Promise.all([call(first, 'act', action), call(first, 'act', action)]);
  assert.deepEqual(duplicate.map(reply => reply.error), [null, null]);
  await Promise.all(updates);
  assert.equal(room(host).game.revision, firstView.revision + 1);
  assert.match((await call(first, 'act', { ...action, id: 'stale' })).error, /table changed/);

  for (let move = 0; room(host).game.phase !== 'done' && move < 200; move++) {
    const game = room(host).game;
    const acting = game.phase === 'pass'
      ? players.filter((_, seat) => canAct(game, seat))
      : [players[game.turn]];
    const requests = acting.map(player => {
      const action = botAction(room(player).game);
      assert.ok(action, `No move in round ${game.round}, phase ${game.phase}`);
      return [player, payload(player, action)];
    });
    for (const [player, action] of requests) {
      // A rejected stale action can also broadcast a snapshot. Wait for the revision
      // this successful move creates before letting another socket act.
      const revision = room(host).game.revision + 1;
      const updates = players.map(socket => gameUpdateFor(socket, revision));
      assert.equal((await call(player, 'act', action)).error, null, `Round ${game.round}, phase ${game.phase}`);
      await Promise.all(updates);
    }
  }
  assert.equal(room(host).game.phase, 'done');
  assert.equal(room(host).game.history.length, 6);
  assert.equal((await call(host, 'start', {})).ok, true);
  assert.equal(room(host).game.round, 1);
  assert.equal(room(host).game.history.length, 0);
  console.log(`Online smoke passed: ${options.mode} lobby and match, seat isolation, refresh, explicit takeover, action deduplication, stale action rejection, and rematch.`);
} finally {
  for (const socket of sockets) socket.disconnect();
}

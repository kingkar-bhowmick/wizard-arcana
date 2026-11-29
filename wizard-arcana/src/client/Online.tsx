import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { cardName, specialNumber } from '../shared/engine';
import type { GameView, Opts } from '../shared/engine';
import { Game } from './Game';
import { BaseDeckPreview, Feedback, MatchOptions, Panel } from './components';
import { playGameUpdate } from './sound';
import { readStorage, writeStorage } from './storage';

interface Room {
  code: string;
  matchId?: string;
  me: number;
  host: number;
  opts: Opts;
  seats: { name: string; connected: boolean }[];
  game: GameView | null;
}
interface Reply { error?: string; code?: string; token?: string; occupied?: boolean }

function saveSeat(code: string | null, token: string | null) {
  writeStorage('session', 'wa:code', code);
  writeStorage('session', 'wa:token', token);
  const url = new URL(location.href);
  if (code && url.searchParams.has('room') && url.searchParams.get('room') !== code) {
    url.searchParams.set('room', code);
    history.replaceState(null, '', url);
  }
}

export function Online({ back }: { back: () => void }) {
  const socket = useRef<Socket | null>(null);
  const busy = useRef(false);
  const [room, setRoom] = useState<Room | null>(null);
  const [connected, setConnected] = useState(false);
  const [resuming, setResuming] = useState(true);
  const [replaced, setReplaced] = useState(false);
  const [pending, setPending] = useState(false);
  const [name, setName] = useState(() => readStorage('local', 'wa:name') ?? '');
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('room')?.slice(0, 6).toUpperCase() ?? '');
  const [error, setError] = useState('');
  const [inviteStatus, setInviteStatus] = useState('');
  const [recovery, setRecovery] = useState('');

  useEffect(() => {
    const link = io();
    socket.current = link;
    let previous: GameView | null = null;
    link.on('connect', () => {
      setConnected(true);
      setError('');
      const code = readStorage('session', 'wa:code');
      const token = readStorage('session', 'wa:token');
      const invitedRoom = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
      if (!code || !token || (invitedRoom && code !== invitedRoom)) { setResuming(false); return; }
      setResuming(true);
      const resume = (attempt = 0) => link.timeout(7000).emit('resume', { code, token }, (timeout: Error | null, reply: Reply) => {
        if (reply?.occupied && attempt < 2) {
          const connection = link.id;
          window.setTimeout(() => { if (link.connected && link.id === connection) resume(attempt + 1); }, 750);
          return;
        }
        if (timeout) {
          setRoom(null);
          setRecovery(`${code}.${token}`);
          setError('Couldn’t restore the seat. Use your recovery key to retry.');
        }
        else if (reply?.error) {
          if (!reply.occupied) saveSeat(null, null);
          setRoom(null);
          setError(reply.error);
          if (reply.occupied) setRecovery(`${code}.${token}`);
        }
        setResuming(false);
      });
      resume();
    });
    link.on('disconnect', () => setConnected(false));
    link.on('room', (update: Room) => {
      if (update.game) playGameUpdate(previous, update.game);
      previous = update.game;
      setRoom(update);
      setResuming(false);
    });
    link.on('replaced', () => {
      saveSeat(null, null);
      setRoom(null);
      setReplaced(true);
      link.disconnect();
    });
    return () => { link.removeAllListeners(); link.disconnect(); };
  }, []);

  function request(event: string, payload: object, onSuccess?: (reply: Reply) => void) {
    const link = socket.current;
    if (!link?.connected || busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    link.timeout(6000).emit(event, payload, (timeout: Error | null, reply: Reply) => {
      busy.current = false;
      setPending(false);
      if (timeout) setError('The room didn’t respond. Check your connection and try again.');
      else if (reply?.error) setError(reply.error);
      else onSuccess?.(reply);
    });
  }

  function enter(event: 'create' | 'join') {
    writeStorage('local', 'wa:name', name.trim());
    request(event, { name, code: code.trim() }, ({ code, token }) => {
      if (code && token) saveSeat(code, token);
    });
  }

  const ready = connected && !resuming && !pending;
  function returnHomeWithoutSeat() {
    saveSeat(null, null);
    if (new URLSearchParams(location.search).has('room')) history.replaceState(null, '', location.pathname);
    back();
  }
  function reclaim() {
    const [roomCode, token] = recovery.trim().split('.');
    if (!/^[A-Z2-9]{6}$/.test(roomCode ?? '') || !/^[a-f0-9]{48}$/.test(token ?? '')) { setError('Enter the recovery key saved from your table.'); return; }
    request('resume', { code: roomCode, token, takeover: true }, () => saveSeat(roomCode, token));
  }
  const recoveryForm = <details className="recovery"><summary>Rejoin my existing seat</summary>
    <p className="muted">Paste your private recovery key. Moving the seat here disconnects its other tab.</p>
    <input aria-label="Seat recovery key" value={recovery} onChange={event => setRecovery(event.target.value)} autoComplete="off" type="password" />
    <button disabled={!ready || !recovery} onClick={reclaim}>Move my seat here</button>
  </details>;
  const recoveryKey = room ? `${room.code}.${readStorage('session', 'wa:token') ?? ''}` : '';
  const recoveryExport = room && <details className="recovery"><summary>Save my private recovery key</summary>
    <p className="muted">Keep this key for a fresh tab or another device. Anyone with it can control your seat.</p>
    <input aria-label="Your private recovery key" value={recoveryKey} readOnly onFocus={event => event.target.select()} />
  </details>;
  const banner = !connected && !replaced && <Feedback>{room ? 'Reconnecting… your seat is reserved.' : 'Connecting to multiplayer…'}</Feedback>;
  if (replaced) return <Panel eyebrow="Online multiplayer" title="Seat opened elsewhere">
    <p className="muted">The other tab now controls this seat.</p>
    <button className="primary" onClick={back}>Return home</button>
  </Panel>;

  if (!room) return <Panel eyebrow="Online multiplayer" title="Play with friends"
    description="Create a private room or enter a six-character invite code.">
    <form className="setup-form" onSubmit={(event) => { event.preventDefault(); if (ready && code.length === 6) enter('join'); }}>
      <label>Your name<input value={name} maxLength={16} autoComplete="nickname" placeholder="Wizard"
        onChange={(event) => setName(event.target.value)} /></label>
      <button className="primary" type="button" disabled={!ready} onClick={() => enter('create')}>Create room <span aria-hidden="true">↗</span></button>
      <label>Room code<input value={code} maxLength={6} autoCapitalize="characters" autoComplete="off" placeholder="ABC123"
        onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></label>
      <button type="submit" disabled={!ready || code.length !== 6}>Join room</button>
    </form>
    {recoveryForm}{banner}<Feedback>{error}</Feedback>
  </Panel>;

  const host = room.me === room.host;
  const allReady = room.seats.length >= 3 && room.seats.every((seat) => seat.connected);
  const start = () => request('start', {});
  if (room.game) return <>
    <p className="connection-status">Room {room.code} · {connected ? 'Connected' : 'Reconnecting'} · {room.opts.mode === 'anniversary' ? 'Anniversary rules' : 'Classic rules'}</p>
    {banner}
    {room.game.phase === 'done' && <Feedback>{error || (!host ? 'The host can start a rematch.' : !allReady ? 'Everyone must be connected for a rematch.' : '')}</Feedback>}
    <Game game={room.game} names={room.seats.map((seat) => seat.name)}
      connections={room.seats.map(seat => seat.connected)} blocked={!ready} onAction={(type, value) => request('act', {
        type, value, id: Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, '0')).join(''),
        revision: room.game!.revision ?? 0, matchId: room.matchId, passId: room.game!.passId,
      })} error={error}
      onReplay={host && ready && allReady ? start : undefined} />
    {recoveryExport}
    {room.game.phase === 'done' && <div className="local-actions">
      <button className="plain" onClick={returnHomeWithoutSeat}>Leave table</button>
    </div>}
  </>;

  const invite = new URL(location.href);
  invite.search = '';
  invite.hash = '';
  invite.searchParams.set('room', room.code);
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(invite.href);
      setInviteStatus('Invite link copied.');
    } catch { setInviteStatus('Select and copy the invite link below.'); }
  }

  return <Panel eyebrow="Online lobby" title="Your room" description="Share the code or invite link to bring friends to the table.">
    <div className="invite">
      <strong className="room-code">{room.code}</strong>
      <button type="button" onClick={copyInvite}>Copy invite link</button>
      <input aria-label="Invite link" value={invite.href} readOnly onFocus={(event) => event.target.select()} />
      <Feedback>{inviteStatus}</Feedback>
    </div>
    <ul className="lobby-seats">{room.seats.map((seat, i) => <li key={i}>
      <strong>{seat.name} {i === room.me && <small>(you)</small>}</strong>
      <span>{i === room.host ? 'Host · ' : ''}{seat.connected ? 'Connected' : 'Disconnected'}</span>
    </li>)}</ul>
    <p className="muted">{room.opts.mode === 'anniversary' ? `Anniversary · ${(room.opts.specials ?? []).map(id => cardName(specialNumber(id))).join(', ') || 'Base cards only'}` : 'Classic Wizard · 60 base cards'}. Options lock when the match starts.</p>
    {host ? <MatchOptions options={room.opts} disabled={!ready} onChange={(options) => request('opts', options)} />
      : <><BaseDeckPreview /><p className="muted">{room.opts.format === 'quick' ? 'Quick' : 'Full'} match{room.opts.plusMinus ? ' with plus/minus bidding' : ''}. Waiting for the host to start.</p></>}
    {host && <button className="primary" disabled={!ready || !allReady} onClick={start}>Start match</button>}
    {host && !allReady && <p className="muted">At least three players must be seated, and everyone must be connected.</p>}
    {recoveryExport}{banner}<Feedback>{error}</Feedback>
    <button className="plain" disabled={!ready} onClick={() => request('leave', {}, returnHomeWithoutSeat)}>Leave room</button>
  </Panel>;
}

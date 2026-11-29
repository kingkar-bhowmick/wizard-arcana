import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import * as E from '../shared/engine';
import { Card, CardBack, SIGILS, SUIT_COLORS } from './Card';
import { Feedback } from './components';
import { playSound } from './sound';

type GameProps = {
  game: E.GameView; names: string[]; onAction: (type: E.ActionType, value: E.ActionValue) => void;
  connections?: boolean[]; error?: string; blocked?: boolean; bots?: number[]; onReplay?: () => void;
};

const signed = (points: number) => points > 0 ? `+${points}` : String(points);

function Scorecard({ game, names, open }: { game: E.GameView; names: string[]; open?: boolean }) {
  return <details className="scorecard" open={open}>
    <summary>Round scorecard <span>{game.history.length} of {game.rounds} scored</span></summary>
    {!game.history.length ? <p className="muted">Results appear after the first round.</p> :
      <div className="score-scroll" tabIndex={0} aria-label="Round results">
        <table>
          <thead><tr><th scope="col">Round</th>{names.map((name, i) => <th scope="col" key={i}>{name}</th>)}</tr></thead>
          <tbody>{[...game.history].reverse().map((round) => <tr key={round.round}>
            <th scope="row">{round.round}</th>{names.map((_, i) => <td key={i}>
              <strong className={round.pts[i] >= 0 ? 'positive' : 'negative'}>{signed(round.pts[i])}</strong>
              <small>{round.bids[i]} bid · {round.won[i]} won</small>
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>}
  </details>;
}

function Results({ game, names, onReplay }: Pick<GameProps, 'game' | 'names' | 'onReplay'>) {
  const ranks = names.map((name, seat) => ({ name, seat, score: game.scores[seat] })).sort((a, b) => b.score - a.score);
  const winners = ranks.filter((player) => player.score === ranks[0].score);
  return <section className="panel results">
    <p className="eyebrow">Match complete</p>
    <h1>{winners.length === 1 ? `${winners[0].name} wins` : 'The match is tied'}</h1>
    <ol className="standings">{ranks.map((player) => <li key={player.seat} className={player.score === ranks[0].score ? 'first' : ''}>
      <span>{ranks.findIndex((entry) => entry.score === player.score) + 1}</span><strong>{player.name}</strong><b>{player.score} pts</b>
    </li>)}</ol>
    <Scorecard game={game} names={names} open />
    {onReplay && <button className="primary" onClick={onReplay}>Play again <span aria-hidden="true">↗</span></button>}
  </section>;
}

function DecisionTimer() {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span>Decision <strong>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</strong></span>;
}

function TrumpSummary({ game }: { game: E.GameView }) {
  const { phase, trump, trumpCard } = game;
  const choosing = phase === 'trump' || phase === 'werewolf';
  const suit = choosing ? null : trump;
  const status = choosing ? 'Awaiting suit choice' : suit === null ? 'No trump' : E.SUITS[suit];
  return <section className="trump-summary" aria-label="Round trump">
    <div className="trump-outcome" aria-live="polite" aria-atomic="true">
      <span>Trump suit</span>
      <strong style={suit === null ? undefined : { color: SUIT_COLORS[suit] }}>
        {suit !== null && <span aria-hidden="true">{SIGILS[suit]} </span>}{status}
      </strong>
    </div>
    <div className="trump-reveal">
      <div>
        <span>Revealed card</span>
        <strong>{trumpCard === null ? 'No card left to reveal' : E.cardName(trumpCard)}</strong>
      </div>
      {trumpCard !== null && <div className="trump-art">
        <CardBack decorative />
        <div aria-hidden="true"><Card id={trumpCard} compact /></div>
      </div>}
    </div>
  </section>;
}

export function Game(props: GameProps) {
  const { game, names, onReplay } = props;
  if (game.phase === 'done') return <Results game={game} names={names} onReplay={onReplay} />;
  const turnKey = [game.me, game.phase, game.round, game.trickNo, game.phase === 'pass' ? game.passId : game.turn].join(':');
  return <Match {...props} turnKey={turnKey} />;
}

function Match({ game, names, onAction, error, blocked, bots = [], connections, turnKey }: GameProps & { turnKey: string }) {
  const [selection, setSelection] = useState<{ turn: string; value: number } | null>(null);
  const [feedback, setFeedback] = useState<{ turn: string; message: string } | null>(null);
  const selected = selection?.turn === turnKey ? selection.value : null;
  const [exchange, setExchange] = useState<{ turn: string; take: number } | null>(null);
  const mine = E.canAct(game, game.me);
  const take = exchange?.turn === turnKey ? exchange.take : null;
  const selectHand = mine && ['play', 'pass', 'witch'].includes(game.phase);
  const active = mine && !blocked;
  const banned = E.forbiddenBid(game);
  const lead = E.leadSuit(game.plays);
  const previous = !game.plays.length ? game.lastTrick : null;
  const targets = new Map(E.witchTargets(previous).map(play => [play.p, play.c]));
  const shown = previous?.plays.map(play => {
    const replacement = targets.get(play.p);
    return replacement !== undefined && replacement !== play.c ? { p: play.p, c: replacement } : play;
  }) ?? game.plays;
  const winner = previous && (previous.winner < 0 ? `Bomb · no winner. ${names[previous.leader ?? 0]} leads next.` : previous.winner === game.me ? 'You won the trick' : `${names[previous.winner]} won the trick`);
  const priorRound = previous?.round !== undefined && previous.round < game.round ? previous.round : null;
  const actor = mine ? 'You' : names[game.turn];
  const specialHeading: Partial<Record<E.Phase, string>> = { werewolf: 'Exchange Werewolf and choose trump', declare: 'Declare your card', pass: mine ? 'Choose a card to pass left' : 'Waiting for everyone to pass', cloud: 'Change your prediction', witch: 'Exchange with the completed trick' };
  const heading = specialHeading[game.phase] ? `${mine ? '' : game.phase === 'pass' ? '' : actor + ' · '}${specialHeading[game.phase]}` : game.phase === 'trump' ? (mine ? 'Choose trump' : `${actor} chooses trump`)
    : game.phase === 'bid' ? (mine ? 'Make your prediction' : `${actor} is bidding`)
    : (mine ? 'Your turn to play' : `${actor} to play`);
  const specialMessage: Partial<Record<E.Phase, string>> = {
    werewolf: 'Your Werewolf becomes the trump indicator. Take the revealed card and choose a suit or no trump before bidding.',
    declare: E.declarationKind(game.pendingPlay) === 'role' ? 'Choose Wizard or Jester. This declaration applies to this play.' : 'Choose any suit for this card, including trump.',
    pass: 'Selections stay secret until everyone commits. Each card goes to the player on the left.',
    cloud: 'The trick winner must adjust their bid by one. Both choices are allowed, including outside the initial bid range.',
    witch: 'Choose a remaining hand card and a card from the completed trick. The exchanged card triggers no new effect.'
  };
  const message = specialMessage[game.phase] ?? (game.phase === 'trump' ? (game.trumpCard === null ? 'Choose the trump suit for this round.' : `${E.cardName(game.trumpCard)} was revealed. ${mine ? 'Choose the trump suit for this round.' : `${actor} will choose the trump suit.`}`)
    : game.phase === 'bid' ? `Predict how many of the ${game.round} ${game.round === 1 ? 'trick' : 'tricks'} you’ll win.`
    : lead === null ? 'Any card may be played.' : `Follow ${E.SUITS[lead]} if you can. Wizards and Jesters${game.opts.specials?.length ? ', plus any specials,' : ''} are always playable.`);
  const completeRound = game.history[game.history.length - 1];
  const roundSummary = completeRound?.round === game.round - 1 && game.trickNo === 0 && !game.plays.length;
  const choose = (value: number) => {
    setFeedback(null);
    setSelection({ turn: turnKey, value });
    playSound('tap');
  };
  return <section className="match">
    <div className="match-header">
      <div><p className="eyebrow">{game.opts.mode === 'anniversary' ? 'Wizard Anniversary' : 'Classic Wizard'} · {game.opts.format === 'quick' ? 'Quick' : 'Full match'}</p>
        <h1>Round {game.round} <small>/ {game.rounds}</small></h1></div>
      <div className="match-facts">
        <DecisionTimer key={turnKey} />
        {!['bid', 'trump', 'werewolf'].includes(game.phase) && <span>Trick <strong>{Math.min(game.round, game.trickNo + (game.phase === 'play' || game.phase === 'declare' ? 1 : 0))} / {game.round}</strong></span>}
      </div>
      <TrumpSummary game={game} />
    </div>
    <div className="seats" style={{ '--seats': game.n } as CSSProperties}>
      {names.map((name, seat) => <div className={`seat ${game.turn === seat ? 'current' : ''}`} key={seat} aria-current={game.turn === seat ? 'step' : undefined}>
        <div className="seat-name"><span className="avatar" aria-hidden="true">{Array.from(name)[0].toUpperCase()}</span>
          <div><strong>{name}</strong><small>{[seat === game.me ? 'You' : bots.includes(seat) ? 'Bot' : null, seat === game.dealer ? 'Dealer' : null].filter(Boolean).join(' · ')}</small></div>
        </div>
        <small className="seat-cards">{seat !== game.me && game.counts[seat] > 0 && <CardBack decorative />} {game.counts[seat]} {game.counts[seat] === 1 ? 'card' : 'cards'}{connections && ` · ${connections[seat] ? 'Online' : 'Reconnecting'}`}</small>
        <div className="seat-stats"><span>Bid <b>{game.bids[seat] ?? '—'}</b></span><span>Won <b>{game.won[seat]}</b></span><span><b>{game.scores[seat]}</b> pts</span></div>
      </div>)}
    </div>
    <section className={`felt${game.phase !== 'play' && !shown.length ? ' preparing' : ''}`} aria-label="Trick table">
      {shown.length ? <>
        <p className="trick-caption">{winner || 'Current trick'}{priorRound !== null && ` · Round ${priorRound}`}</p>
        <div className="played">{shown.map((play) => <div key={play.p} className={previous?.winner === play.p ? 'winning-card' : ''}>
          <Card id={play.c} compact declaration={play.declaration}
            selected={take === play.c && game.phase === 'witch'}
            onSelect={mine && game.phase === 'witch' && targets.get(play.p) === play.c && E.special(play.c) !== 'special-witch' ? () => setExchange({ turn: turnKey, take: play.c }) : undefined} />
          <span>{names[play.p]}</span>
          {(play.copied !== undefined || play.declaration !== undefined) && <small className="declaration-label">{play.copied !== undefined && `Copies ${E.cardName(play.copied)} · `}{play.effective?.kind === 'w' ? 'Wizard' : play.effective?.kind === 'j' ? 'Jester' : play.effective?.suit !== null && play.effective?.suit !== undefined ? E.SUITS[play.effective.suit] : ''}</small>}
        </div>)}</div>
      </> : <div className="empty-table"><span aria-hidden="true">✧</span><span>Waiting for the first card</span></div>}
    </section>
    {roundSummary && <p className="round-result">Round {completeRound.round} scored <strong>{signed(completeRound.pts[game.me])} pts</strong></p>}
    {game.notices?.map((notice, i) => <p className="round-result" key={i}>{notice}</p>)}
    {game.lastTrick?.exchanges?.map((exchange, i) => <p className="round-result" key={`exchange-${i}`}>{names[exchange.p]} exchanged {E.cardName(exchange.give)} for {E.cardName(exchange.take)}.</p>)}
    <section className="decision">
      <div className="decision-heading" aria-live="polite"><h2>{heading}</h2><p>{message}</p></div>
      {mine && ['trump', 'werewolf'].includes(game.phase) && <div className="choices">
        {E.SUITS.map((suit, i) => <button key={suit} disabled={!active} onClick={() => onAction(game.phase as 'trump' | 'werewolf', i)}
          style={{ color: SUIT_COLORS[i] }}>{SIGILS[i]} {suit}</button>)}
      </div>}
      {mine && game.phase === 'werewolf' && <button disabled={!active} onClick={() => onAction('werewolf', -1)}>No trump</button>}
      {game.pendingPlay && <div className="pending-card"><Card id={game.pendingPlay.c} compact /><p>{E.cardName(game.pendingPlay.c)}{game.pendingPlay.copied !== undefined && ` copies ${E.cardName(game.pendingPlay.copied)}`}</p></div>}
      {mine && game.phase === 'declare' && <div className="choices">{(E.declarationKind(game.pendingPlay) === 'role' ? ['Wizard', 'Jester'] : E.SUITS).map((label, i) => <button key={label} disabled={!active} onClick={() => onAction('declare', i)}>{label}</button>)}</div>}
      {mine && game.phase === 'cloud' && <div className="choices">{[-1, 1].map(delta => <button key={delta} disabled={!active} onClick={() => onAction('cloud', delta)}>{delta > 0 ? '+1' : '−1'} → Bid {(game.bids[game.me] ?? 0) + delta}</button>)}</div>}
      {game.phase === 'pass' && <p className="muted">{game.passSubmitted.filter(Boolean).length} / {game.n} committed{game.myPass !== null ? ` · You selected ${E.cardName(game.myPass)}` : ''}</p>}
      {mine && game.phase === 'bid' && <div className="bid-controls">
        <div className="choices" aria-label="Trick predictions">
          {Array.from({ length: game.round + 1 }, (_, value) => <button key={value}
            aria-label={`Bid ${value}${value === banned ? ' (blocked by plus/minus bidding)' : ''}`}
            aria-pressed={selected === value} disabled={!active || value === banned}
            onClick={() => choose(value)}>{value}</button>)}
        </div>
        {banned !== null && banned >= 0 && banned <= game.round && <small className="muted">A bid of {banned} would make total bids equal the number of tricks.</small>}
        <button className="primary" disabled={!active || selected === null} onClick={() => selected !== null && onAction('bid', selected)}>Confirm bid{selected !== null ? ` · ${selected}` : ''}</button>
      </div>}
      <Feedback>{error || (feedback?.turn === turnKey ? feedback.message : '')}</Feedback>
    </section>
    <section className="hand-section" aria-label="Your hand">
      <div className="hand-header"><h2>Your hand <small>{game.hand.length}</small></h2>
        {selectHand && <button className="primary" disabled={!active || selected === null || (game.phase === 'witch' && take === null)}
          onClick={() => selected !== null && onAction(game.phase === 'pass' ? 'pass' : game.phase === 'witch' ? 'witch' : 'play', game.phase === 'witch' ? { give: selected, take: take! } : selected)}>{game.phase === 'pass' ? 'Commit pass' : game.phase === 'witch' ? 'Confirm exchange' : 'Play card'} <span aria-hidden="true">↑</span></button>}
      </div>
      {game.hand.length ? <div className="hand">{game.hand.map((card) => {
        const reason = game.phase === 'play' ? E.playError(game.hand, game.plays, card) ?? undefined : undefined;
        return <Card key={card} id={card} selected={selected === card && selectHand}
          reason={selectHand ? reason ?? (blocked ? 'Waiting for the room.' : undefined) : undefined}
          onSelect={selectHand ? () => {
            if (blocked) return;
            if (reason) setFeedback({ turn: turnKey, message: reason });
            else choose(card);
          } : undefined} />;
      })}</div> : <p className="muted">You’ve played all your cards this round.</p>}
    </section>
    <Scorecard game={game} names={names} />
  </section>;
}

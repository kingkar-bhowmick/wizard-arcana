import { canAct, declarationKind, effective, forbiddenBid, kind, playError, special, suitOf, trickWinner, val, witchTargets } from './engine';
import type { ActionType, ActionValue, GameView, Suit } from './engine';

function strength(card: number, trump: Suit | null) {
  if (kind(card) === 'w') return 40;
  if (kind(card) === 'j') return 0;
  return val(card) + (trump !== null && suitOf(card) === trump ? 16 : 0);
}

/** Bots receive the same public information and private hand as a human seat. */
export function botAction(game: GameView): { type: ActionType; value: ActionValue } | null {
  if (!canAct(game, game.me)) return null;
  const { hand, trump, plays, me } = game;

  if (game.phase === 'pass') return { type: 'pass', value: hand[0] };
  if (game.phase === 'cloud') return { type: 'cloud', value: (game.bids[me] ?? 0) <= game.won[me] ? 1 : -1 };
  if (game.phase === 'witch') {
    const target = witchTargets(game.lastTrick).find(play => special(play.c) !== 'special-witch');
    return target ? { type: 'witch', value: { give: hand[0], take: target.c } } : null;
  }
  if (game.phase === 'declare') return { type: 'declare', value: declarationKind(game.pendingPlay) === 'role' ? ((game.bids[me] ?? 0) > game.won[me] ? 0 : 1) : trump ?? 0 };
  if (game.phase === 'trump' || game.phase === 'werewolf') {
    const strengths = [0, 1, 2, 3].map((suit) => hand
      .filter((card) => suitOf(card) === suit)
      .reduce((sum, card) => sum + 6 + val(card), 0));
    return { type: game.phase, value: strengths.indexOf(Math.max(...strengths)) };
  }

  if (game.phase === 'bid') {
    const estimate = hand.reduce((sum, card) => {
      if (kind(card) === 'w') return sum + 0.94;
      if (kind(card) === 'j') return sum + 0.02;
      const rank = val(card) / 13;
      return sum + (trump !== null && suitOf(card) === trump ? 0.25 + rank * 0.55 : rank ** 3 * 0.55);
    }, 0);
    const blocked = forbiddenBid(game);
    const legal = Array.from({ length: game.round + 1 }, (_, bid) => bid).filter((bid) => bid !== blocked);
    const value = legal.reduce((best, bid) => Math.abs(bid - estimate) < Math.abs(best - estimate) ? bid : best);
    return { type: 'bid', value };
  }

  const legal = hand.filter((card) => !playError(hand, plays, card))
    .sort((a, b) => strength(a, trump) - strength(b, trump));
  if (!legal.length) return null;

  const winning = legal.filter((card) => trickWinner([...plays, { p: me, c: card, effective: effective(special(card) === 'special-vampire' ? game.trumpCard ?? 56 : card, trump ?? 0) }], trump) === me);
  const losing = legal.filter((card) => !winning.includes(card));
  const needed = (game.bids[me] ?? 0) - game.won[me];
  if (needed <= 0) return { type: 'play', value: losing[losing.length - 1] ?? legal[0] };
  if (plays.length === game.n - 1) return { type: 'play', value: winning[0] ?? legal[0] };
  return { type: 'play', value: winning[winning.length - 1] ?? legal[0] };
}

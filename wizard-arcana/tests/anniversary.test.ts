import { describe, expect, it } from 'vitest';
import * as E from '../src/shared/engine';
import { botAction } from '../src/shared/bot';

const [shift, dragon, fairy, bomb, wolf, juggler, cloud, witch, vampire] = E.SPECIALS.map(card => E.specialNumber(card.id));
const options: E.Opts = { mode: 'anniversary', plusMinus: false, specials: E.SPECIALS.map(card => card.id) };
const fixed = () => 0;

// Generate Fisher–Yates choices for the requested prefix without replacing the production shuffler.
function rig(prefix: number[], opts = options, chooseDealer = true): E.Rng {
  const deck = E.shuffle(size => size - 1, opts);
  const desired = [...prefix, ...deck.filter(card => !prefix.includes(card))];
  const choices = chooseDealer ? [0] : [];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = deck.indexOf(desired[i]);
    choices.push(j);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return () => choices.shift()!;
}

function round(hands: number[][], trumpCard: number | null = null, stock: number[] = []) {
  const s = E.newGame(hands.length, options, fixed);
  return Object.assign(s, {
    phase: 'play' as const, round: hands[0].length, turn: 0, hands,
    bids: hands.map(() => 0), trumpCard, trump: null, stock,
  });
}
function move(s: E.State, type: E.ActionType, value: E.ActionValue, seat = s.turn, rng: E.Rng = fixed) {
  expect(E.act(s, seat, type, value, rng)).toBeNull();
}
function play(s: E.State, card: number, declaration?: number) {
  move(s, 'play', card);
  if (declaration !== undefined) move(s, 'declare', declaration);
}

describe('deck and reveal', () => {
  it('accepts any unique subset, with Dragon and Fairy paired, and keeps Classic at 60', () => {
    const plain = { ...options, specials: ['special-dragon'] as E.SpecialId[] };
    expect(() => E.newGame(3, plain)).toThrow('together');
    expect(() => E.newGame(3, { ...options, specials: ['special-bomb', 'special-bomb'] })).toThrow('once');
    expect(E.shuffle(fixed, { ...options, mode: 'classic' })).toHaveLength(60);
    expect(E.shuffle(fixed, { ...options, specials: ['special-shapeshifter'] })).toHaveLength(61);
    expect(E.newGame(3, { mode: 'anniversary', plusMinus: false }, fixed).rounds).toBe(20);
  });

  it.each([
    [shift, true], [dragon, true], [fairy, false], [bomb, false], [wolf, true],
    [juggler, true], [cloud, true], [witch, false], [vampire, true], [52, true], [56, false],
  ])('resolves the correct trump effect when card %i is revealed', (card, dealerChooses) => {
    const s = E.newGame(3, options, rig([0, 1, 2, card]));
    expect(s.trumpCard).toBe(card);
    expect(s.phase).toBe(dealerChooses ? 'trump' : 'bid');
    expect(s.trump).toBeNull();
    if (dealerChooses) {
      expect(s.turn).toBe(s.dealer);
      expect(E.act(s, s.dealer, 'trump', -1)).toBeTruthy();
      move(s, 'trump', 3);
      expect(s.trump).toBe(3);
    }
  });

  it.each([3, 4, 5, 6])('uses the revealed indicator in the final round only when cards remain (%i seats)', n => {
    for (const mode of ['classic', 'anniversary'] as const) {
      const opts = { ...options, mode };
      const s = E.newGame(n, opts, fixed);
      const deck = E.shuffle(size => size - 1, opts);
      Object.assign(s, { phase: 'play', round: s.rounds - 1, trickNo: s.rounds - 2, turn: 0, hands: deck.slice(0, n).map(card => [card]), bids: Array(n).fill(0) });
      const final = rig(deck, opts, false);
      for (const card of deck.slice(0, n)) move(s, 'play', card, s.turn, final);
      expect(s.round).toBe(60 / n);
      expect(s.trumpCard).toBe(mode === 'anniversary' ? shift : null);
      expect(s.phase).toBe(mode === 'anniversary' ? 'trump' : 'bid');
    }
  });
});

describe('special-card decisions', () => {
  it.each([0, 1])('asks for a Shapeshifter role and retains its physical identity (%i)', choice => {
    const s = round([[shift, 5], [22, 2], [23, 6]]);
    play(s, shift);
    expect(s.phase).toBe('declare');
    expect(E.act(s, 0, 'declare', 2)).toBeTruthy();
    expect(s.hands[0]).toContain(shift);
    move(s, 'declare', choice);
    expect(s.plays[0]).toMatchObject({ c: shift, declaration: choice, effective: { kind: choice ? 'j' : 'w' } });
    play(s, 22);
    expect(E.leadSuit(s.plays)).toBe(choice ? 1 : null);
    expect(E.trickWinner(s.plays, null)).toBe(choice ? 1 : 0);
  });

  it('lets Fairy beat Dragon and ranks Fairy below Jester and Witch below Fairy', () => {
    const winner = (...cards: number[]) => E.trickWinner(cards.map((c, p) => ({ p, c })), null);
    expect(winner(52, dragon, fairy)).toBe(2);
    expect(winner(52, dragon, 56)).toBe(1);
    expect(winner(witch, fairy, 56)).toBe(2);
    expect(winner(witch, fairy)).toBe(1);
    expect(E.leadSuit([{ p: 0, c: dragon }, { p: 1, c: 8 }])).toBeNull();
    expect(E.leadSuit([{ p: 0, c: fairy }, { p: 1, c: 14 }])).toBe(1);
  });

  it('cancels a Bomb trick, suppresses Cloud, and keeps the would-be leader', () => {
    const s = round([[bomb, 5], [cloud, 2], [3, 6]]);
    play(s, bomb);
    play(s, cloud, 0);
    play(s, 3);
    expect(s.lastTrick).toMatchObject({ winner: -1, leader: 1 });
    expect(s.won).toEqual([0, 0, 0]);
    expect(s.bids).toEqual([0, 0, 0]);
    expect(s).toMatchObject({ phase: 'play', turn: 1, trickNo: 1 });
  });

  it('commits Juggler passes simultaneously after Bomb, including through a saved state', () => {
    let s = round([[juggler, 41], [bomb, 2], [9, 6]]);
    play(s, juggler, 0);
    expect(E.leadSuit(s.plays)).toBe(0);
    expect(E.playError([bomb, 12, 14], s.plays, bomb)).toBeNull();
    expect(E.playError([bomb, 12, 14], s.plays, 14)).toMatch(/Blue/);
    play(s, bomb);
    play(s, 9);
    expect(s.phase).toBe('pass');
    move(s, 'pass', 41, 0);
    expect(E.act(s, 0, 'pass', 41)).toBeTruthy();
    expect(E.view(s, 1)).toMatchObject({ passSubmitted: [true, false, false], myPass: null, hand: [2] });
    expect(E.view(s, 1)).not.toHaveProperty('passChoices');
    expect(E.view(s, 1)).not.toHaveProperty('stock');
    s = JSON.parse(JSON.stringify(s));
    expect(s.hands).toEqual([[41], [2], [6]]);
    move(s, 'pass', 6, 2);
    move(s, 'pass', 2, 1);
    expect(s.hands).toEqual([[6], [41], [2]]);
    expect(s).toMatchObject({ phase: 'play', turn: 2, won: [0, 0, 0] });
  });

  it('applies signed Cloud adjustment before scoring, including outside the starting range', () => {
    const s = round([[cloud], [7], [6]]);
    s.rounds = 1;
    play(s, cloud, 0);
    play(s, 7);
    play(s, 6);
    expect(s).toMatchObject({ phase: 'cloud', turn: 0, won: [1, 0, 0] });
    expect(E.act(s, 0, 'cloud', 0)).toBeTruthy();
    move(s, 'cloud', -1);
    expect(s.history[0]).toMatchObject({ bids: [-1, 0, 0], pts: [-20, 20, 20] });
  });

  it('resolves Juggler and Cloud before Witch, and a swapped-in card has zero effect', () => {
    const s = round([[witch, bomb], [cloud, 12], [juggler, 10]]);
    play(s, witch);
    play(s, cloud, 0);
    play(s, juggler, 0);
    expect(s.phase).toBe('pass');
    move(s, 'pass', bomb, 0);
    move(s, 'pass', 12, 1);
    move(s, 'pass', 10, 2);
    expect(s.phase).toBe('cloud');
    move(s, 'cloud', 1);
    expect(s.phase).toBe('witch');
    expect(E.act(s, 0, 'witch', { give: 10, take: witch })).toMatch(/Invalid/);
    move(s, 'witch', { give: 10, take: cloud });
    expect(s.hands[0]).toEqual([cloud]);
    expect(s.lastTrick?.exchanges).toEqual([{ p: 0, give: 10, take: cloud }]);
    expect(s).toMatchObject({ phase: 'play', turn: 1, won: [0, 1, 0], bids: [0, 1, 0] });
  });

  it('skips Witch and Juggler on the last trick', () => {
    const s = round([[witch], [juggler], [12]]);
    s.rounds = 1;
    play(s, witch);
    play(s, juggler, 0);
    play(s, 12);
    expect(s.phase).toBe('done');
    expect(s.history[0].won).toEqual([0, 0, 1]);
  });

  it('requires the dealt Werewolf to swap with the indicator and pick a suit or no trump', () => {
    const s = E.newGame(3, options, rig([1, wolf, 2, vampire]));
    expect(s).toMatchObject({ phase: 'werewolf', turn: 1, trumpCard: vampire });
    expect(E.act(s, 0, 'werewolf', 0)).toMatch(/turn/);
    expect(E.act(s, 1, 'bid', 0)).toBeTruthy();
    move(s, 'werewolf', -1);
    expect(s).toMatchObject({ phase: 'bid', turn: 1, trumpCard: wolf, trump: null });
    expect(s.hands[1]).toEqual([vampire]);
  });

  it('copies the new indicator from Werewolf and preserves the pending Vampire play after reload', () => {
    let s = round([[vampire, 0], [3, 5], [4, 6]], wolf, [juggler, 12]);
    play(s, vampire);
    expect(s).toMatchObject({ phase: 'trump', turn: 0, trumpCard: juggler });
    expect(E.view(s, 1)).not.toHaveProperty('stock');
    s = JSON.parse(JSON.stringify(s));
    move(s, 'trump', 2);
    expect(s.phase).toBe('declare');
    move(s, 'declare', 0);
    expect(s.plays[0]).toMatchObject({ c: vampire, copied: juggler, effective: { suit: 0, rank: 7.5, effect: 'juggler' } });
    play(s, 3);
    play(s, 4);
    expect(s).toMatchObject({ phase: 'pass', won: [1, 0, 0], trump: 2 });
  });

  it('copies a ranked card, Fairy, Bomb, Cloud, Witch, Wizard and both Shapeshifter roles', () => {
    for (const [copy, declared, result] of [
      [10, undefined, { kind: 'n', suit: 0, rank: 11 }],
      [fairy, undefined, { kind: 'fairy' }],
      [bomb, undefined, { kind: 'bomb' }],
      [cloud, 3, { kind: 'n', suit: 3, rank: 9.75, effect: 'cloud' }],
      [witch, undefined, { kind: 'witch', effect: 'witch' }],
      [52, undefined, { kind: 'w' }],
      [shift, 0, { kind: 'w' }],
      [shift, 1, { kind: 'j' }],
    ] as const) {
      const s = round([[vampire, 0], [3, 5], [4, 6]], copy);
      play(s, vampire, declared);
      expect(s.plays[0]).toMatchObject({ c: vampire, copied: copy, effective: result });
    }
  });

  it('uses an effective Jester when Werewolf has no replacement indicator', () => {
    const s = round([[vampire, 0], [3, 5], [4, 6]], wolf);
    play(s, vampire);
    expect(s.trumpCard).toBeNull();
    expect(s.trump).toBeNull();
    expect(s.plays[0]).toMatchObject({ c: vampire, effective: { kind: 'j' } });
  });
});

describe('complete Anniversary matches', () => {
  it.each([3, 4, 5, 6])('runs complete matches, scores correctly and never stalls (%i players)', n => {
    for (const seed of [121, 478, 990]) {
      let state = seed;
      const random = (size: number) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state % size;
      };
      const s = E.newGame(n, { ...options, plusMinus: true }, random);
      for (let steps = 0; s.phase !== 'done' && steps < 2000; steps++) {
        const move = botAction(E.view(s, s.turn));
        expect(move, JSON.stringify(s)).not.toBeNull();
        expect(E.act(s, s.turn, move!.type, move!.value, random), JSON.stringify(s)).toBeNull();
      }
      expect(s.phase).toBe('done');
      expect(s.history).toHaveLength(60 / n);
      expect(s.scores).toEqual(s.scores.map((_, i) => s.history.reduce((total, h) => total + h.pts[i], 0)));
      for (const h of s.history) {
        expect(h.pts).toEqual(h.bids.map((bid, p) => E.roundPoints(bid, h.won[p])));
        expect(h.won.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(h.round);
      }
    }
  });
});

// Authoritative rules shared by online rooms, local games and bots.
import { SUITS, SPECIALS, kind, suitOf, val, special, specialNumber } from './cards';
import type { Suit, SpecialId } from './cards';
export * from './cards';

export type Rng = (n: number) => number;
export const rng: Rng = (n) => {
  const a = new Uint32Array(1);
  const limit = 4294967296 - 4294967296 % n;
  do { crypto.getRandomValues(a); } while (a[0] >= limit);
  return a[0] % n;
};
export type Format = 'classic' | 'quick';
export const QUICK_ROUNDS = 6;
export interface Opts { plusMinus: boolean; format?: Format; mode?: 'classic' | 'anniversary'; specials?: SpecialId[] }
export function optionsError(opts: Opts): string | null {
  if (!opts || !['classic', 'anniversary', undefined].includes(opts.mode)) return 'Choose a valid rule mode.';
  if (!['classic', 'quick', undefined].includes(opts.format)) return 'Choose a valid match length.';
  if (opts.specials !== undefined && (!Array.isArray(opts.specials) || opts.specials.some(id => !SPECIALS.some(card => card.id === id)))) return 'Unknown special card.';
  if (opts.mode === 'anniversary') {
    const cards = opts.specials ?? [];
    if (new Set(cards).size !== cards.length) return 'Select each special only once.';
    if (cards.includes('special-dragon') !== cards.includes('special-fairy')) return 'Dragon and Fairy must be selected together.';
  }
  return null;
}
export function shuffle(r: Rng = rng, opts: Opts = { plusMinus: false }) {
  const deck = Array.from({ length: 60 }, (_, i) => i);
  if (opts.mode === 'anniversary') deck.push(...(opts.specials ?? []).map(specialNumber));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = r(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}
export interface Effective { kind: 'n' | 'w' | 'j' | 'dragon' | 'fairy' | 'bomb' | 'witch'; suit: Suit | null; rank: number; effect?: 'juggler' | 'cloud' | 'witch' }
export interface Play { p: number; c: number; effective?: Effective; copied?: number; declaration?: number }
export type ActionType = 'trump' | 'werewolf' | 'bid' | 'play' | 'declare' | 'pass' | 'cloud' | 'witch';
export type ActionValue = number | { give: number; take: number };
export type Phase = 'trump' | 'werewolf' | 'bid' | 'play' | 'declare' | 'pass' | 'cloud' | 'witch' | 'done';
type Effect = { type: 'pass' } | { type: 'cloud'; p: number } | { type: 'witch'; p: number; c: number };
export interface State {
  n: number; rounds: number; round: number; dealer: number; phase: Phase;
  hands: number[][]; trumpCard: number | null; trump: Suit | null;
  bids: (number | null)[]; won: number[]; plays: Play[]; turn: number; trickNo: number;
  scores: number[]; history: { round: number; bids: number[]; won: number[]; pts: number[] }[];
  opts: Opts; lastTrick: { plays: Play[]; winner: number; leader?: number; round?: number; exchanges?: { p: number; give: number; take: number }[] } | null;
  stock?: number[]; retired?: number[]; pendingPlay?: { p: number; c: number; copied?: number } | null;
  effects?: Effect[]; passId?: number; passChoices?: Record<number, number>; nextLeader?: number; revision?: number;
  notices?: string[];
}

export function newGame(n: number, opts: Opts = { plusMinus: false }, r: Rng = rng): State {
  if (!Number.isInteger(n) || n < 3 || n > 6) throw new Error('3-6 players');
  const error = optionsError(opts);
  if (error) throw new Error(error);
  const s: State = { n, rounds: opts.format === 'quick' ? QUICK_ROUNDS : 60 / n, round: 1, dealer: r(n), phase: 'bid', hands: [], trumpCard: null, trump: null,
    bids: [], won: [], plays: [], turn: 0, trickNo: 0, scores: Array(n).fill(0), history: [], opts: structuredClone(opts), lastTrick: null, revision: 0 };
  deal(s, r);
  return s;
}
export const choosesTrump = (c: number) => kind(c) === 'w' || ['special-shapeshifter', 'special-dragon', 'special-werewolf', 'special-juggler', 'special-cloud', 'special-vampire'].includes(special(c));
function reveal(s: State, c: number | null, chooser: number) {
  s.trumpCard = c;
  s.trump = c !== null ? suitOf(c) : null;
  if (c !== null && choosesTrump(c)) { s.phase = 'trump'; s.turn = chooser; }
}
function deal(s: State, r: Rng) {
  const deck = shuffle(r, s.opts);
  s.hands = Array.from({ length: s.n }, (_, p) => deck.slice(p * s.round, (p + 1) * s.round).sort((a, b) => a - b));
  s.stock = deck.slice(s.n * s.round);
  s.bids = Array(s.n).fill(null); s.won = Array(s.n).fill(0); s.plays = []; s.trickNo = 0;
  s.effects = []; s.pendingPlay = null; s.passChoices = {}; s.notices = []; s.retired = [];
  s.phase = 'bid'; s.turn = (s.dealer + 1) % s.n;
  reveal(s, s.stock.shift() ?? null, s.dealer);
  const wolf = s.hands.findIndex(hand => hand.includes(specialNumber('special-werewolf')));
  if (wolf >= 0) { s.phase = 'werewolf'; s.turn = wolf; }
}
export function effective(c: number, declaration?: number): Effective {
  const base = { suit: suitOf(c), rank: val(c) };
  if (kind(c) !== 's') return { ...base, kind: kind(c) as 'n' | 'w' | 'j' };
  switch (special(c)) {
    case 'special-shapeshifter': return { ...base, kind: declaration === 0 ? 'w' : 'j' };
    case 'special-dragon': return { ...base, kind: 'dragon' };
    case 'special-fairy': return { ...base, kind: 'fairy' };
    case 'special-bomb': return { ...base, kind: 'bomb' };
    case 'special-witch': return { ...base, kind: 'witch', effect: 'witch' };
    case 'special-juggler': return { kind: 'n', rank: 7.5, suit: declaration as Suit, effect: 'juggler' };
    case 'special-cloud': return { kind: 'n', rank: 9.75, suit: declaration as Suit, effect: 'cloud' };
    default: return { ...base, kind: 'j' }; // Only used for defensive display of undeclared cards.
  }
}
export const playValue = (play: Play) => play.effective ?? effective(play.c);
export function leadSuit(plays: Play[]): Suit | null {
  for (const play of plays) {
    const card = playValue(play);
    if (card.kind === 'w' || card.kind === 'dragon') return null;
    if (card.kind === 'n') return card.suit;
  }
  return null;
}
export function playError(hand: number[], plays: Play[], c: number): string | null {
  if (!hand.includes(c)) return 'You do not hold that card.';
  if (kind(c) !== 'n') return null;
  const lead = leadSuit(plays);
  if (lead === null || suitOf(c) === lead) return null;
  return hand.some(card => kind(card) === 'n' && suitOf(card) === lead) ? `You must follow ${SUITS[lead]}.` : null;
}
/** Ignores Bomb cancellation to determine the next leader. Equal values favor the first played. */
export function trickWinner(plays: Play[], trump: Suit | null): number {
  const candidates = plays.filter(play => playValue(play).kind !== 'bomb');
  if (!candidates.length) return plays[0]?.p ?? 0;
  const first = (kind: Effective['kind']) => candidates.find(play => playValue(play).kind === kind);
  const dragon = first('dragon');
  if (dragon) return (first('fairy') ?? dragon).p;
  const wizard = first('w');
  if (wizard) return wizard.p;
  const best = (suit: Suit) => candidates.filter(play => playValue(play).kind === 'n' && playValue(play).suit === suit)
    .reduce<Play | undefined>((winner, play) => !winner || playValue(play).rank > playValue(winner).rank ? play : winner, undefined);
  if (trump !== null) { const card = best(trump); if (card) return card.p; }
  const lead = leadSuit(candidates);
  if (lead !== null) { const card = best(lead); if (card) return card.p; }
  return (first('j') ?? first('fairy') ?? first('witch') ?? candidates[0]).p;
}
export const roundPoints = (bid: number, won: number) => bid === won ? 20 + 10 * won : -10 * Math.abs(bid - won);
export function forbiddenBid({ opts, round, bids }: Pick<State, 'opts' | 'round' | 'bids'>) {
  if (!opts.plusMinus || bids.filter(bid => bid === null).length !== 1) return null;
  return round - bids.reduce<number>((sum, bid) => sum + (bid ?? 0), 0);
}
export function declarationKind(pending: State['pendingPlay']) {
  const id = pending ? special(pending.copied ?? pending.c) : undefined;
  if (id === 'special-shapeshifter') return 'role';
  if (id === 'special-cloud' || id === 'special-juggler') return 'suit';
  return null;
}
function preparePlay(s: State, p: number, c: number, r: Rng) {
  s.pendingPlay = { p, c };
  if (special(c) === 'special-vampire') {
    if (s.trumpCard !== null && special(s.trumpCard) === 'special-werewolf') {
      s.retired ??= [];
      s.retired.push(s.trumpCard);
      const next = s.stock?.shift() ?? null;
      reveal(s, next, p);
      s.notices = ['Vampire revealed a new trump indicator. Trump changes immediately.'];
      s.pendingPlay.copied = next ?? 56;
      if (s.phase === 'trump') return;
    } else s.pendingPlay.copied = s.trumpCard ?? 56;
  }
  continuePlay(s, r);
}
function continuePlay(s: State, r: Rng) {
  if (declarationKind(s.pendingPlay)) { s.phase = 'declare'; return; }
  commitPlay(s, undefined, r);
}
function commitPlay(s: State, declaration: number | undefined, r: Rng) {
  const { p, c, copied } = s.pendingPlay!;
  if (!s.plays.length) s.lastTrick = null;
  s.hands[p] = s.hands[p].filter(card => card !== c);
  s.plays.push({ p, c, copied, declaration, effective: effective(copied ?? c, declaration) });
  s.pendingPlay = null;
  s.phase = 'play'; s.turn = (p + 1) % s.n;
  if (s.plays.length !== s.n) return;
  const leader = trickWinner(s.plays, s.trump);
  const bomb = s.plays.some(play => playValue(play).kind === 'bomb');
  const winner = bomb ? -1 : leader;
  if (winner >= 0) s.won[winner]++;
  s.lastTrick = { plays: s.plays, winner, leader, round: s.round };
  s.trickNo++;
  s.nextLeader = leader;
  const juggles: Effect[] = s.trickNo < s.round ? s.plays.filter(play => playValue(play).effect === 'juggler').map(() => ({ type: 'pass' })) : [];
  const clouds: Effect[] = !bomb ? s.plays.filter(play => playValue(play).effect === 'cloud').map(() => ({ type: 'cloud', p: winner })) : [];
  const witches: Effect[] = s.trickNo < s.round ? s.plays.filter(play => playValue(play).effect === 'witch').map(play => ({ type: 'witch', p: play.p, c: play.c })) : [];
  s.effects = [...juggles, ...clouds, ...witches];
  s.plays = [];
  nextEffect(s, r);
}
function nextEffect(s: State, r: Rng) {
  const effect = s.effects?.[0];
  if (effect) {
    s.phase = effect.type;
    if (effect.type === 'pass') { s.passChoices = {}; s.passId = (s.revision ?? 0) + 1; s.turn = s.nextLeader!; }
    else s.turn = effect.p;
    return;
  }
  s.phase = 'play'; s.turn = s.nextLeader!;
  if (s.trickNo === s.round) endRound(s, r);
}
function finishEffect(s: State, r: Rng) { s.effects!.shift(); nextEffect(s, r); }
export function witchTargets(trick: State['lastTrick']) {
  return trick?.plays.filter(play => playValue(play).kind !== 'witch' && special(play.c) !== 'special-witch').map(play => {
    const replacement = trick.exchanges?.slice().reverse().find(exchange => exchange.take === play.c);
    return replacement ? { p: play.p, c: replacement.give } : play;
  }) ?? [];
}
export function canAct(s: Pick<State, 'phase' | 'turn' | 'passChoices'> | GameView, p: number) {
  if (s.phase === 'pass') {
    if ('passSubmitted' in s) return !s.passSubmitted[p];
    return s.passChoices?.[p] === undefined;
  }
  return s.phase !== 'done' && s.turn === p;
}
export function act(s: State, p: number, type: string, value: ActionValue, r: Rng = rng): string | null {
  if (!Number.isInteger(p) || p < 0 || p >= s.n) return 'Invalid seat.';
  if (s.phase === 'done') return 'Game over.';
  if (!canAct(s, p)) return 'Not your turn.';
  const error = applyAction(s, p, type, value, r);
  if (!error) s.revision = (s.revision ?? 0) + 1;
  return error;
}
function applyAction(s: State, p: number, type: string, value: ActionValue, r: Rng): string | null {
  if (type === 'witch') {
    if (s.phase !== 'witch' || typeof value !== 'object' || !value) return 'Choose a hand card and a trick card.';
    const { give, take } = value;
    const target = witchTargets(s.lastTrick).some(play => play.c === take);
    if (!s.hands[p].includes(give) || !target || special(take) === 'special-witch') return 'Invalid Witch exchange.';
    s.hands[p] = s.hands[p].map(card => card === give ? take : card).sort((a, b) => a - b);
    (s.lastTrick!.exchanges ??= []).push({ p, give, take });
    finishEffect(s, r);
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) return 'Invalid action.';
  if (type === 'werewolf') {
    if (s.phase !== 'werewolf' || ![-1, 0, 1, 2, 3].includes(value) || s.trumpCard === null) return 'Cannot exchange Werewolf now.';
    const wolf = specialNumber('special-werewolf');
    s.hands[p] = s.hands[p].map(card => card === wolf ? s.trumpCard! : card).sort((a, b) => a - b);
    s.trumpCard = wolf; s.trump = value < 0 ? null : value as Suit;
    s.notices = ['Werewolf exchanged for the trump indicator before bidding.'];
    s.phase = 'bid'; s.turn = (s.dealer + 1) % s.n;
    return null;
  }
  if (type === 'trump') {
    if (s.phase !== 'trump' || ![0, 1, 2, 3].includes(value)) return 'Cannot choose trump now.';
    s.trump = value as Suit;
    if (s.pendingPlay) continuePlay(s, r);
    else { s.phase = 'bid'; s.turn = (s.dealer + 1) % s.n; }
    return null;
  }
  if (type === 'bid') {
    if (s.phase !== 'bid') return 'Not bidding.';
    if (value < 0 || value > s.round) return 'Invalid bid.';
    if (value === forbiddenBid(s)) return `Total bids may not equal ${s.round}.`;
    s.bids[p] = value; s.turn = (p + 1) % s.n;
    if (s.bids.every(bid => bid !== null)) { s.phase = 'play'; s.turn = (s.dealer + 1) % s.n; }
    return null;
  }
  if (type === 'play') {
    if (s.phase !== 'play') return 'Not playing.';
    const error = playError(s.hands[p], s.plays, value);
    if (error) return error;
    preparePlay(s, p, value, r);
    return null;
  }
  if (type === 'declare') {
    const declaration = declarationKind(s.pendingPlay);
    if (s.phase !== 'declare' || !declaration || !(declaration === 'role' ? [0, 1] : [0, 1, 2, 3]).includes(value)) return 'Choose the declared card role or suit.';
    commitPlay(s, value, r);
    return null;
  }
  if (type === 'cloud') {
    if (s.phase !== 'cloud' || ![-1, 1].includes(value)) return 'Choose +1 or −1 for your prediction.';
    // PDF gives no lower/upper bound for this mandatory adjustment. Keep both choices legal.
    s.bids[p] = s.bids[p]! + value;
    finishEffect(s, r);
    return null;
  }
  if (type === 'pass') {
    if (s.phase !== 'pass' || !s.hands[p].includes(value)) return 'Choose one card from your hand to pass left.';
    s.passChoices![p] = value;
    if (Object.keys(s.passChoices!).length === s.n) {
      const selections = s.passChoices!;
      s.hands = s.hands.map((hand, seat) => hand.filter(card => card !== selections[seat]).concat(selections[(seat + s.n - 1) % s.n]).sort((a, b) => a - b));
      s.passChoices = {};
      finishEffect(s, r);
    } else {
      for (let offset = 1; offset <= s.n; offset++) {
        const seat = (p + offset) % s.n;
        if (s.passChoices![seat] === undefined) { s.turn = seat; break; }
      }
    }
    return null;
  }
  return 'Unknown action.';
}
function endRound(s: State, r: Rng) {
  const pts = s.bids.map((bid, seat) => roundPoints(bid!, s.won[seat]));
  pts.forEach((points, seat) => s.scores[seat] += points);
  s.history.push({ round: s.round, bids: [...s.bids] as number[], won: [...s.won], pts });
  if (s.round === s.rounds) { s.phase = 'done'; return; }
  s.round++; s.dealer = (s.dealer + 1) % s.n;
  deal(s, r);
}
// Never serialize the stock, other hands, or secret simultaneous selections to clients.
export function view(s: State, me: number) {
  const { hands, stock, passChoices, effects, nextLeader, retired, ...rest } = s;
  return { ...rest, hand: hands[me], counts: hands.map(hand => hand.length), me,
    passSubmitted: Array.from({ length: s.n }, (_, p) => passChoices?.[p] !== undefined), myPass: passChoices?.[me] ?? null };
}
export type GameView = ReturnType<typeof view>;

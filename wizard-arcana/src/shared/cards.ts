/** Numeric identities 0–59 remain compatible with existing saves. */
export type Suit = 0 | 1 | 2 | 3;
export const SUITS = ['Blue', 'Green', 'Red', 'Yellow'];
export const SPECIALS = [
  { id: 'special-shapeshifter', name: 'Shapeshifter', description: 'Declare Wizard or Jester when played. The declared role lasts for this play.', reveal: 'Dealer chooses a suit.' },
  { id: 'special-dragon', name: 'Dragon', description: 'Beats Wizards. A Fairy in the same trick beats the Dragon. Always paired with Fairy.', reveal: 'Dealer chooses a suit.' },
  { id: 'special-fairy', name: 'Fairy', description: 'Below Jesters, but wins any trick containing a Dragon.', reveal: 'No trump.' },
  { id: 'special-bomb', name: 'Bomb', description: 'Nobody wins the trick. The would-be winner leads next. Juggler still passes cards, Cloud does not change bids.', reveal: 'No trump.' },
  { id: 'special-werewolf', name: 'Werewolf', description: 'Before bidding, exchange it for the trump indicator and choose any suit or no trump.', reveal: 'Dealer chooses a suit.' },
  { id: 'special-juggler', name: 'Juggler', description: 'Choose a suit, rank 7½. After the trick, everyone secretly passes one card left, except on the last trick.', reveal: 'Dealer chooses a suit.' },
  { id: 'special-cloud', name: 'Cloud', description: 'Choose a suit, rank 9¾. The winner of this trick must change their bid by +1 or −1.', reveal: 'Dealer chooses a suit.' },
  { id: 'special-witch', name: 'Witch', description: 'Below Fairy. After other effects, exchange a remaining hand card with a card from this trick, excluding Witch.', reveal: 'No trump.' },
  { id: 'special-vampire', name: 'Vampire', description: 'Copies the current trump indicator and its effects. If it is Werewolf, reveal a new indicator first.', reveal: 'Dealer chooses a suit.' },
] as const;
export type SpecialId = typeof SPECIALS[number]['id'];
export const specialNumber = (id: SpecialId) => 60 + SPECIALS.findIndex((card) => card.id === id);
export const kind = (id: number): 'n' | 'w' | 'j' | 's' => id < 52 ? 'n' : id < 56 ? 'w' : id < 60 ? 'j' : 's';
export const suitOf = (id: number): Suit | null => id < 52 ? Math.floor(id / 13) as Suit : null;
export const val = (id: number) => id < 52 ? id % 13 + 1 : 0;
export const assetId = (id: number) => id < 52 ? `${SUITS[suitOf(id)!].toLowerCase()}-${val(id)}`
  : id < 56 ? `wizard-${id - 52}` : id < 60 ? `jester-${id - 56}` : SPECIALS[id - 60]?.id;
export const cardName = (id: number) => id < 52 ? `${SUITS[suitOf(id)!]} ${val(id)}`
  : id < 56 ? 'Wizard' : id < 60 ? 'Jester' : SPECIALS[id - 60]?.name ?? 'Unknown card';
export const special = (id: number) => SPECIALS[id - 60]?.id;

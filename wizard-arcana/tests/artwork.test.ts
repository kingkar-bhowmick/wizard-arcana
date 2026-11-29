import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { assetId, kind, SPECIALS, SUITS, suitOf, val } from '../src/shared/engine';

const manifest = JSON.parse(readFileSync(new URL('../cards-manifest.json', import.meta.url), 'utf8')) as {
  version: number; image_size: number[]; cards: { id: string; type: string; suit: string | null; value: number | null; asset: string }[];
};
const folder = new URL('../public/assets/cards/', import.meta.url);
const types = { n: 'number', w: 'wizard', j: 'jester', s: 'special' };
const engineCards = Array.from({ length: 60 + SPECIALS.length }, (_, id) => {
  const suit = suitOf(id);
  return { id: assetId(id), type: types[kind(id)], suit: suit === null ? null : SUITS[suit].toLowerCase(), value: suit === null ? null : val(id) };
});
const expectedCards = [...engineCards, { id: 'card-back', type: 'back', suit: null, value: null }];
const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

it('maps every physical card and the back to the matching manifest record and file', () => {
  expect(manifest.version).toBe(2);
  const expected = expectedCards.map(card => ({ ...card, asset: `/assets/cards/${card.id}.webp` })).sort(byId);
  const actual = manifest.cards.map(({ id, type, suit, value, asset }) => ({ id, type, suit, value, asset })).sort(byId);
  expect(actual).toEqual(expected);
  expect(new Set(actual.map(card => card.id)).size).toBe(70);
  expect(readdirSync(folder).filter(file => file.endsWith('.webp')).sort()).toEqual(expected.map(card => `${card.id}.webp`).sort());
});

it('ships 70 distinct transparent WebP files with the declared 340 × 500 dimensions', () => {
  const digests = new Set<string>();
  expect(manifest.image_size).toEqual([340, 500]);
  for (const { id } of expectedCards) {
    const file = readFileSync(new URL(`${id}.webp`, folder));
    expect(file.toString('ascii', 0, 4), id).toBe('RIFF');
    expect(file.readUInt32LE(4) + 8, id).toBe(file.length);
    expect(file.toString('ascii', 8, 16), id).toBe('WEBPVP8X');
    expect(file[20] & 0x10, id).toBe(0x10);
    expect([file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1], id).toEqual(manifest.image_size);
    digests.add(createHash('sha256').update(file).digest('hex'));
  }
  expect(digests.size).toBe(70);
});

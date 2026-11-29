import type { ReactNode } from 'react';
import type { Format, Opts } from '../shared/engine';
import { QUICK_ROUNDS, SPECIALS, specialNumber } from '../shared/engine';

import { Card } from './Card';

export function SpecialGlossary() {
  return <div className="special-glossary">{SPECIALS.map(card => <details key={card.id}>
    <summary>{card.name}</summary><div><Card id={specialNumber(card.id)} compact lazy /><p>{card.description} <strong>Trump reveal</strong> · {card.reveal}</p></div>
  </details>)}</div>;
}

export function Panel({ eyebrow, title, description, children }: {
  eyebrow: string; title: string; description?: string; children: ReactNode;
}) {
  return <section className="setup panel">
    <p className="eyebrow">{eyebrow}</p>
    <h1>{title}</h1>
    {description && <p className="muted">{description}</p>}
    {children}
  </section>;
}

export function MatchOptions({ options, onChange, disabled }: {
  options: Opts; onChange: (options: Opts) => void; disabled?: boolean;
}) {
  return <fieldset className="match-options" disabled={disabled}>
    <legend>Rules</legend>
    <div className="format-options">
      <button type="button" aria-pressed={(options.mode ?? 'classic') === 'classic'} onClick={() => onChange({ ...options, mode: 'classic', specials: [] })}><strong>Classic Wizard</strong><small>60 base cards</small></button>
      <button type="button" aria-pressed={options.mode === 'anniversary'} onClick={() => { if (options.mode !== 'anniversary') onChange({ ...options, mode: 'anniversary', specials: ['special-shapeshifter'] }); }}><strong>Wizard Anniversary</strong><small>Choose your special cards</small></button>
    </div>
    <BaseDeckPreview />
    {options.mode === 'anniversary' && <div className="special-options">
      <p className="muted">Start with Shapeshifter, then add more as you learn. Dragon and Fairy travel together.</p>
      <div className="special-grid">{SPECIALS.map(card => {
        const selected = options.specials?.includes(card.id) ?? false;
        return <button type="button" key={card.id} aria-pressed={selected} onClick={() => {
          const group = card.id === 'special-dragon' || card.id === 'special-fairy' ? ['special-dragon', 'special-fairy'] as const : [card.id];
          const cards = new Set(options.specials ?? []);
          group.forEach(id => selected ? cards.delete(id) : cards.add(id));
          onChange({ ...options, specials: SPECIALS.filter(entry => cards.has(entry.id)).map(entry => entry.id) });
        }}><Card id={specialNumber(card.id)} compact lazy /><strong>{card.name}</strong><small>{card.description}</small></button>;
      })}</div>
      <p className="muted">{60 + (options.specials?.length ?? 0)} cards in this deck</p>
    </div>}
    <p className="option-label">Match length</p>
    <div className="format-options">
      {(['classic', 'quick'] as Format[]).map((format) => <button type="button" key={format}
        aria-pressed={(options.format ?? 'classic') === format}
        onClick={() => onChange({ ...options, format })}>
        <strong>{format === 'classic' ? 'Full match' : 'Quick'}</strong>
        <small>{format === 'classic' ? 'Full deck progression' : `${QUICK_ROUNDS} rounds`}</small>
      </button>)}
    </div>
    <label className="check">
      <input type="checkbox" checked={options.plusMinus} onChange={(event) => onChange({ ...options, plusMinus: event.target.checked })} />
      <span><strong>Plus/minus bidding</strong><small>The last bid can’t make total bids equal the number of tricks.</small></span>
    </label>
  </fieldset>;
}

export function BaseDeckPreview() {
  return <div className="deck-preview" role="group" aria-label="Base deck preview">
    {[0, 24, 52, 56].map(id => <Card key={id} id={id} compact lazy />)}
  </div>;
}

export function Feedback({ children }: { children: ReactNode }) {
  return children ? <p className="feedback" role="status">{children}</p> : null;
}

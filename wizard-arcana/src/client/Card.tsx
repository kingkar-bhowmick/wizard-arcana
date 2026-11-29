import { useState } from 'react';
import type { CSSProperties } from 'react';
import { assetId, cardName, kind, special, suitOf, val } from '../shared/engine';

export const SUIT_COLORS = ['#91beff', '#93dbad', '#ff9e9b', '#f3ce7d'];
export const SIGILS = ['◆', '♣', '♥', '✹'];

function CardImage({ src, lazy }: { src: string; lazy?: boolean }) {
  const [failedSrc, setFailedSrc] = useState('');
  if (src === failedSrc) return null;
  return <img className="card-image" src={src} alt="" draggable={false} width={340} height={500}
    loading={lazy ? 'lazy' : undefined} decoding="async" onError={() => setFailedSrc(src)} />;
}

export function Card({ id, compact, selected, reason, onSelect, declaration, lazy }: {
  id: number; declaration?: number; compact?: boolean; selected?: boolean; reason?: string;
  onSelect?: () => void; lazy?: boolean;
}) {
  const suit = suitOf(id);
  const type = kind(id);
  const effect = special(id);
  const name = cardName(id);
  const role = effect === 'special-shapeshifter' && declaration !== undefined
    ? (declaration === 0 ? 'Wizard' : 'Jester') : undefined;
  const label = role ? `${name} as ${role}` : name;
  const rank = suit !== null ? val(id) : type === 'w' ? 'W' : type === 'j' ? 'J'
    : effect === 'special-juggler' ? '7½' : effect === 'special-cloud' ? '9¾' : null;
  const className = ['card', compact && 'compact', selected && 'selected', reason && 'unavailable'].filter(Boolean).join(' ');
  const style = { '--card-ink': suit === null ? 'var(--gold)' : SUIT_COLORS[suit] } as CSSProperties;
  const face = <span className="card-face" aria-hidden="true">
    <span className="card-fallback">{name}</span>
    {assetId(id) && <CardImage src={`/assets/cards/${assetId(id)}.webp`} lazy={lazy} />}
    {rank !== null && <span className="card-index">{rank}{suit !== null && <span>{SIGILS[suit]}</span>}</span>}
    {(type === 's' || type === 'w' || type === 'j') && <span className="card-role">{role ?? name}</span>}
  </span>;
  return onSelect
    ? <button type="button" className={className} style={style} aria-label={label} aria-description={reason}
        aria-disabled={!!reason || undefined} aria-pressed={!!selected} onClick={onSelect}>{face}</button>
    : <span className={className} style={style} role="img" aria-label={label}>{face}</span>;
}

export function CardBack({ decorative = false }: { decorative?: boolean }) {
  return <span className="card-back" role={decorative ? undefined : 'img'} aria-hidden={decorative || undefined}
    aria-label={decorative ? undefined : 'Face-down card'}>
    <span className="card-fallback" aria-hidden="true">✦</span>
    <CardImage src="/assets/cards/card-back.webp" />
  </span>;
}

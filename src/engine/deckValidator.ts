import { CardDefinition, DeckDefinition, Sphere } from './types';

export interface DeckValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  heroCount: number;
  cardCount: number;
  minCards: number;
  startingThreat: number;
  sphereCounts: Record<Sphere, number>;
  heroSpheres: Sphere[];
  typeCounts: Record<string, number>;
  costCurve: { label: string; count: number }[];
  unscriptedCount: number;
}

export function validateDeck(
  deck: DeckDefinition,
  catalog: Record<string, CardDefinition>
): DeckValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const minCards = deck.isStarterDeck ? 30 : 50;
  const heroDefs = deck.heroCodes
    .map((code) => catalog[code])
    .filter((c): c is CardDefinition => Boolean(c));

  const heroCount = heroDefs.length;
  if (heroCount < 1 || heroCount > 3) {
    errors.push(`Deck must contain 1 to 3 Heroes (currently ${heroCount}).`);
  }

  // Hero uniqueness by baseName
  const heroNames = new Set<string>();
  const heroSpheresSet = new Set<Sphere>();
  let startingThreat = 0;
  for (const h of heroDefs) {
    if (h.type !== 'Hero') {
      errors.push(`${h.name} is not a Hero.`);
    }
    const norm = h.baseName.toLowerCase();
    if (heroNames.has(norm)) {
      errors.push(`Duplicate Hero: ${h.baseName}. Each Hero must be unique.`);
    }
    heroNames.add(norm);
    heroSpheresSet.add(h.sphere);
    startingThreat += h.threatCost ?? 0;
  }

  // Count cards, enforce max 3 copies by baseName
  let cardCount = 0;
  let unscriptedCount = 0;
  const copiesByTitle: Record<string, number> = {};
  const sphereCounts: Record<Sphere, number> = {
    Leadership: 0,
    Tactics: 0,
    Spirit: 0,
    Lore: 0,
    Neutral: 0,
    Baggins: 0,
    Fellowship: 0,
    Encounter: 0,
  };
  const typeCounts: Record<string, number> = {
    Ally: 0,
    Attachment: 0,
    Event: 0,
    'Side Quest': 0,
  };
  const costBuckets: Record<string, number> = {
    '0': 0,
    '1': 0,
    '2': 0,
    '3': 0,
    '4': 0,
    '5+': 0,
    X: 0,
  };

  for (const [code, count] of Object.entries(deck.cardCounts)) {
    if (count <= 0) continue;
    const def = catalog[code];
    if (!def) {
      errors.push(`Unknown card code in deck: ${code}`);
      continue;
    }
    if (def.type === 'Hero') {
      errors.push(`${def.name} is a Hero and cannot be in the draw deck.`);
      continue;
    }
    cardCount += count;
    if (!def.scripted) {
      unscriptedCount += count;
    }

    const titleKey = def.baseName.toLowerCase();
    copiesByTitle[titleKey] = (copiesByTitle[titleKey] ?? 0) + count;
    if (copiesByTitle[titleKey] > 3) {
      errors.push(`More than 3 copies of "${def.baseName}" (${copiesByTitle[titleKey]}).`);
    }

    sphereCounts[def.sphere] = (sphereCounts[def.sphere] ?? 0) + count;
    typeCounts[def.type] = (typeCounts[def.type] ?? 0) + count;

    if (def.cost === 'X') {
      costBuckets.X += count;
    } else if (typeof def.cost === 'number') {
      if (def.cost >= 5) costBuckets['5+'] += count;
      else costBuckets[String(Math.max(0, def.cost))] += count;
    } else {
      costBuckets['0'] += count;
    }

    if (
      def.sphere !== 'Neutral' &&
      !heroSpheresSet.has(def.sphere) &&
      heroCount > 0
    ) {
      // Warning only (e.g. Celebrían's Stone can grant Spirit to Aragorn)
      const msg = `${def.sphere} cards included without a matching starting Hero sphere.`;
      if (!warnings.includes(msg)) warnings.push(msg);
    }
  }

  if (cardCount < minCards) {
    errors.push(`Deck requires at least ${minCards} cards (currently ${cardCount}).`);
  }

  if (unscriptedCount > 0) {
    warnings.push(
      `${unscriptedCount} expansion card${unscriptedCount > 1 ? 's' : ''} use stat/keyword baseline play without custom text scripting.`
    );
  }

  const costCurve = ['0', '1', '2', '3', '4', '5+', 'X'].map((label) => ({
    label,
    count: costBuckets[label],
  }));

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    heroCount,
    cardCount,
    minCards,
    startingThreat,
    sphereCounts,
    heroSpheres: Array.from(heroSpheresSet),
    typeCounts,
    costCurve,
    unscriptedCount,
  };
}

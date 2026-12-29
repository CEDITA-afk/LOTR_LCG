import * as XLSX from 'xlsx';
import { CardDefinition, CardType, Sphere } from './types';

export const SCRIPTED_CORE_CODES = new Set<string>([
  ...Array.from({ length: 73 }, (_, i) => `01${String(i + 1).padStart(3, '0')}`),
  // Encounter & quest codes
  '01074', '01075', '01076', '01077', '01078', '01079', '01080',
  '01089', '01090', '01091', '01092', '01093', '01094', '01095',
  '01096', '01097', '01098', '01099', '01100',
  '01119', '01120', '01121a', '01121b',
]);

/**
 * Strips accents, punctuation, parentheses suffixes, and whitespace for resilient image & card matching.
 */
export function normalizeKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export function getCandidateScanKeys(card: CardDefinition): string[] {
  const keys = new Set<string>();
  if (card.code) {
    keys.add(normalizeKey(card.code));
    // Also support numeric without leading zero (e.g. 1001 vs 01001)
    const stripped = card.code.replace(/^0+/, '');
    if (stripped) keys.add(normalizeKey(stripped));
  }
  if (card.id) {
    keys.add(normalizeKey(card.id));
  }
  if (card.name) {
    keys.add(normalizeKey(card.name));
  }
  if (card.baseName) {
    keys.add(normalizeKey(card.baseName));
  }
  return Array.from(keys);
}

function getCardNumberSuffix(code: string): string {
  // e.g. "01001" -> "001", "01121a" -> "121a"
  const m = code.match(/(\d{3}[a-z]?)$/i);
  return m ? m[1].toLowerCase() : '';
}

export function resolveCardScanUrl(
  card: CardDefinition,
  scanMap: Record<string, string>
): string | undefined {
  const ordered: string[] = [];
  const normCode = card.code ? normalizeKey(card.code) : '';
  const normId = card.id ? normalizeKey(card.id) : '';
  const normName = card.name ? normalizeKey(card.name) : '';
  const normBase = card.baseName ? normalizeKey(card.baseName) : '';
  const normSet = card.set ? normalizeKey(card.set) : '';
  const numSuffix = card.code ? getCardNumberSuffix(card.code) : '';
  const numNoZero = numSuffix.replace(/^0+/, '');

  // 1. Exact card code & ID (e.g. 01001, 1001, C1)
  if (normCode) {
    ordered.push(normCode);
    const noZero = normCode.replace(/^0+/, '');
    if (noZero) ordered.push(noZero);
  }
  if (normId) ordered.push(normId);

  // 2. Exact "001 - Aragorn" / "002 - Theodred" style (3-digit number + card name)
  if (numSuffix && normBase) {
    ordered.push(`${numSuffix}${normBase}`);
    if (numNoZero) ordered.push(`${numNoZero}${normBase}`);
  }
  if (numSuffix && normName && normName !== normBase) {
    ordered.push(`${numSuffix}${normName}`);
  }

  // 3. Set-folder qualified matches (disambiguates multiple versions of Aragorn/Gandalf across packs)
  if (normSet) {
    if (normName) ordered.push(`set::${normSet}::${normName}`);
    if (normBase) ordered.push(`set::${normSet}::${normBase}`);
    if (numSuffix) ordered.push(`set::${normSet}::${numSuffix}`);
  }

  // 4. Full card name & baseName (e.g. "Aragorn (Core)" -> "aragorncore", "Théodred" -> "theodred")
  if (normName) ordered.push(normName);
  if (normBase) ordered.push(normBase);

  // 5. Quest subtitle matching (e.g. "A Chosen Path — Beorn's Path" -> "beornspath")
  if (card.name.includes('—')) {
    const parts = card.name.split('—').map((p) => normalizeKey(p));
    for (const p of parts) {
      if (p) {
        if (numSuffix) ordered.push(`${numSuffix}${p}`);
        ordered.push(p);
      }
    }
  }

  // 6. Core Set numeric-only fallback (e.g. "001.jpg" -> 01001)
  if (card.code?.startsWith('01') && numSuffix) {
    ordered.push(`corenum::${numSuffix}`);
  }

  for (const key of ordered) {
    if (key && scanMap[key]) {
      return scanMap[key];
    }
  }
  return undefined;
}

function stripCopyMarkers(name: string): string {
  return name
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\s*\[\d+\]\s*$/, '')
    .replace(/\s+x\d+\s*$/i, '')
    .trim();
}

export function buildScanMapFromFiles(
  files: FileList | File[],
  existingMap: Record<string, string> = {}
): { scanMap: Record<string, string>; imageCount: number } {
  const nextMap = { ...existingMap };
  let imageCount = 0;
  const imageRegex = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;

  const setIfAllowed = (key: string, url: string, preferOverwrite: boolean) => {
    if (!key) return;
    if (preferOverwrite || !nextMap[key]) {
      nextMap[key] = url;
    }
  };

  Array.from(files).forEach((file) => {
    if (!imageRegex.test(file.name)) return;
    imageCount += 1;
    const blobUrl = URL.createObjectURL(file);
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const folderSegments = relPath
      ? relPath.split('/').slice(0, -1).filter(Boolean)
      : [];
    const isCoreFolder = folderSegments.some((seg) =>
      /\b(core|base|01)\b/i.test(seg.replace(/[_-]+/g, ' '))
    );

    // Normalize parent folder names (both raw and without leading numeric order like "01 - Core Set")
    const normalizedFolders = new Set<string>();
    for (const seg of folderSegments) {
      const rawNorm = normalizeKey(seg);
      if (rawNorm) normalizedFolders.add(rawNorm);
      const strippedLead = seg.replace(/^\d{1,3}[\s._-]+/, '').trim();
      const strippedNorm = normalizeKey(strippedLead);
      if (strippedNorm) normalizedFolders.add(strippedNorm);
    }

    const stem = stripCopyMarkers(stripExtension(file.name).trim());
    const normStem = normalizeKey(stem);
    if (normStem) {
      setIfAllowed(normStem, blobUrl, isCoreFolder);
    }

    // Index stem without parenthetical suffix e.g. "Aragorn (Core)" -> "aragorn"
    const withoutParens = stem.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    if (withoutParens && withoutParens !== stem) {
      setIfAllowed(normalizeKey(withoutParens), blobUrl, isCoreFolder);
    }

    // Match "001 - Aragorn", "002 - Theodred", "1 - Aragorn", "01001 - Aragorn", "119b - Flies and Spiders"
    const numberedWithName = stem.match(
      /^(\d{1,6}(?:[_-]\d{1,3})?[a-z]?)(?:\s*[-–—_.:]+\s*|\s+)(.+)$/i
    );
    if (numberedWithName) {
      const rawNum = numberedWithName[1];
      const trailingRaw = stripCopyMarkers(numberedWithName[2].trim());
      const normNum = normalizeKey(rawNum);
      const normTrailing = normalizeKey(trailingRaw);
      const trailingNoParens = normalizeKey(trailingRaw.replace(/\s*\([^)]*\)\s*/g, ' '));

      // Extract 3-digit padded number (e.g. "1" -> "001", "01" -> "001", "001" -> "001", "121a" -> "121a")
      const digitPartMatch = normNum.match(/^(\d+)([a-z]?)$/i);
      const padded3 = digitPartMatch
        ? digitPartMatch[1].padStart(3, '0') + (digitPartMatch[2] || '')
        : normNum;
      const noLeadZeroNum = normNum.replace(/^0+/, '');

      // Exact combined keys: "001aragorn", "1aragorn", "002theodred"
      if (normTrailing) {
        setIfAllowed(`${padded3}${normTrailing}`, blobUrl, isCoreFolder);
        if (noLeadZeroNum) setIfAllowed(`${noLeadZeroNum}${normTrailing}`, blobUrl, isCoreFolder);
        // Bare card name fallback: "aragorn", "theodred"
        setIfAllowed(normTrailing, blobUrl, isCoreFolder);
      }
      if (trailingNoParens && trailingNoParens !== normTrailing) {
        setIfAllowed(`${padded3}${trailingNoParens}`, blobUrl, isCoreFolder);
        setIfAllowed(trailingNoParens, blobUrl, isCoreFolder);
      }

      // If 5-digit full card code like "01001 - Aragorn"
      if (digitPartMatch && digitPartMatch[1].length >= 4) {
        setIfAllowed(normNum, blobUrl, true);
        if (noLeadZeroNum) setIfAllowed(noLeadZeroNum, blobUrl, true);
      }

      // Folder-qualified keys for exact set disambiguation
      for (const fNorm of normalizedFolders) {
        if (normTrailing) nextMap[`set::${fNorm}::${normTrailing}`] = blobUrl;
        if (trailingNoParens) nextMap[`set::${fNorm}::${trailingNoParens}`] = blobUrl;
        if (padded3) nextMap[`set::${fNorm}::${padded3}`] = blobUrl;
      }

      if (isCoreFolder || folderSegments.length <= 1) {
        setIfAllowed(`corenum::${padded3}`, blobUrl, isCoreFolder);
      }
    }

    // Purely numeric filename like "001.jpg", "01001.png", "119b.jpg"
    const pureNum = stem.match(/^(\d{1,6}(?:[_-]\d{1,3})?[a-z]?)$/i);
    if (pureNum) {
      const clean = normalizeKey(pureNum[1]);
      const dm = clean.match(/^(\d+)([a-z]?)$/i);
      const padded3 = dm ? dm[1].padStart(3, '0') + (dm[2] || '') : clean;
      if (dm && dm[1].length >= 4) {
        nextMap[clean] = blobUrl;
        const noZero = clean.replace(/^0+/, '');
        if (noZero) nextMap[noZero] = blobUrl;
      } else {
        for (const fNorm of normalizedFolders) {
          nextMap[`set::${fNorm}::${padded3}`] = blobUrl;
        }
        setIfAllowed(`corenum::${padded3}`, blobUrl, isCoreFolder);
      }
    }

    // Alphanumeric ID prefix like "C1", "C1 - Aragorn", "C1_Aragorn", "E15 - Forest Spider"
    const idPrefix = stem.match(/^([a-z]{1,3}\d{1,4}[a-z]?)(?:[^a-z0-9]|_|$)/i);
    if (idPrefix) {
      const cleanId = normalizeKey(idPrefix[1]);
      if (cleanId) {
        setIfAllowed(cleanId, blobUrl, isCoreFolder);
      }
      const trailing = stripCopyMarkers(
        stem.slice(idPrefix[1].length).replace(/^[\s._-]+/, '').trim()
      );
      if (trailing) {
        setIfAllowed(normalizeKey(trailing), blobUrl, isCoreFolder);
      }
    }

    // Folder-qualified bare filename (e.g. "Core Set/Aragorn.jpg")
    for (const fNorm of normalizedFolders) {
      if (normStem) nextMap[`set::${fNorm}::${normStem}`] = blobUrl;
      if (withoutParens && withoutParens !== stem) {
        nextMap[`set::${fNorm}::${normalizeKey(withoutParens)}`] = blobUrl;
      }
    }
  });

  return { scanMap: nextMap, imageCount };
}

function parseSphere(val: unknown): Sphere {
  const s = String(val ?? '').trim().toLowerCase();
  if (s.includes('lead') || s.includes('autor')) return 'Leadership';
  if (s.includes('tact') || s.includes('tatt')) return 'Tactics';
  if (s.includes('spir')) return 'Spirit';
  if (s.includes('lore') || s.includes('sapien') || s.includes('conosc')) return 'Lore';
  if (s.includes('bagg')) return 'Baggins';
  if (s.includes('fellow')) return 'Fellowship';
  if (s.includes('encount') || s.includes('incontr')) return 'Encounter';
  return 'Neutral';
}

function parseCardType(val: unknown): CardType {
  const s = String(val ?? '').trim().toLowerCase();
  if (s.includes('hero') || s.includes('eroe')) return 'Hero';
  if (s.includes('ally') || s.includes('alleat')) return 'Ally';
  if (s.includes('attach') || s.includes('aggreg')) return 'Attachment';
  if (s.includes('event')) return 'Event';
  if (s.includes('side')) return 'Side Quest';
  if (s.includes('treas') || s.includes('tesor')) return 'Treasure';
  if (s.includes('enem') || s.includes('nemic')) return 'Enemy';
  if (s.includes('locat') || s.includes('luog')) return 'Location';
  if (s.includes('treach') || s.includes('sventur') || s.includes('tradim')) return 'Treachery';
  if (s.includes('quest') || s.includes('mission') || s.includes('ricerc')) return 'Quest';
  return 'Ally';
}

function parseNumOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '' || val === '-') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function parseCost(val: unknown): number | 'X' | '-' | null {
  if (val === null || val === undefined || val === '') return null;
  const s = String(val).trim().toUpperCase();
  if (s === 'X') return 'X';
  if (s === '-') return '-';
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseList(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  if (typeof val === 'string') {
    return val
      .split(/[.,;|/]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function pickField(row: Record<string, unknown>, aliases: string[]): unknown {
  const keys = Object.keys(row);
  for (const alias of aliases) {
    const normAlias = normalizeKey(alias);
    const match = keys.find((k) => normalizeKey(k) === normAlias);
    if (match !== undefined && row[match] !== undefined && row[match] !== '') {
      return row[match];
    }
  }
  return undefined;
}

export function normalizeRawCardRecord(
  row: Record<string, unknown>,
  fallbackIndex: number
): CardDefinition | null {
  const nameRaw = pickField(row, ['name', 'nome', 'title', 'titolo', 'card', 'carta']);
  if (!nameRaw) return null;
  const name = String(nameRaw).trim();
  const baseNameRaw = pickField(row, ['baseName', 'base_name', 'nomebase']);
  const baseName = baseNameRaw
    ? String(baseNameRaw).trim()
    : name.replace(/\s*\([^)]*\)\s*$/, '').trim();

  const codeRaw = pickField(row, ['code', 'codice', 'cardcode', 'number', 'numero']);
  const idRaw = pickField(row, ['id', 'cardid']);
  const code = codeRaw
    ? String(codeRaw).trim()
    : idRaw
    ? String(idRaw).trim()
    : `IMP-${String(fallbackIndex + 1).padStart(4, '0')}`;
  const id = idRaw ? String(idRaw).trim() : code;

  const type = parseCardType(pickField(row, ['type', 'tipo', 'cardtype']));
  const sphereRaw = pickField(row, ['sphere', 'sfera', 'faction']);
  const sphere =
    type === 'Enemy' || type === 'Location' || type === 'Treachery' || type === 'Quest'
      ? 'Encounter'
      : parseSphere(sphereRaw);

  const threatVal = parseNumOrNull(
    pickField(row, ['threatCost', 'threat_cost', 'threat', 'minaccia'])
  );
  const uniqueRaw = pickField(row, ['unique', 'unico', 'unica']);
  const unique =
    typeof uniqueRaw === 'boolean'
      ? uniqueRaw
      : typeof uniqueRaw === 'string'
      ? ['true', 'yes', 'si', 'sì', '1', 'x', 'unique'].includes(uniqueRaw.trim().toLowerCase())
      : type === 'Hero';

  const text = String(pickField(row, ['text', 'testo', 'rules', 'ability']) ?? '').trim();
  const shadowText = String(
    pickField(row, ['shadowText', 'shadow_text', 'shadow', 'testoombra', 'ombra']) ?? ''
  ).trim();
  const traits = parseList(pickField(row, ['traits', 'tratti', 'trait']));
  let keywords = parseList(pickField(row, ['keywords', 'parolechiave', 'keyword']));
  if (keywords.length === 0 && text) {
    const detected: string[] = [];
    if (/\bSentinel\b/i.test(text)) detected.push('Sentinel');
    if (/\bRanged\b/i.test(text)) detected.push('Ranged');
    if (/\bRestricted\b/i.test(text)) detected.push('Restricted');
    if (/\bSurge\b/i.test(text)) detected.push('Surge');
    if (/\bGuarded\b/i.test(text)) detected.push('Guarded');
    const doomedM = text.match(/\bDoomed\s+\d+\b/i);
    if (doomedM) detected.push(doomedM[0]);
    const secrecyM = text.match(/\bSecrecy\s+\d+\b/i);
    if (secrecyM) detected.push(secrecyM[0]);
    const victoryM = text.match(/\bVictory\s+\d+\b/i);
    if (victoryM) detected.push(victoryM[0]);
    keywords = detected;
  }
  const set = String(pickField(row, ['set', 'pack', 'expansion', 'espansione']) ?? 'Imported').trim();
  const cycle = String(pickField(row, ['cycle', 'ciclo']) ?? set).trim();
  const ownedRaw = pickField(row, ['owned', 'posseduto']);
  const ownedCount = parseNumOrNull(pickField(row, ['ownedCount', 'owned_count', 'quantity', 'qty'])) ?? 3;
  const rawImg = pickField(row, ['imageUrl', 'image_url', 'imagesrc']);
  const imageUrl =
    typeof rawImg === 'string' && rawImg.trim().startsWith('https://')
      ? rawImg.trim()
      : undefined;

  return {
    code,
    id,
    name,
    baseName,
    sphere,
    type,
    cost: parseCost(pickField(row, ['cost', 'costo'])),
    threatCost: type === 'Hero' ? threatVal : null,
    threat: type === 'Enemy' || type === 'Location' ? threatVal : null,
    willpower: parseNumOrNull(pickField(row, ['willpower', 'volonta', 'wp'])),
    attack: parseNumOrNull(pickField(row, ['attack', 'attacco', 'atk'])),
    defense: parseNumOrNull(pickField(row, ['defense', 'difesa', 'def'])),
    hitPoints: parseNumOrNull(pickField(row, ['hitPoints', 'hit_points', 'hp', 'puntiferita', 'ferite'])),
    engagementCost: parseNumOrNull(pickField(row, ['engagementCost', 'engagement', 'ingaggio'])),
    questPoints: parseNumOrNull(pickField(row, ['questPoints', 'quest_points', 'puntiricerca', 'qp'])),
    victoryPoints: parseNumOrNull(pickField(row, ['victoryPoints', 'victory', 'vittoria'])),
    traits,
    keywords,
    unique,
    text,
    shadowText: shadowText || undefined,
    faqNotes: String(pickField(row, ['faqNotes', 'faq', 'notes']) ?? '').trim() || undefined,
    set,
    cycle,
    owned: ownedRaw === undefined ? true : Boolean(ownedRaw),
    ownedCount,
    scripted: SCRIPTED_CORE_CODES.has(code),
    imageUrl,
  };
}

export async function parseImportedCardFile(file: File): Promise<CardDefinition[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.json')) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.cards)
      ? parsed.cards
      : [];
    return list
      .map((row: Record<string, unknown>, idx: number) => normalizeRawCardRecord(row, idx))
      .filter((c: CardDefinition | null): c is CardDefinition => c !== null);
  }

  // Excel (.xlsx / .xls / .csv) via SheetJS
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];
  const sheet = workbook.Sheets[firstSheet];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  return rows
    .map((row, idx) => normalizeRawCardRecord(row, idx))
    .filter((c): c is CardDefinition => c !== null);
}

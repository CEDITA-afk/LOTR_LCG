import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { attachMultiplayerRooms } from './serverRooms';
import type { LoadedScenario } from './src/engine/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Strict allowlisted remote origins (prevents SSRF & untrusted image URLs)
const RINGSDB_CARDS_URL = 'https://ringsdb.com/api/public/cards/';
const HALLOFBEORN_SCENARIOS_URL = 'https://hallofbeorn.com/LotR/Scenarios/';
const HALLOFBEORN_ORIGIN = 'https://hallofbeorn.com';

const ALLOWED_IMAGE_PREFIXES = [
  'https://ringsdb.com/',
  'https://s3.amazonaws.com/hallofbeorn-resources/',
  'https://hallofbeorn-resources.s3.amazonaws.com/',
  'https://hallofbeorn.com/',
];

function sanitizeImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let url = raw.trim();
  if (!url) return undefined;
  if (url.startsWith('/bundles/')) {
    url = `https://ringsdb.com${url}`;
  } else if (url.startsWith('/Images/')) {
    url = `https://hallofbeorn.com${url}`;
  }
  if (!ALLOWED_IMAGE_PREFIXES.some((prefix) => url.startsWith(prefix))) {
    return undefined;
  }
  return url;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripHtml(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return decodeHtmlEntities(
    raw
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseIntOrNull(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed || trimmed === '-' || trimmed.toUpperCase() === 'X') return null;
    const n = parseInt(trimmed, 10);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function normalizeLookup(str: string): string {
  return decodeHtmlEntities(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// ============================================================
// IN-MEMORY CACHES (TTL 30 minutes)
// ============================================================
const CACHE_TTL_MS = 30 * 60 * 1000;

interface CacheEntry<T> {
  ts: number;
  data: T;
}

let ringsDbCache: CacheEntry<unknown[]> | null = null;
let scenariosIndexCache: CacheEntry<ScenarioSummary[]> | null = null;
const encounterSetCache = new Map<string, CacheEntry<HoBCardRaw[]>>();
const scenarioDetailCache = new Map<string, CacheEntry<LoadedScenarioPayload>>();

export interface ScenarioSummary {
  slug: string;
  title: string;
  group: string;
  difficulty: string | null;
  isCampaign: boolean;
  isCoreScripted: boolean;
  scriptTier: 'bespoke' | 'compiled';
}

const BESPOKE_SCENARIO_SLUGS = new Set([
  'Passage-Through-Mirkwood',
  'Journey-Along-the-Anduin',
  'Escape-from-Dol-Guldur',
  'The-Hunt-for-Gollum',
  'Conflict-at-the-Carrock',
  'A-Journey-to-Rhosgobel',
  'The-Hills-of-Emyn-Muil',
  'The-Dead-Marshes',
  'Return-to-Mirkwood',
  'Into-the-Pit',
  'The-Seventh-Level',
  'Flight-from-Moria',
  'The-Redhorn-Gate',
  'Road-to-Rivendell',
  'The-Watcher-in-the-Water',
  'The-Massing-at-Osgiliath',
]);

interface HoBCardRaw {
  Title: string;
  Slug: string;
  IsUnique?: boolean;
  CardType: string;
  Sphere?: string | null;
  Front?: {
    Subtitle?: string | null;
    ImagePath?: string | null;
    Stats?: Record<string, string | null>;
    Traits?: string[];
    Keywords?: string[];
    Text?: string[];
    Shadow?: string | null;
  };
  Back?: {
    ImagePath?: string | null;
    Stats?: Record<string, string | null>;
    Text?: string[];
    Shadow?: string | null;
  } | null;
  CardSet?: string;
  EncounterInfo?: {
    EncounterSet?: string;
    EasyModeQuantity?: number;
    StageNumber?: number | null;
    StageLetter?: string | null;
  };
  Number?: number;
  Quantity?: number;
  RingsDbCardId?: string | null;
}

interface NormalizedCardPayload {
  code: string;
  id: string;
  name: string;
  baseName: string;
  sphere: string;
  type: string;
  cost: number | 'X' | '-' | null;
  threatCost: number | null;
  willpower: number | null;
  attack: number | null;
  defense: number | null;
  hitPoints: number | null;
  threat?: number | null;
  engagementCost?: number | null;
  questPoints?: number | null;
  victoryPoints?: number | null;
  traits: string[];
  keywords: string[];
  unique: boolean;
  text: string;
  shadowText?: string;
  set: string;
  cycle?: string;
  imageUrl?: string;
  stageNumber?: number;
  stageLetter?: string;
  setupText?: string;
}

interface LoadedScenarioPayload {
  slug: string;
  title: string;
  group: string;
  difficulty: string | null;
  mode: 'normal' | 'easy' | 'nightmare';
  encounterSets: string[];
  quests: NormalizedCardPayload[];
  encounterCards: { card: NormalizedCardPayload; count: number }[];
  totalEncounterCount: number;
  sourceUrl: string;
}

// ============================================================
// RINGSDB FETCHER
// ============================================================
async function fetchRingsDbCards(): Promise<unknown[]> {
  if (ringsDbCache && Date.now() - ringsDbCache.ts < CACHE_TTL_MS) {
    return ringsDbCache.data;
  }

  const resp = await fetch(RINGSDB_CARDS_URL, {
    headers: { Accept: 'application/json', 'User-Agent': 'LOTR-LCG-Tabletop/1.0' },
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) {
    throw new Error(`RingsDB responded with HTTP ${resp.status}`);
  }
  const rawList = (await resp.json()) as Record<string, unknown>[];
  if (!Array.isArray(rawList)) {
    throw new Error('Unexpected RingsDB response payload');
  }

  const normalized = rawList
    .filter((row) => typeof row.code === 'string' && typeof row.name === 'string')
    .map((row) => {
      const typeName = String(row.type_name ?? 'Ally');
      const sphereName = String(row.sphere_name ?? 'Neutral');
      const rawCost = row.cost;
      let cost: number | 'X' | '-' | null = null;
      if (rawCost === 'X' || rawCost === 'x') cost = 'X';
      else if (rawCost === '-') cost = '-';
      else cost = parseIntOrNull(rawCost);

      const traits = String(row.traits ?? '')
        .split('.')
        .map((t) => t.trim())
        .filter(Boolean);

      const text = stripHtml(row.text);
      const imageUrl = sanitizeImageUrl(row.imagesrc);

      return {
        code: String(row.code),
        id: String(row.code),
        name: decodeHtmlEntities(String(row.name)),
        baseName: decodeHtmlEntities(String(row.name)),
        sphere: sphereName,
        type: typeName,
        cost,
        threatCost: parseIntOrNull(row.threat),
        willpower: parseIntOrNull(row.willpower),
        attack: parseIntOrNull(row.attack),
        defense: parseIntOrNull(row.defense),
        hitPoints: parseIntOrNull(row.health),
        traits,
        unique: Boolean(row.is_unique),
        text,
        set: decodeHtmlEntities(String(row.pack_name ?? 'RingsDB')),
        cycle: decodeHtmlEntities(String(row.pack_code ?? '')),
        imageUrl,
        source: 'ringsdb',
      };
    });

  ringsDbCache = { ts: Date.now(), data: normalized };
  return normalized;
}

// ============================================================
// HALL OF BEORN SCENARIOS INDEX FETCHER
// ============================================================
async function fetchHallOfBeornScenariosIndex(): Promise<ScenarioSummary[]> {
  if (scenariosIndexCache && Date.now() - scenariosIndexCache.ts < CACHE_TTL_MS) {
    return scenariosIndexCache.data;
  }

  const resp = await fetch(HALLOFBEORN_SCENARIOS_URL, {
    headers: { Accept: 'text/html', 'User-Agent': 'LOTR-LCG-Tabletop/1.0' },
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) {
    throw new Error(`Hall of Beorn Scenarios responded with HTTP ${resp.status}`);
  }
  const html = await resp.text();

  const tokenRegex =
    /<h3>([^<]+)<\/h3>|href="\/LotR\/Scenarios\/([^"]+)">([^<]+)<\/a>(?:[\s\S]{0,380}?text-align:left;'>([^<]+)<\/span>)?/g;

  const scenarios: ScenarioSummary[] = [];
  const seenSlugs = new Set<string>();
  let currentGroup = 'Core Set';

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(html)) !== null) {
    if (match[1]) {
      const heading = decodeHtmlEntities(match[1]).trim();
      if (heading && heading !== 'Resources' && heading !== 'Community Content') {
        currentGroup = heading;
      }
      continue;
    }
    const rawSlug = decodeHtmlEntities(match[2] ?? '').trim();
    const title = decodeHtmlEntities(match[3] ?? '').trim();
    const diff = match[4] ? decodeHtmlEntities(match[4]).trim() : null;

    if (!rawSlug || !title || seenSlugs.has(rawSlug)) continue;
    seenSlugs.add(rawSlug);

    const isBespoke = BESPOKE_SCENARIO_SLUGS.has(rawSlug);
    scenarios.push({
      slug: rawSlug,
      title,
      group: currentGroup,
      difficulty: diff || null,
      isCampaign: rawSlug.endsWith('-Campaign') || title.includes('(Campaign)'),
      isCoreScripted: isBespoke,
      scriptTier: isBespoke ? 'bespoke' : 'compiled',
    });
  }

  scenariosIndexCache = { ts: Date.now(), data: scenarios };
  return scenarios;
}

// ============================================================
// HALL OF BEORN FAST SEARCH PARSER (CACHED, ~1.5s vs 20s+ Export API)
// ============================================================
function stripHtmlPreservingIconAlt(raw: string): string {
  const withIcons = raw.replace(/<img[^>]*alt=['"]([^'"]+)['"][^>]*>/gi, '$1');
  return stripHtml(withIcons);
}

function parseHoBSearchHtml(html: string, defaultEncounterSet: string): HoBCardRaw[] {
  const blocks = html.split(/<div id="search-result-/).slice(1);
  const results: HoBCardRaw[] = [];

  for (const block of blocks) {
    const slugEnd = block.indexOf('"');
    if (slugEnd <= 0) continue;
    const slug = decodeHtmlEntities(block.slice(0, slugEnd)).trim();

    const titleMatch = block.match(/<a href="\/LotR\/Details\/[^"]+"[^>]*>([^<]+)<\/a>/i);
    if (!titleMatch) continue;
    const title = decodeHtmlEntities(titleMatch[1]).trim();

    const setMatch = block.match(/<span class="detail-label">([^<]+)<\/span>/i);
    const cardSet = setMatch ? decodeHtmlEntities(setMatch[1]).trim() : defaultEncounterSet;

    // Extract image paths (preferring full S3 card images from data-src)
    const imgMatches = [...block.matchAll(/data-src="([^"]+)"/gi)].map((m) => {
      const p = m[1].trim();
      if (p.startsWith('/Images/Cards/')) {
        return `https://s3.amazonaws.com/hallofbeorn-resources${p}`;
      }
      return p;
    });
    const thumbMatches = [...block.matchAll(/data-thumb-src="([^"]+)"/gi)].map((m) => m[1].trim());
    const frontImage = imgMatches[0] || thumbMatches[0] || null;
    const backImage = imgMatches[1] || thumbMatches[1] || null;

    // Parse stats (including Willpower for Objective-Allies!)
    const willpowerMatch = block.match(
      /<span class="stat-text">([^<]+)<\/span>\s*<img[^>]*title="Willpower"/i
    );
    const threatMatch = block.match(
      /<span class="stat-text">([^<]+)<\/span>\s*<img[^>]*title="Threat"/i
    );
    const attackMatch = block.match(
      /<span class="stat-text">([^<]+)<\/span>\s*<img[^>]*title="Attack"/i
    );
    const defenseMatch = block.match(
      /<span class="stat-text">([^<]+)<\/span>\s*<img[^>]*title="Defense"/i
    );
    const hpMatch = block.match(
      /<span class="stat-text">([^<]+)<\/span>\s*<img[^>]*title="Hit Points"/i
    );
    const costMatches = [...block.matchAll(/<span class="threat-cost">([^<]+)<\/span>/gi)].map(
      (m) => m[1].trim()
    );

    const traits = [...block.matchAll(/<span class="trait[^"]*">([^<]+)<\/span>/gi)]
      .map((m) => decodeHtmlEntities(m[1]).trim())
      .filter(Boolean);

    const keywords = [
      ...block.matchAll(/href='\/LotR\/Search\?Keyword=[^']+'[^>]*>([^<]+)<\/a>/gi),
    ]
      .map((m) => decodeHtmlEntities(m[1]).trim())
      .filter(Boolean);

    const victoryMatch = block.match(/<span class='victory-span'>Victory\s+(\d+)<\/span>/i);

    const shadowMatch = block.match(/<p class='shadow-text'>([\s\S]*?)<\/p>/i);
    const shadow = shadowMatch ? stripHtmlPreservingIconAlt(shadowMatch[1]) : null;

    const isQuest = block.includes('orientation-horizontal') || block.includes('back-side');

    let frontTextList: string[] = [];
    let backTextList: string[] = [];
    let stageNumber: number | null = null;

    if (isQuest) {
      const stageMatch = block.match(
        /<span class="fw-bold">(\d+)\s*<\/span>\s*<span class="fw-bold fs-11px">A<\/span>/i
      );
      if (stageMatch) stageNumber = parseInt(stageMatch[1], 10);

      const backIdx = block.indexOf('back-side');
      const frontPart = backIdx > 0 ? block.slice(0, backIdx) : block;
      const backPart = backIdx > 0 ? block.slice(backIdx) : '';

      frontTextList = [...frontPart.matchAll(/<p class='main-text'>([\s\S]*?)<\/p>/gi)]
        .map((m) => stripHtmlPreservingIconAlt(m[1]))
        .filter(Boolean);
      backTextList = [...backPart.matchAll(/<p class='main-text'>([\s\S]*?)<\/p>/gi)]
        .map((m) => stripHtmlPreservingIconAlt(m[1]))
        .filter(Boolean);
    } else {
      frontTextList = [...block.matchAll(/<p class='main-text'>([\s\S]*?)<\/p>/gi)]
        .map((m) => stripHtmlPreservingIconAlt(m[1]))
        .filter(Boolean);
    }

    const joinedFrontText = frontTextList.join(' ');
    const isObjectiveAlly =
      !isQuest &&
      Boolean(willpowerMatch || (hpMatch && !threatMatch && costMatches.length === 0)) &&
      (/gains control of .* as an ally|joins the first player as an ally|takes control of .* as an ally|control of .* as an ally|damage from undefended attacks .* dealt to/i.test(
        joinedFrontText
      ) ||
        traits.some((t) => /^ally\.?$/i.test(t)));

    const isObjectiveItem =
      !isQuest &&
      !isObjectiveAlly &&
      !attackMatch &&
      !threatMatch &&
      (keywords.some((k) => /^guarded/i.test(k)) ||
        /claim this objective|claim\s+[A-Z]|guarded\b|attach\s+.*to\s+(?:a|any)\s+hero.*if detached/i.test(
          joinedFrontText
        ) ||
        traits.some((t) => /^(?:clue|objective|tools|gollum|artifact|light)\.?$/i.test(t)));

    const isEnemy = !isQuest && !isObjectiveAlly && Boolean(attackMatch && hpMatch);
    const isLocation = !isQuest && !isEnemy && !isObjectiveAlly && Boolean(threatMatch && costMatches.length > 0);
    const cardType = isQuest
      ? 'Quest'
      : isObjectiveAlly
      ? 'Objective_Ally'
      : isObjectiveItem
      ? 'Objective'
      : isEnemy
      ? 'Enemy'
      : isLocation
      ? 'Location'
      : 'Treachery';

    const frontStats: Record<string, string | null> = {
      Willpower: willpowerMatch ? willpowerMatch[1].trim() : null,
      Threat: threatMatch ? threatMatch[1].trim() : null,
      Attack: attackMatch ? attackMatch[1].trim() : null,
      Defense: defenseMatch ? defenseMatch[1].trim() : null,
      HitPoints: hpMatch ? hpMatch[1].trim() : null,
      EngagementCost: isEnemy && costMatches[0] ? costMatches[0] : null,
      QuestPoints: isLocation && costMatches[0] ? costMatches[0] : null,
      VictoryPoints: victoryMatch ? victoryMatch[1] : null,
      StageNumber: stageNumber ? String(stageNumber) : null,
    };

    const backStats: Record<string, string | null> = {
      StageNumber: stageNumber ? `${stageNumber}B` : null,
      QuestPoints: isQuest && costMatches[0] ? costMatches[0] : null,
    };

    const isUnique = block.includes('unique-small.png') || block.includes('title="Unique"');

    results.push({
      Title: title,
      Slug: slug,
      IsUnique: isUnique,
      CardType: cardType,
      CardSet: cardSet,
      Front: {
        ImagePath: frontImage,
        Stats: frontStats,
        Traits: traits,
        Keywords: keywords,
        Text: frontTextList,
        Shadow: shadow,
      },
      Back: isQuest
        ? {
            ImagePath: backImage,
            Stats: backStats,
            Text: backTextList,
          }
        : null,
      EncounterInfo: {
        EncounterSet: defaultEncounterSet,
        StageNumber: stageNumber,
      },
    });
  }

  return results;
}

async function fetchHoBEncounterSet(encounterSetName: string): Promise<HoBCardRaw[]> {
  const key = encounterSetName.trim().toLowerCase();
  const cached = encounterSetCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const url = `${HALLOFBEORN_ORIGIN}/LotR/Search?EncounterSet=${encodeURIComponent(
    encounterSetName
  )}`;
  const resp = await fetch(url, {
    headers: { Accept: 'text/html', 'User-Agent': 'LOTR-LCG-Tabletop/1.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) return [];
  const html = await resp.text();
  const list = parseHoBSearchHtml(html, encounterSetName);
  encounterSetCache.set(key, { ts: Date.now(), data: list });
  return list;
}

async function fetchHoBCardByQuery(title: string): Promise<HoBCardRaw[]> {
  const url = `${HALLOFBEORN_ORIGIN}/LotR/Search?Query=${encodeURIComponent(title)}`;
  const resp = await fetch(url, {
    headers: { Accept: 'text/html', 'User-Agent': 'LOTR-LCG-Tabletop/1.0' },
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) return [];
  const html = await resp.text();
  return parseHoBSearchHtml(html, 'Scenario');
}

function mapHoBCardToDefinition(
  raw: HoBCardRaw,
  fallbackStageNum?: number
): NormalizedCardPayload {
  const rawType = raw.CardType || 'Enemy';
  let type = 'Enemy';
  if (rawType === 'Quest') type = 'Quest';
  else if (rawType === 'Location' || rawType === 'Objective_Location') type = 'Location';
  else if (rawType === 'Treachery') type = 'Treachery';
  else if (rawType === 'Enemy') type = 'Enemy';
  else if (rawType === 'Objective' || rawType === 'Objective_Ally') {
    type = 'Objective';
  } else if (rawType === 'Side_Quest' || rawType === 'Encounter_Side_Quest') {
    type = 'Side Quest';
  }

  const frontStats = raw.Front?.Stats ?? {};
  const backStats = raw.Back?.Stats ?? {};

  const frontText = (raw.Front?.Text ?? []).map((t) => stripHtml(t)).filter(Boolean).join('\n');
  const backText = (raw.Back?.Text ?? []).map((t) => stripHtml(t)).filter(Boolean).join('\n');
  const combinedText = type === 'Quest' ? backText || frontText : frontText;

  const traits = (raw.Front?.Traits ?? [])
    .map((t) => decodeHtmlEntities(t).replace(/\.$/, '').trim())
    .filter(Boolean);
  const keywords = (raw.Front?.Keywords ?? [])
    .map((k) => decodeHtmlEntities(k).replace(/\.$/, '').trim())
    .filter(Boolean);

  // Extract Victory X from keywords or text
  let victoryPoints: number | null = parseIntOrNull(frontStats.VictoryPoints);
  if (victoryPoints === null) {
    const vMatch = `${keywords.join(' ')} ${combinedText}`.match(/Victory\s+(\d+)/i);
    if (vMatch) victoryPoints = parseInt(vMatch[1], 10);
  }

  const stageNum =
    raw.EncounterInfo?.StageNumber ??
    parseIntOrNull(frontStats.StageNumber) ??
    fallbackStageNum ??
    undefined;
  const stageLetter =
    type === 'Quest'
      ? backStats.StageNumber || (stageNum ? `${stageNum}B` : '1B')
      : undefined;

  const questPoints =
    type === 'Quest'
      ? parseIntOrNull(backStats.QuestPoints) ?? parseIntOrNull(frontStats.QuestPoints) ?? 0
      : parseIntOrNull(frontStats.QuestPoints);

  // Prefer Back image for Quest B-side if available, else Front image
  const imageUrl = sanitizeImageUrl(
    type === 'Quest' ? raw.Back?.ImagePath || raw.Front?.ImagePath : raw.Front?.ImagePath
  );

  const code = raw.RingsDbCardId ? String(raw.RingsDbCardId) : `hob-${raw.Slug}`;

  return {
    code,
    id: raw.Slug,
    name: decodeHtmlEntities(raw.Title),
    baseName: decodeHtmlEntities(raw.Title),
    sphere: 'Encounter',
    type,
    cost: null,
    threatCost: null,
    willpower: parseIntOrNull(frontStats.Willpower),
    attack: parseIntOrNull(frontStats.Attack),
    defense: parseIntOrNull(frontStats.Defense),
    hitPoints: parseIntOrNull(frontStats.HitPoints),
    threat: parseIntOrNull(frontStats.Threat),
    engagementCost: parseIntOrNull(frontStats.EngagementCost),
    questPoints,
    victoryPoints,
    traits,
    keywords,
    unique: Boolean(raw.IsUnique),
    text: combinedText,
    shadowText: raw.Front?.Shadow ? stripHtml(raw.Front.Shadow) : undefined,
    setupText: type === 'Quest' && frontText ? frontText : undefined,
    set: decodeHtmlEntities(raw.EncounterInfo?.EncounterSet || raw.CardSet || 'Encounter'),
    cycle: decodeHtmlEntities(raw.CardSet || 'Hall of Beorn'),
    imageUrl,
    stageNumber: stageNum,
    stageLetter,
  };
}

// ============================================================
// HALL OF BEORN SCENARIO DETAIL FETCHER
// ============================================================
async function fetchHallOfBeornScenarioDetail(
  slug: string,
  mode: 'normal' | 'easy' | 'nightmare'
): Promise<LoadedScenarioPayload> {
  const cacheKey = `${slug}::${mode}`;
  const cached = scenarioDetailCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  // Verify slug against index allowlist (prevents SSRF / path injection)
  const index = await fetchHallOfBeornScenariosIndex();
  const meta = index.find((s) => s.slug === slug);
  if (!meta) {
    throw new Error(`Unknown scenario slug: ${slug}`);
  }

  const scenarioUrl = `${HALLOFBEORN_ORIGIN}/LotR/Scenarios/${encodeURIComponent(meta.slug)}`;
  const resp = await fetch(scenarioUrl, {
    headers: { Accept: 'text/html', 'User-Agent': 'LOTR-LCG-Tabletop/1.0' },
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) {
    throw new Error(`Hall of Beorn scenario page responded with HTTP ${resp.status}`);
  }
  const html = await resp.text();

  // Parse headings (<h3>...</h3>) and card rows sequentially so we know which section each card belongs to
  const combinedRegex =
    /<h3[^>]*>([\s\S]*?)<\/h3>|<a title="([^"]+)" href="\/LotR\/Details\/([^"]+)"><span[^>]*>([^<]+)<\/span><\/a>\s*<span[^>]*>([^<]+)<\/span>\s*<span[^>]*>([^<]+)<\/span>\s*<span[^>]*>([^<]+)<\/span>/g;

  let currentSection = '';
  const questRows: { title: string; slug: string; label: string; count: number; stageNum: number }[] = [];
  const encounterRows: { title: string; slug: string; section: string; count: number }[] = [];
  const encounterSetNames = new Set<string>();

  let m: RegExpExecArray | null;
  while ((m = combinedRegex.exec(html)) !== null) {
    if (m[1]) {
      currentSection = stripHtml(m[1]).replace(/\s+/g, ' ').trim();
      continue;
    }

    const title = decodeHtmlEntities(m[2] ?? '').trim();
    const cardSlug = decodeHtmlEntities(m[3] ?? '').trim();
    const label = decodeHtmlEntities(m[4] ?? '').trim();
    const normalStr = (m[5] ?? '').trim();
    const easyStr = (m[6] ?? '').trim();
    const nightmareStr = (m[7] ?? '').trim();

    const chosenCountStr =
      mode === 'easy' ? easyStr : mode === 'nightmare' ? nightmareStr : normalStr;
    const count = parseInt(chosenCountStr, 10);
    if (!Number.isFinite(count) || count <= 0) continue;

    if (currentSection.toLowerCase().includes('quest card')) {
      const stageMatch = label.match(/^(\d+)\s*-/);
      const stageNum = stageMatch ? parseInt(stageMatch[1], 10) : questRows.length + 1;
      questRows.push({ title, slug: cardSlug, label, count, stageNum });
    } else if (
      currentSection &&
      currentSection !== 'Resources' &&
      currentSection !== 'Community Content'
    ) {
      if (mode !== 'nightmare' && currentSection.toLowerCase().includes('nightmare')) {
        continue;
      }
      encounterSetNames.add(currentSection);
      encounterRows.push({ title, slug: cardSlug, section: currentSection, count });
    }
  }

  // Also include the scenario title itself as an encounter set (most quests live in the scenario's own EncounterSet)
  const setsToFetch = new Set<string>(encounterSetNames);
  const cleanTitleSet = meta.title.replace(/\s*\(Campaign\)\s*$/i, '').trim();
  setsToFetch.add(cleanTitleSet);

  // Fetch all encounter sets in parallel (cached server-side!)
  const fetchedArrays = await Promise.all(
    Array.from(setsToFetch).map((setName) => fetchHoBEncounterSet(setName).catch(() => []))
  );

  const bySlug = new Map<string, HoBCardRaw>();
  const byNormTitle = new Map<string, HoBCardRaw>();
  for (const list of fetchedArrays) {
    for (const card of list) {
      if (card.Slug) bySlug.set(card.Slug.toLowerCase(), card);
      if (card.Title) {
        const key = normalizeLookup(card.Title);
        if (!byNormTitle.has(key)) byNormTitle.set(key, card);
      }
    }
  }

  // Fallback lookup for any missing quest cards (e.g. campaign-only quests)
  const missingQuestRows = questRows.filter(
    (q) => !bySlug.has(q.slug.toLowerCase()) && !byNormTitle.has(normalizeLookup(q.title))
  );
  if (missingQuestRows.length > 0 && missingQuestRows.length <= 6) {
    const extra = await Promise.all(
      missingQuestRows.map((q) => fetchHoBCardByQuery(q.title).catch(() => []))
    );
    for (const list of extra) {
      for (const card of list) {
        if (card.Slug) bySlug.set(card.Slug.toLowerCase(), card);
        if (card.Title) {
          const key = normalizeLookup(card.Title);
          if (!byNormTitle.has(key)) byNormTitle.set(key, card);
        }
      }
    }
  }

  // Build normalized Quest Cards in stage order
  const quests: NormalizedCardPayload[] = questRows
    .sort((a, b) => a.stageNum - b.stageNum)
    .map((qr) => {
      const raw =
        bySlug.get(qr.slug.toLowerCase()) ?? byNormTitle.get(normalizeLookup(qr.title));
      if (raw) {
        return mapHoBCardToDefinition(raw, qr.stageNum);
      }
      return {
        code: `hob-${qr.slug}`,
        id: qr.slug,
        name: qr.title,
        baseName: qr.title,
        sphere: 'Encounter',
        type: 'Quest',
        cost: null,
        threatCost: null,
        willpower: null,
        attack: null,
        defense: null,
        hitPoints: null,
        questPoints: 10,
        traits: [],
        keywords: [],
        unique: false,
        text: `Stage ${qr.stageNum}B — ${qr.title}`,
        set: cleanTitleSet,
        cycle: meta.group,
        stageNumber: qr.stageNum,
        stageLetter: `${qr.stageNum}B`,
      };
    });

  // Build normalized Encounter Deck entries
  const encounterCards: { card: NormalizedCardPayload; count: number }[] = [];
  for (const er of encounterRows) {
    const cleanName = er.title.replace(/\s*\((Enemy|Location|Treachery|Objective)\)\s*$/i, '').trim();
    const raw =
      bySlug.get(er.slug.toLowerCase()) ??
      byNormTitle.get(normalizeLookup(er.title)) ??
      byNormTitle.get(normalizeLookup(cleanName));

    if (raw) {
      encounterCards.push({ card: mapHoBCardToDefinition(raw), count: er.count });
    } else {
      encounterCards.push({
        count: er.count,
        card: {
          code: `hob-${er.slug}`,
          id: er.slug,
          name: cleanName,
          baseName: cleanName,
          sphere: 'Encounter',
          type: er.title.includes('(Location)')
            ? 'Location'
            : er.title.includes('(Treachery)')
            ? 'Treachery'
            : 'Enemy',
          cost: null,
          threatCost: null,
          willpower: null,
          attack: 2,
          defense: 1,
          hitPoints: 3,
          threat: 2,
          engagementCost: 25,
          questPoints: 3,
          traits: [],
          keywords: [],
          unique: false,
          text: '',
          set: er.section,
          cycle: meta.group,
        },
      });
    }
  }

  const totalEncounterCount = encounterCards.reduce((sum, e) => sum + e.count, 0);

  const payload: LoadedScenarioPayload = {
    slug: meta.slug,
    title: meta.title,
    group: meta.group,
    difficulty: meta.difficulty,
    mode,
    encounterSets: Array.from(encounterSetNames),
    quests,
    encounterCards,
    totalEncounterCount,
    sourceUrl: scenarioUrl,
  };

  scenarioDetailCache.set(cacheKey, { ts: Date.now(), data: payload });
  return payload;
}

// ============================================================
// EXPRESS SERVER + VITE MIDDLEWARE
// ============================================================
async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // 1. All Player Cards from RingsDB API
  app.get('/api/ringsdb/cards', async (_req: Request, res: Response) => {
    try {
      const cards = await fetchRingsDbCards();
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json({ count: cards.length, source: 'ringsdb.com', cards });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load RingsDB cards';
      res.status(502).json({ error: msg });
    }
  });

  // 2. Complete Scenario Directory from Hall of Beorn
  app.get('/api/hallofbeorn/scenarios', async (_req: Request, res: Response) => {
    try {
      const scenarios = await fetchHallOfBeornScenariosIndex();
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json({ count: scenarios.length, source: 'hallofbeorn.com', scenarios });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load Hall of Beorn scenarios';
      res.status(502).json({ error: msg });
    }
  });

  // 3. Specific Scenario Quest + Encounter Deck from Hall of Beorn
  app.get('/api/hallofbeorn/scenario/:slug', async (req: Request, res: Response) => {
    try {
      const rawSlug = String(req.params.slug ?? '').trim();
      if (!rawSlug || rawSlug.length > 140 || rawSlug.includes('..') || rawSlug.includes('/')) {
        res.status(400).json({ error: 'Invalid scenario identifier' });
        return;
      }

      const rawMode = String(req.query.mode ?? 'normal').toLowerCase();
      const mode: 'normal' | 'easy' | 'nightmare' =
        rawMode === 'easy' || rawMode === 'nightmare' ? rawMode : 'normal';

      const scenario = await fetchHallOfBeornScenarioDetail(rawSlug, mode);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json(scenario);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load scenario details';
      const status = msg.startsWith('Unknown scenario') ? 404 : 502;
      res.status(status).json({ error: msg });
    }
  });

  const httpServer = http.createServer(app);

  // 4. Online Co-Op Multiplayer Rooms (REST + WebSocket /ws/rooms)
  attachMultiplayerRooms(app, httpServer, {
    fetchRingsDbCards,
    fetchScenarioDetail: (slug, mode) =>
      fetchHallOfBeornScenarioDetail(slug, mode) as unknown as Promise<LoadedScenario>,
    baseDir: __dirname,
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`LOTR LCG Tabletop server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

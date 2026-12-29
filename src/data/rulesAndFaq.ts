import { CardDefinition, Phase } from '../engine/types';

export const REFERENCE_PDF_URL = '/assets/aistudio/LoTR_LCG_Cards_and_FAQs_b19287c0.pdf';
export const RINGSGUIDE_RULES_URL = 'https://ringsguide.co.uk/rules';

export interface PhaseStepRule {
  label: string;
  detail: string;
  isActionWindow?: boolean;
  isGoldenWindow?: boolean;
}

export interface PhaseRule {
  number: number;
  phase: Exclude<Phase, 'Setup'>;
  shortTooltip: string;
  summary: string;
  steps: PhaseStepRule[];
  keyRules: string[];
}

export const PHASE_RULES: Record<Exclude<Phase, 'Setup'>, PhaseRule> = {
  Resource: {
    number: 1,
    phase: 'Resource',
    shortTooltip:
      'Add 1 resource to each Hero, draw 1 card per player, then open the Resource Action Window.',
    summary:
      'Each player simultaneously generates resources on their heroes and draws a card before any planning begins.',
    steps: [
      {
        label: '1.1 Collect Resources & Draw',
        detail:
          'Add 1 resource token to each Hero’s resource pool and draw 1 card from your player deck (simultaneously).',
      },
      {
        label: '1.2 Resource Action Window',
        detail:
          'Players may trigger Actions and play Action Events (turn order starting with First Player).',
        isActionWindow: true,
      },
    ],
    keyRules: [
      'Only Heroes (and special allies like Radagast) collect resources in Phase 1.',
      'Effects like Enchanted Stream prevent the normal Phase 1 draw, but do not stop "search and add to hand" effects.',
      'If your player deck is empty when you must draw, you simply fail to draw (unlike the Encounter Deck, player decks do not reshuffle automatically).',
    ],
  },
  Planning: {
    number: 2,
    phase: 'Planning',
    shortTooltip:
      'In turn order, play Allies and Attachments (strict Sphere Resource Match) plus any Actions.',
    summary:
      'Starting with the First Player, each player takes turns playing Allies and Attachments from hand and using Actions.',
    steps: [
      {
        label: '2.1 Play Allies & Attachments',
        detail:
          'Active player plays Allies and Attachments by paying matching Sphere resources. Planning passes clockwise until all players finish.',
      },
      {
        label: '2.2 Planning Action Window',
        detail:
          'Actions (e.g., Steward of Gondor, Sneak Attack, healing, card draw) may be played between card plays and at the end of Planning.',
        isActionWindow: true,
      },
    ],
    keyRules: [
      'Resource Match: You MUST control an alive, uncaptured Hero with a matching Sphere icon—even for Cost 0 cards. Neutral cards can be paid by any Hero.',
      'Uniqueness (✦): Only 1 copy of a Unique card may be in play across all players. A fallen Unique Hero in the discard pile does NOT block playing a Unique Ally of the same title (Fallen Heroes restriction applies only in Campaign Mode).',
      'Restricted Limit: Max 2 Restricted attachments per character; attaching a 3rd forces immediate discard of one (a detached Objective returns to Staging without re-triggering Guarded).',
    ],
  },
  Quest: {
    number: 3,
    phase: 'Quest',
    shortTooltip:
      'Commit characters (exhaust), reveal 1 Encounter card per player, use the Golden Action Window, then compare WP vs Threat.',
    summary:
      'Players exhaust characters to commit Willpower against the Staging Area’s Threat and newly revealed Encounter cards.',
    steps: [
      {
        label: '3.1 Commit Characters',
        detail:
          'In turn order, exhaust ready characters to commit them to the quest. Commit Responses (Théodred, Aragorn, Northern Tracker, Lórien Guide) resolve immediately.',
      },
      {
        label: '3.2 Pre-Staging Action Window',
        detail:
          'Play Actions or Quest Actions before Encounter cards are revealed (e.g., Denethor, Henamarth Riversong).',
        isActionWindow: true,
      },
      {
        label: '3.3 Staging',
        detail:
          'Reveal 1 Encounter card per player one at a time. Per card: Thalin damage → Doomed → When Revealed → Responses (Test of Will / Eleanor) → Surge.',
      },
      {
        label: '3.4 Golden Action Window (Pre-Resolution)',
        detail:
          'Crucial window AFTER all Encounter cards are revealed and BEFORE Willpower vs Threat is compared! Use Éowyn, Faramir, Sneak Attack, Radagast’s Cunning, Secret Paths, or Protector of Lórien here.',
        isActionWindow: true,
        isGoldenWindow: true,
      },
      {
        label: '3.5 Quest Resolution',
        detail:
          'Compare total committed Willpower vs total Staging Area Threat. Excess WP places Progress on the Active Location first, overflowing to the Quest Card. If Threat > WP, every player raises Threat by the difference.',
      },
      {
        label: '3.6 Post-Quest Action Window',
        detail: 'Play Actions before entering the Travel Phase.',
        isActionWindow: true,
      },
    ],
    keyRules: [
      'Active Location does NOT contribute Threat to the Staging Area.',
      'Readying a committed character (e.g., Aragorn) does NOT remove them from the quest, nor can they commit twice.',
      'Characters killed or removed from the quest during Staging no longer contribute Willpower.',
    ],
  },
  Travel: {
    number: 4,
    phase: 'Travel',
    shortTooltip:
      'Optionally travel to 1 Staging Area Location if no Active Location exists, paying any Travel: cost.',
    summary:
      'As a group, players may choose 1 Location in the Staging Area to become the Active Location, removing its Threat from Staging.',
    steps: [
      {
        label: '4.1 Optional Travel',
        detail:
          'If there is no Active Location, players may choose 1 Staging Area Location and pay its Travel: cost to make it the Active Location.',
      },
      {
        label: '4.2 Travel Action Window',
        detail:
          'Resolve Travel Responses (Strength of Will, Old Forest Road, Forest Gate) and play Actions before Encounter Phase.',
        isActionWindow: true,
      },
    ],
    keyRules: [
      'Only 1 Location can be Active at a time; you cannot travel if an Active Location is already in play (unless a card effect swaps it).',
      'You cannot travel to a Location if you cannot pay its full Travel: cost (e.g., Great Forest Web requires every player to exhaust a Hero).',
      'Progress placed on an Active Location explores it immediately upon reaching its Quest Points.',
    ],
  },
  Encounter: {
    number: 5,
    phase: 'Encounter',
    shortTooltip:
      'Each player may optionally engage 1 Enemy, then Engagement Checks pull enemies with Engagement Cost ≤ Threat.',
    summary:
      'Enemies move from the Staging Area into players’ engagement areas via optional engagement and mandatory Threat checks.',
    steps: [
      {
        label: '5.1 Optional Engagement',
        detail:
          'In turn order, each player may optionally engage up to 1 Enemy from the Staging Area regardless of Engagement Cost.',
      },
      {
        label: '5.2 Pre-Check Action Window',
        detail:
          'Play Actions after optional engagement and before Engagement Checks (e.g., threat reduction like Galadhrim’s Greeting).',
        isActionWindow: true,
      },
      {
        label: '5.3 Engagement Checks',
        detail:
          'In turn order, each player checks the Staging Area: the enemy with the HIGHEST Engagement Cost ≤ player’s Threat engages them. Repeat until no eligible enemies remain.',
      },
      {
        label: '5.4 Post-Encounter Action Window',
        detail:
          'Play Actions before Combat begins (e.g., A Light in the Dark, Quick Strike, healing).',
        isActionWindow: true,
      },
    ],
    keyRules: [
      'Engaged enemies no longer contribute Threat to the Staging Area.',
      'Forced: "After this enemy engages you" (e.g., Hummerhorns, Forest Spider) triggers on BOTH optional engagement and engagement checks.',
      'Engagement Checks always pull the highest eligible Engagement Cost first (First Player breaks ties).',
    ],
  },
  Combat: {
    number: 6,
    phase: 'Combat',
    shortTooltip:
      'Deal 1 facedown Shadow card per engaged Enemy, resolve Enemy Attacks one-by-one, then make Player Attacks.',
    summary:
      'Engaged enemies strike first with Shadow cards, then players declare counterattacks against enemies.',
    steps: [
      {
        label: '6.1 Deal Shadow Cards',
        detail:
          'Deal 1 facedown Encounter card as a Shadow card to each engaged Enemy (First Player’s enemies first, highest Engagement Cost first).',
      },
      {
        label: '6.2 Pre-Enemy-Attack Action Window',
        detail:
          'Use Feint, Thicket of Spears, Quick Strike, or Dark Knowledge BEFORE an enemy begins attacking.',
        isActionWindow: true,
      },
      {
        label: '6.3 Resolve Enemy Attacks (One-by-One)',
        detail:
          'In turn order, choose an engaged enemy → Declare 1 ready Defender (or Sentinel from another player, or Undefended) → Action Window → Flip & resolve Shadow (Hasty Stroke cancels Shadow) → Action Window → Apply Damage.',
        isActionWindow: true,
      },
      {
        label: '6.4 Pre-Player-Attack Action Window',
        detail: 'Play Actions after all enemy attacks finish and before declaring player attacks.',
        isActionWindow: true,
      },
      {
        label: '6.5 Player Attacks',
        detail:
          'In turn order, choose an engaged enemy (or Staging enemy with Dúnhere solo; other players’ engaged enemy with Ranged), exhaust 1+ attackers → Action Window → Sum ATK minus Enemy DEF = Damage. Each player may attack each enemy at most once per round.',
        isActionWindow: true,
      },
      {
        label: '6.6 Discard Shadow Cards & End of Combat Window',
        detail: 'Discard all Shadow cards dealt this phase (even unused ones) → Final Combat Action Window.',
        isActionWindow: true,
      },
    ],
    keyRules: [
      'Undefended Attack: ALL Attack strength is dealt as damage to a SINGLE Hero you control, completely ignoring Defense.',
      'Encounter Deck in Combat: If the Encounter Deck runs empty while dealing Shadow cards in Combat, do NOT reshuffle the discard pile (reshuffling only occurs during the Quest Phase).',
      'Actions cannot interrupt a Combat step—they occur only at the end of each step.',
      'If a Response (Gondorian Spearman, Swift Strike) destroys the attacking enemy when defending, the attack ends immediately and the shadow card is discarded unresolved.',
      'If a Shadow effect kills the declared defender, the attack becomes Undefended!',
    ],
  },
  Refresh: {
    number: 7,
    phase: 'Refresh',
    shortTooltip:
      'Ready all exhausted cards, raise every player’s Threat by +1, pass First Player token, Action Window, then End of Round.',
    summary:
      'Prepare the fellowship for the next round, advance Threat dials, open the Refresh Action Window, and then resolve End-of-Round effects.',
    steps: [
      {
        label: '7.1 Ready, Threat +1 & First Player',
        detail:
          'Ready all exhausted cards (unless prevented by effects like Caught in a Web), raise each player’s Threat by 1, and pass the First Player token clockwise.',
      },
      {
        label: '7.2 Refresh Action Window',
        detail:
          'Final Action Window of the round (Refresh Actions like Lore Aragorn) BEFORE "At the end of the round" effects resolve.',
        isActionWindow: true,
      },
      {
        label: '7.3 End of Round',
        detail:
          'Resolve "At the end of the round" effects (Gandalf leaves play, Time X removal, Regenerate X, Mire X, Aflame X) and expire "until the end of the round" modifiers.',
      },
    ],
    keyRules: [
      'A player whose Threat reaches 50 (or 40 when the current quest has Dire) or who has no Heroes left in play is immediately eliminated.',
      'Caught in a Web only blocks the free Refresh readying; it does not block Unexpected Courage or Aragorn’s ability. Two copies require paying 4 resources.',
      'Gandalf remains in play through the Refresh Action Window and is discarded at End of Round.',
    ],
  },
};

export interface CoreRuleSection {
  id: string;
  title: string;
  badge: string;
  points: { heading: string; text: string }[];
}

export const CORE_RULE_SECTIONS: CoreRuleSection[] = [
  {
    id: 'timing',
    title: 'Timing & Priority Order',
    badge: 'RingsGuide / FFG Appendix I',
    points: [
      {
        heading: '1. Constant Effects (Always Active)',
        text: 'Passive modifiers like Gimli’s +ATK, Dáin Ironfoot, or Enchanted Stream apply continuously without triggering.',
      },
      {
        heading: '2. Forced Effects (Mandatory First)',
        text: 'Forced abilities and When Revealed triggers resolve immediately when their condition occurs—always BEFORE any optional player Responses or Actions.',
      },
      {
        heading: '3. Responses (Optional Interrupt/Reaction)',
        text: 'Triggered immediately after their specified event. If multiple Responses share the same trigger, the First Player chooses their resolution order. Max once per triggering event instance.',
      },
      {
        heading: '4. Actions (Action Windows Only)',
        text: 'Playable during green Action Windows (never during Setup or mid-step in Combat). In-play Actions are repeatable if you can pay their cost unless limited.',
      },
    ],
  },
  {
    id: 'resources',
    title: 'Resource Match, Cost 0 & Cost X',
    badge: 'Official FAQ 1.2',
    points: [
      {
        heading: 'Strict Sphere Resource Match',
        text: 'To play any Sphere card (Leadership, Tactics, Spirit, Lore), you must pay from Heroes with a matching Sphere icon AND control an alive, uncaptured matching Hero.',
      },
      {
        heading: 'Cost 0 Cards Still Require a Matching Hero',
        text: 'Events/Attachments with Cost 0 (Common Cause, Stand Together, Strength of Will, Khazâd! Khazâd!, Elrond’s Counsel) still require controlling a Hero of that Sphere.',
      },
      {
        heading: 'Neutral Cards & Cost X',
        text: 'Neutral cards (e.g., Gandalf, Songs) can be paid using resources from any Hero(es). Cards with Cost X (Stand and Fight, Gandalf’s Search) have a printed cost of 0 when out of play.',
      },
      {
        heading: 'Gaining Sphere Icons (Celebrían’s Stone, Songs)',
        text: 'Grants an additional Sphere icon to the Hero’s pool—it does NOT generate extra resources, but every token on that Hero counts as both Spheres.',
      },
    ],
  },
  {
    id: 'uniqueness',
    title: 'Uniqueness, Control & Restricted Limit',
    badge: 'Core Rules',
    points: [
      {
        heading: 'Unique (✦) Rule',
        text: 'Only 1 copy of a Unique card (by base title) may be in play across ALL players. A dead Unique Hero in the discard pile is out of play and does NOT prevent playing a Unique Ally of the same title (Fallen Heroes applies only in Campaign Mode).',
      },
      {
        heading: 'Attachment Control',
        text: 'You control attachments on characters you control regardless of who played them—EXCEPT Encounter attachments (like Caught in a Web), which players do NOT control and therefore cannot discard for "discard an attachment you control" effects.',
      },
      {
        heading: 'Restricted (Max 2)',
        text: 'A character may have at most 2 Restricted attachments simultaneously. Attaching a 3rd forces you to immediately discard one of them (a detached Objective returns to Staging without re-triggering Guarded).',
      },
    ],
  },
  {
    id: 'scoring',
    title: 'Elimination & Official Scoring',
    badge: 'Victory Formula',
    points: [
      {
        heading: 'Elimination Conditions',
        text: 'A player is eliminated immediately if their Threat reaches 50 (40 during a Dire quest) or all of their Heroes leave play. If all players are eliminated, the scenario is lost.',
      },
      {
        heading: 'Official Final Score (Lower Is Better)',
        text: 'Score = (Sum of Final Threats) + (Threat Cost of Dead Heroes) + (Damage Tokens on Surviving Heroes) + (10 × Completed Rounds) − (Total Victory Points in Victory Display).',
      },
    ],
  },
  {
    id: 'expansions',
    title: 'Expansion Rules & Cycle Keywords',
    badge: 'All Cycles & Sagas',
    points: [
      {
        heading: 'Quest Variants (Battle, Siege, Defense, Assault)',
        text: 'Battle quests use Attack instead of Willpower; Siege quests use Defense; Defense quests use Defense and deal excess Threat as damage; Assault quests use Attack and deal excess Threat as damage.',
      },
      {
        heading: 'Threat Modes (Secrecy, Valour, Dire, Easy Mode)',
        text: 'Secrecy X reduces cost by X at Threat ≤ 20. Valour activates at Threat ≥ 40. Dire lowers Threat elimination to 40 and caps non-boon threat reduction to once per round. Easy Mode starts each Hero with +1 resource and removes gold-ring cards.',
      },
      {
        heading: 'Encounter Keywords (Peril, Archery, Time, Prowl, Guarded X)',
        text: 'Peril restricts all decisions/cancellations to the revealing player. Archery X deals X indirect damage at start of Combat. Time X removes 1 token per Refresh. Prowl X raises the next staging Threat by X when an enemy leaves play. Guarded (enemy/location) discards encounter cards until matching type is found.',
      },
      {
        heading: 'Combat & Location Traits (Toughness, Indestructible, Phantom, Hinder, Safe)',
        text: 'Toughness X reduces incoming damage by X. Indestructible enemies cannot be destroyed by damage alone. Phantom enemies are immune to non-combat damage; Hinder prevents progress from player card effects. Safe locations clear engaged enemies and block engagement/treacheries while active.',
      },
    ],
  },
];

export interface CardTypeRule {
  type: string;
  category: 'Quest' | 'Player' | 'Encounter';
  summary: string;
  officialRuling: string;
}

export const CARD_TYPE_RULES: CardTypeRule[] = [
  {
    type: 'Quest',
    category: 'Quest',
    summary: 'Scenario-specific stage cards reflecting the current quest objective.',
    officialRuling:
      'Arrange quest cards sequentially with Side A face-up. Resolve any Setup text on Side A of the top card, then immediately flip to Side B and resolve its text.',
  },
  {
    type: 'Hero',
    category: 'Player',
    summary: 'Starting characters for players (1–3 per deck).',
    officialRuling:
      'Heroes are characters and are normally the only characters with a resource pool. Heroes can NEVER be placed in your hand (cannot be targeted by Dwarven Tomb).',
  },
  {
    type: 'Player Deck',
    category: 'Player',
    summary: 'Draw pile, discard pile, and hand are out-of-play zones.',
    officialRuling:
      'Out-of-play cards are not normally affected by in-play game events. Any player card leaving play returns to its original owner’s discard pile.',
  },
  {
    type: 'Ally',
    category: 'Player',
    summary: 'Characters you play during the Planning Phase to bolster your fellowship.',
    officialRuling:
      'Allies are characters. Normally played only during Phase 2 (Planning) after paying matching resources. Only one copy of each Unique ally may be in play across all players.',
  },
  {
    type: 'Event',
    category: 'Player',
    summary: 'One-shot tactical cards played directly from hand as an Action or Response.',
    officialRuling:
      'Playable during any Action Window (if Action) or upon its trigger (if Response) by paying the required Sphere and resource cost, then discarded after resolving.',
  },
  {
    type: 'Attachment',
    category: 'Player',
    summary: 'Cards attached to characters, locations, or enemies to modify stats, traits, or abilities.',
    officialRuling:
      'Any card that attaches to another card counts as an Attachment, even if printed as another type (Official FAQ 1.2). You control attachments on characters you control unless they came from the Encounter Deck. Max 2 Restricted attachments per character. Attachments exhaust independently from their host.',
  },
  {
    type: 'Encounter Deck',
    category: 'Encounter',
    summary: 'Scenario deck containing Enemies, Locations, Treacheries, and Objectives.',
    officialRuling:
      'Any Shadow text is ignored unless the card is dealt as a Shadow card in Combat—when used as a Shadow card, ALL non-Shadow text is ignored.',
  },
  {
    type: 'Enemy',
    category: 'Encounter',
    summary: 'Monsters and foes that threaten the Staging Area and engage players in Combat.',
    officialRuling:
      'In-play enemies are either in the Staging Area (contributing Threat) or engaged with a player. Enemies leave play and are defeated immediately when Damage ≥ Hit Points (even in Staging). Enemies are NOT characters (Official FAQ 1.1).',
  },
  {
    type: 'Treachery',
    category: 'Encounter',
    summary: 'Traps, curses, and sudden hazards from the Encounter Deck.',
    officialRuling:
      'Treacheries take effect immediately when revealed (resolving Doomed, When Revealed, and Surge) and are then normally placed in the Encounter Discard Pile.',
  },
  {
    type: 'Location',
    category: 'Encounter',
    summary: 'Perilous Middle-earth locales adding Threat until traveled to and explored.',
    officialRuling:
      'In-play locations are either in Staging (contributing Threat) or the single Active Location (does NOT contribute Threat). Immediately explored and removed when Progress ≥ Quest Points—even while still in the Staging Area.',
  },
  {
    type: 'Objective',
    category: 'Encounter',
    summary: 'Scenario-specific items, clues, or allies that must be claimed or protected.',
    officialRuling:
      'You gain control of any Objective you claim (Official FAQ). Claimable once unguarded in the next Action Window. Guarded does NOT re-trigger if an Objective is detached back to the Staging Area.',
  },
];

export interface KeywordRule {
  key: string;
  title: string;
  category: 'Ability' | 'Keyword' | 'Timing' | 'Restriction' | 'Expansion';
  shortSummary: string;
  detailedRuling: string;
}

export const KEYWORD_GLOSSARY: Record<string, KeywordRule> = {
  action: {
    key: 'action',
    title: 'Action',
    category: 'Ability',
    shortSummary: 'Optional player ability usable during any Action Window (not Setup).',
    detailedRuling:
      'Card must already be in play unless it is an Event in hand. Usable in any green Action Window of the Turn Order (never during Setup, and in Combat only at the end of steps—never mid-step). In-play Actions can be triggered multiple times per round if payable unless capped; Events resolve once.',
  },
  'quest action': {
    key: 'quest action',
    title: 'Quest Action',
    category: 'Ability',
    shortSummary: 'An Action that can only be triggered during Quest Phase Action Windows.',
    detailedRuling:
      'Follows all normal Action rules, restricted exclusively to Action Windows inside Phase 3 (Quest), including the Golden Action Window after Staging and before Quest Resolution.',
  },
  'combat action': {
    key: 'combat action',
    title: 'Combat Action',
    category: 'Ability',
    shortSummary: 'An Action usable only during Combat Phase Action Windows.',
    detailedRuling:
      'Usable only at the end of Combat steps (e.g., after shadow cards are dealt or before an enemy begins attacking). Cannot interrupt an attack step already in progress.',
  },
  'refresh action': {
    key: 'refresh action',
    title: 'Refresh Action',
    category: 'Ability',
    shortSummary: 'An Action usable only during the Refresh Phase Action Window.',
    detailedRuling:
      'Restricted to Phase 7 (Refresh) after readying, Threat +1, and passing the First Player token.',
  },
  response: {
    key: 'response',
    title: 'Response',
    category: 'Timing',
    shortSummary: 'Optional trigger immediately following a specific game event (allowed in Setup).',
    detailedRuling:
      'Optional trigger that may occur even during Setup. If multiple Responses share the same trigger, the First Player chooses their order. A single Response may fire multiple times if its trigger happens multiple times, but only ONCE per individual event instance (Official FAQ 1.1).',
  },
  forced: {
    key: 'forced',
    title: 'Forced',
    category: 'Timing',
    shortSummary: 'Mandatory effect that resolves immediately before any player Responses or Actions.',
    detailedRuling:
      'Non-optional effect that triggers immediately whenever its prerequisite occurs, whether players want it or not. Always resolves BEFORE optional player Responses (e.g., Muck Adder’s Forced discard resolves before Frodo’s Response).',
  },
  'when revealed': {
    key: 'when revealed',
    title: 'When Revealed',
    category: 'Timing',
    shortSummary: 'Automatic Forced effect triggered whenever a card is revealed from the Encounter Deck.',
    detailedRuling:
      'Always occurs when revealed (including Setup if Setup says "reveal"), EXCEPT when dealt as a Shadow card (only Shadow text applies). If an effect puts a card into play without the word "reveal", When Revealed does NOT trigger (Official FAQ 1.1).',
  },
  doomed: {
    key: 'doomed',
    title: 'Doomed X',
    category: 'Keyword',
    shortSummary: 'Each player raises their Threat by X whenever this card is revealed or played.',
    detailedRuling:
      'On Encounter cards, triggers when revealed (even during Setup) after Thalin’s damage and cannot be canceled by A Test of Will or Eleanor. On Player cards (Voice of Isengard+), playing the card from hand also raises every player’s Threat by X.',
  },
  surge: {
    key: 'surge',
    title: 'Surge',
    category: 'Keyword',
    shortSummary: 'Reveal 1 additional Encounter card after resolving this card.',
    detailedRuling:
      'Triggers whenever the card enters play, even during Setup (Official FAQ). Resolves after When Revealed and Responses. If the card is eliminated before Surge resolves (e.g., Eastern Crows killed by Thalin), Surge NEVER triggers.',
  },
  guarded: {
    key: 'guarded',
    title: 'Guarded / Guarded (X)',
    category: 'Keyword',
    shortSummary: 'Attach a guardian encounter card (or search for matching enemy/location type for Guarded (X)).',
    detailedRuling:
      'Classic Guarded reveals and attaches the next Encounter card (Treacheries resolve immediately without attaching). Guarded (enemy), Guarded (location), or Guarded (enemy or location) (Ered Mithrin+) discards cards from the Encounter Deck until a matching type is found and attaches it. Never re-triggers when detached back to Staging.',
  },
  ranged: {
    key: 'ranged',
    title: 'Ranged',
    category: 'Keyword',
    shortSummary: 'May attack Enemies engaged with other players or join their attacks.',
    detailedRuling:
      'Allows exhausting to attack Enemies engaged with another player or join another player’s attack during Combat. Does NOT allow attacking Enemies in the Staging Area unless a specific ability (like Dúnhere or Goblin Archer) allows it.',
  },
  sentinel: {
    key: 'sentinel',
    title: 'Sentinel',
    category: 'Keyword',
    shortSummary: 'May exhaust to defend against attacks targeting other players.',
    detailedRuling:
      'Allows defending an undefended attack directed at another player (cannot join an already-defended Stand Together attack). Defending Player does NOT change—any Shadow or Forced effects targeting the defending player still apply to the attacked player (Rulebook p. 24).',
  },
  restricted: {
    key: 'restricted',
    title: 'Restricted',
    category: 'Restriction',
    shortSummary: 'A character may hold at most 2 Restricted attachments at once.',
    detailedRuling:
      'Characters may hold unlimited non-Restricted attachments, but max 2 with the Restricted keyword. Attaching a 3rd Restricted attachment forces you to immediately discard 1 of them (if an Objective is chosen, it returns to Staging without triggering Guarded).',
  },
  shadow: {
    key: 'shadow',
    title: 'Shadow',
    category: 'Keyword',
    shortSummary: 'Bottom card effect active ONLY when dealt facedown to an attacking Enemy.',
    detailedRuling:
      'Completely ignored unless the card is dealt as a Shadow card during Combat. When dealt as a Shadow card, all non-Shadow text is ignored. Canceled by Hasty Stroke or A Burning Brand—NOT by A Test of Will.',
  },
  travel: {
    key: 'travel',
    title: 'Travel',
    category: 'Restriction',
    shortSummary: 'Cost or condition that must be paid to make this Location the Active Location.',
    detailedRuling:
      'Only triggered when players choose to travel to the Location during Phase 4. If players cannot pay the full Travel cost, they cannot travel there (Rulebook p. 23).',
  },
  setup: {
    key: 'setup',
    title: 'Setup',
    category: 'Timing',
    shortSummary: 'Mandatory instructions on Quest Side A resolved before flipping to Side B.',
    detailedRuling:
      'Follow Side A Setup instructions, then immediately flip to Side B. Any Encounter cards explicitly "revealed" during Setup trigger their When Revealed, Doomed, Surge, and Guarded keywords (Official FAQ).',
  },
  unique: {
    key: 'unique',
    title: 'Unique (✦)',
    category: 'Restriction',
    shortSummary: 'Only 1 copy of this card title may be in play across all players.',
    detailedRuling:
      'Checked globally across all cards currently IN PLAY by base title. A dead Unique Hero in the discard pile is out of play and does NOT block playing a Unique Ally with that title (Fallen Heroes applies only in Campaign Mode).',
  },
  victory: {
    key: 'victory',
    title: 'Victory X',
    category: 'Keyword',
    shortSummary: 'When defeated/explored, place in Victory Display (subtracted from Final Score).',
    detailedRuling:
      'Earned when an Enemy is defeated or a Location is explored. Victory Display cards are NEVER reshuffled into the Encounter Deck and reduce your Final Score (lower is better).',
  },
  secrecy: {
    key: 'secrecy',
    title: 'Secrecy X',
    category: 'Expansion',
    shortSummary: 'Reduces this card’s resource cost by X while your Threat is 20 or lower.',
    detailedRuling:
      'Introduced in the Dwarrowdelf cycle. If your Threat dial is 20 or less when you play the card, reduce its cost by X (to a minimum of 0; still requires a matching Sphere Hero if non-Neutral).',
  },
  ambush: {
    key: 'ambush',
    title: 'Ambush',
    category: 'Expansion',
    shortSummary: 'Immediately triggers an Engagement Check for each player when this Enemy enters play.',
    detailedRuling:
      'After an Ambush enemy enters play, each player (starting with First Player) makes an immediate Engagement Check against it.',
  },
  regenerate: {
    key: 'regenerate',
    title: 'Regenerate X',
    category: 'Expansion',
    shortSummary: 'Heals X damage from this Enemy at the end of each round.',
    detailedRuling:
      'At the end of the round (after the Refresh Action Window), remove X damage tokens from the Enemy automatically.',
  },
  immune: {
    key: 'immune',
    title: 'Immune',
    category: 'Restriction',
    shortSummary: 'Cannot be targeted or directly affected by specified card effects.',
    detailedRuling:
      'A card Immune to player card effects (or all card effects) cannot be chosen as a target, cannot receive attachments from immune sources, and ignores direct damage or progress from player card effects.',
  },
  battle: {
    key: 'battle',
    title: 'Battle',
    category: 'Expansion',
    shortSummary: 'Players use Attack strength instead of Willpower when questing on this stage.',
    detailedRuling:
      'Heirs of Númenor+: During Quest Resolution on a Battle quest, sum the Attack of committed characters instead of their Willpower against Staging Area Threat.',
  },
  siege: {
    key: 'siege',
    title: 'Siege',
    category: 'Expansion',
    shortSummary: 'Players use Defense strength instead of Willpower when questing on this stage.',
    detailedRuling:
      'Heirs of Númenor+: During Quest Resolution on a Siege quest, sum the Defense of committed characters instead of their Willpower against Staging Area Threat.',
  },
  archery: {
    key: 'archery',
    title: 'Archery X',
    category: 'Expansion',
    shortSummary: 'At the start of Combat, players must assign X total damage among their characters.',
    detailedRuling:
      'Against the Shadow+: Sum Archery X across all enemies in play (Staging and Engaged) at the beginning of Combat. Players divide and assign that damage among characters they control (ignoring Defense).',
  },
  peril: {
    key: 'peril',
    title: 'Peril',
    category: 'Expansion',
    shortSummary: 'Only the player who revealed this card may trigger actions, cancel, or make choices for it.',
    detailedRuling:
      'Ring-maker+: While resolving a Peril card, other players cannot play A Test of Will, exhaust Eleanor, or participate in decisions caused by the card.',
  },
  time: {
    key: 'time',
    title: 'Time X',
    category: 'Expansion',
    shortSummary: 'Enters play with X time counters; remove 1 each Refresh Phase until the Forced effect fires.',
    detailedRuling:
      'Ring-maker+: Place X time counters when the card enters play. Remove 1 counter at the end of each Refresh Phase; when the last counter is removed, trigger the card’s Forced effect.',
  },
  valour: {
    key: 'valour',
    title: 'Valour',
    category: 'Expansion',
    shortSummary: 'Action or Response playable only while your Threat is 40 or higher.',
    detailedRuling:
      'Angmar Awakened+: Valour abilities and events require the triggering player’s Threat to be at least 40.',
  },
  dire: {
    key: 'dire',
    title: 'Dire',
    category: 'Expansion',
    shortSummary: 'Lowers Threat elimination to 40 and limits non-boon Threat reduction to once per round.',
    detailedRuling:
      'A Shadow in the East+: While the active Quest card has Dire, players are eliminated at 40 Threat (instead of 50) and each player may reduce their Threat with non-boon effects at most once per round.',
  },
  indestructible: {
    key: 'indestructible',
    title: 'Indestructible',
    category: 'Expansion',
    shortSummary: 'Cannot be destroyed by damage alone, even when damage ≥ Hit Points.',
    detailedRuling:
      'Against the Shadow / Sagas: An Indestructible enemy remains in play even if it has damage equal to or greater than its Hit Points, and can only be defeated by specific scenario effects.',
  },
  toughness: {
    key: 'toughness',
    title: 'Toughness X',
    category: 'Expansion',
    shortSummary: 'Reduces every instance of damage dealt to this card by X.',
    detailedRuling:
      'Haradrim / Vengeance of Mordor: Whenever damage is dealt to a card with Toughness X, reduce that damage by X (minimum 0).',
  },
  phantom: {
    key: 'phantom',
    title: 'Phantom',
    category: 'Expansion',
    shortSummary: 'Enemy cannot be damaged by non-combat player card effects.',
    detailedRuling:
      'A Shadow in the East / Vengeance of Mordor: Direct damage from player events/abilities (e.g., Gandalf, Rain of Arrows, Swift Strike) is ignored by Phantom enemies; only normal Combat attack damage applies.',
  },
  hinder: {
    key: 'hinder',
    title: 'Hinder',
    category: 'Expansion',
    shortSummary: 'Progress cannot be placed on this Location by player card effects.',
    detailedRuling:
      'Prevents player card abilities (e.g., Northern Tracker, Snowbourn Scout, Lórien Guide, Strength of Will) from placing progress on the Location; progress can only be placed through normal Questing.',
  },
  defense: {
    key: 'defense',
    title: 'Defense (Quest)',
    category: 'Expansion',
    shortSummary: 'Quest using Defense instead of Willpower; excess Threat deals damage instead of raising Threat.',
    detailedRuling:
      'Vengeance of Mordor: Works like Siege, except if Staging Threat exceeds committed Defense, players assign the difference as damage among characters instead of raising Threat.',
  },
  assault: {
    key: 'assault',
    title: 'Assault (Quest)',
    category: 'Expansion',
    shortSummary: 'Quest using Attack instead of Willpower; excess Threat deals damage instead of raising Threat.',
    detailedRuling:
      'Vengeance of Mordor: Works like Battle, except if Staging Threat exceeds committed Attack, players assign the difference as damage among characters instead of raising Threat.',
  },
  prowl: {
    key: 'prowl',
    title: 'Prowl X',
    category: 'Expansion',
    shortSummary: 'Adds +X Threat to the Staging Area until the end of the phase when triggered.',
    detailedRuling:
      'Haradrim+: When a Prowl X card’s condition triggers (such as an enemy leaving play or being revealed), Staging Threat increases by X for that phase.',
  },
  safe: {
    key: 'safe',
    title: 'Safe',
    category: 'Expansion',
    shortSummary: 'Active Safe Location returns engaged enemies to Staging, blocks engagement & Treacheries, and goes to Victory Display at end of Quest.',
    detailedRuling:
      'Ered Mithrin: Traveling to a Safe location returns all engaged enemies to the Staging Area. While active, enemies cannot engage players and Treacheries cannot be revealed; at the end of the Quest Phase it moves to the Victory Display.',
  },
  mire: {
    key: 'mire',
    title: 'Mire X',
    category: 'Expansion',
    shortSummary: 'At the end of the round, deals X damage or penalizes exhausted characters in mire conditions.',
    detailedRuling:
      'Cycle hazard keyword: Tracks lingering marsh/swamp attrition at End of Round.',
  },
  aflame: {
    key: 'aflame',
    title: 'Aflame X',
    category: 'Expansion',
    shortSummary: 'At the end of the round, places fire/damage tokens equal to X (or destroys the location if burned out).',
    detailedRuling:
      'Vengeance of Mordor / Saga fire hazard: Places X progress/burn tokens or deals fire attrition at the end of each round.',
  },
  'side quest': {
    key: 'side quest',
    title: 'Side Quest',
    category: 'Expansion',
    shortSummary: 'Optional secondary quest (Player or Encounter) players can choose to quest against instead of the main quest.',
    detailedRuling:
      'Angmar Awakened+: Players choose at the start of Questing whether to quest against the main Quest or a Side Quest in the Staging Area. Defeating a Side Quest sends it to the Victory Display and resolves its reward.',
  },
  sailing: {
    key: 'sailing',
    title: 'Sailing / Heading',
    category: 'Expansion',
    shortSummary: 'Perform Sailing tests during the Quest Phase to stay On-Course and avoid Off-Course penalties.',
    detailedRuling:
      'Dream-chaser: Exhaust characters during the Sailing step to look at Encounter cards for Compass icons and maintain your ship’s Heading (Sunny / Cloudy / Stormy).',
  },
  weather: {
    key: 'weather',
    title: 'Weather',
    category: 'Expansion',
    shortSummary: 'Persistent scenario hazard affecting travel, questing, or character stats.',
    detailedRuling:
      'Special scenario trait/mechanic whose active effects persist across rounds until replaced or cleared.',
  },
  deep: {
    key: 'deep',
    title: 'Deep',
    category: 'Expansion',
    shortSummary: 'Underground/cavern keyword restricting movement or adding darkness hazards.',
    detailedRuling:
      'Ered Mithrin / Caves: Deep locations interact with Guarded (X) and cavern exploration rules.',
  },
  loot: {
    key: 'loot',
    title: 'Loot',
    category: 'Expansion',
    shortSummary: 'Treasure/Objective card claimed when its guardian enemy or location is defeated.',
    detailedRuling:
      'Claimed by the players when unguarded or when its carrier is defeated; often grants Victory Points or permanent Campaign boons.',
  },
  hide: {
    key: 'hide',
    title: 'Hide X',
    category: 'Expansion',
    shortSummary: 'Perform a Hide test by exhausting characters and checking X Encounter cards’ Threat.',
    detailedRuling:
      'The Black Riders Saga: Compare committed Willpower against the Threat of X discarded Encounter cards; failing raises Threat or triggers Nazgûl pursuit.',
  },
  'easy mode': {
    key: 'easy mode',
    title: 'Easy Mode',
    category: 'Expansion',
    shortSummary: 'Each Hero begins with +1 starting resource and gold-ring cards are removed from the Encounter Deck.',
    detailedRuling:
      'Official FFG variant: During Setup, remove all cards marked with the gold ring icon from the Encounter Deck and add 1 extra resource to every Hero’s resource pool before Round 1.',
  },
  nightmare: {
    key: 'nightmare',
    title: 'Nightmare Mode',
    category: 'Expansion',
    shortSummary: 'Replaces specified Encounter cards with harder Nightmare Deck cards and adds a Setup card.',
    detailedRuling:
      'Official FFG high-difficulty mode: Swap out the listed cards from the standard Encounter Deck with the Nightmare pack and keep the Nightmare Setup card permanently in play.',
  },
};

export interface CardFaqEntry {
  code?: string;
  name: string;
  set: 'Core Set' | 'Shadows of Mirkwood' | 'Khazad-dûm' | 'Dwarrowdelf' | 'Massing at Osgiliath';
  cardType: string;
  sphereOrSet: string;
  ruling: string;
  errata?: string;
}

/**
 * Curated card-by-card FAQ & Errata database extracted directly from
 * "Lord of the Rings LCG Comprehensive Card Reference & Unofficial FAQ (version 6.1)"
 */
export const CARD_FAQ_ENTRIES: CardFaqEntry[] = [
  // === CORE SET HEROES ===
  {
    code: '01001',
    name: 'Aragorn',
    set: 'Core Set',
    cardType: 'Hero',
    sphereOrSet: 'Leadership',
    ruling:
      'Optional Response must be triggered immediately after committing to a quest. Readying Aragorn does NOT remove him from the quest (he stays committed until end of phase), and he cannot commit twice in the same round.',
  },
  {
    code: '01002',
    name: 'Théodred',
    set: 'Core Set',
    cardType: 'Hero',
    sphereOrSet: 'Leadership',
    ruling:
      'Can add the resource to himself or any Hero committed to the quest (any player). If the same player commits both Théodred and Aragorn, Théodred can give Aragorn the resource first so Aragorn can immediately spend it to ready (Official FAQ). Cannot commit twice per round.',
  },
  {
    code: '01005',
    name: 'Legolas',
    set: 'Core Set',
    cardType: 'Hero',
    sphereOrSet: 'Tactics',
    ruling:
      'If there is an Active Location, progress tokens from Legolas are placed on the Active Location first instead of the Quest card (Official FAQ 1.1). Triggers whether Legolas attacks alone or alongside other attackers.',
  },
  {
    code: '01006',
    name: 'Thalin',
    set: 'Core Set',
    cardType: 'Hero',
    sphereOrSet: 'Tactics',
    ruling:
      'Resolves BEFORE any keywords (including Doomed and Surge) or When Revealed effects on the enemy. If Thalin’s 1 damage destroys the enemy (e.g., Eastern Crows), its Surge/Doomed/When Revealed NEVER trigger (Official FAQ).',
  },
  {
    code: '01007',
    name: 'Éowyn',
    set: 'Core Set',
    cardType: 'Hero',
    sphereOrSet: 'Spirit',
    ruling:
      'Can be triggered in the Golden Action Window AFTER new Encounter cards are revealed in Staging so you know exact Threat needed. Each discard-cost Action requires discarding a separate card.',
  },
  {
    code: '01008',
    name: 'Eleanor',
    set: 'Core Set',
    cardType: 'Hero',
    sphereOrSet: 'Spirit',
    ruling:
      'Usable during Setup if Setup says "reveal" cards (Official FAQ 1.1). Cannot cancel Doomed or Surge—only When Revealed.',
    errata:
      'Official FAQ 1.2 Errata: Any When Revealed effects and keywords on the replacement card DO resolve because it is considered "Revealed".',
  },
  {
    code: '01009',
    name: 'Dúnhere',
    set: 'Core Set',
    cardType: 'Hero',
    sphereOrSet: 'Spirit',
    ruling:
      'Performed during normal Player Attacks in Combat; Dúnhere exhausts normally. Attacking an enemy in the Staging Area does NOT cause it to engage—it remains in Staging. Other characters can still attack engaged enemies normally.',
  },
  {
    code: '01011',
    name: 'Glorfindel',
    set: 'Core Set',
    cardType: 'Hero',
    sphereOrSet: 'Lore',
    ruling: 'Can heal 1 damage on any character in play, including characters controlled by other players. (Limit once per round.)',
  },
  {
    code: '01012',
    name: 'Beravor',
    set: 'Core Set',
    cardType: 'Hero',
    sphereOrSet: 'Lore',
    ruling: 'Exhaust Beravor to choose any player (including yourself) to draw 2 cards.',
    errata: 'Official Revised Core / FAQ Errata: "Limit once per round." (Cannot be triggered multiple times per round even if readied.)',
  },

  // === CORE SET LEADERSHIP ===
  {
    code: '01014',
    name: 'Faramir',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Leadership',
    ruling:
      'If exhausted for his Action, Faramir did not commit to the quest and does not add his own Willpower. Can be triggered during the Golden Action Window after Encounter cards are revealed and before Willpower is tallied.',
  },
  {
    code: '01015',
    name: 'Son of Arnor',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Leadership',
    ruling:
      'Response is optional. If triggered, the chosen enemy engages you immediately and remains engaged with you from that point forward.',
  },
  {
    code: '01016',
    name: 'Snowbourn Scout',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Leadership',
    ruling:
      'May place 1 progress token on the Active Location OR any Location in the Staging Area—never directly on the Quest card.',
  },
  {
    code: '01018',
    name: 'Longbeard Orc Slayer',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Leadership',
    ruling: 'Instantly deals 1 damage to EVERY Orc enemy in play (both in Staging Area and engaged with players).',
  },
  {
    code: '01019',
    name: 'Brok Ironfist',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Leadership',
    ruling:
      'Triggers from your hand for FREE—you do not pay resources and do not even need a Leadership Hero to trigger this Response. Does NOT trigger if a Dwarf Hero is captured as a prisoner.',
  },
  {
    code: '01020',
    name: 'Ever Vigilant',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Leadership',
    ruling: 'May choose and ready an Ally controlled by any player.',
  },
  {
    code: '01021',
    name: 'Common Cause',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Leadership',
    ruling:
      'Even though Cost is 0, you MUST control an alive, uncaptured Leadership Hero to play it. The readied Hero can be controlled by any player.',
  },
  {
    code: '01022',
    name: 'For Gondor!',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Leadership',
    ruling:
      'All characters (Heroes and Allies of all players) gain +1 ATK until end of phase; Gondor characters also gain +1 DEF. Multiple copies stack.',
  },
  {
    code: '01023',
    name: 'Sneak Attack',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Leadership',
    ruling:
      'Pay only 1 Leadership resource—ignores the Ally’s printed cost and Sphere. Lasts for ONE Phase only (e.g., Quest or Combat). Any damage on the Ally is cleared when returned to hand.',
  },
  {
    code: '01024',
    name: 'Valiant Sacrifice',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Leadership',
    ruling:
      'Multiple copies can trigger off a single Ally leaving play (each played copy draws 2 once). Triggers when Sneak Attack returns an ally to hand or Gandalf leaves play at end of round. Player chooses Response order (Official FAQ).',
  },
  {
    code: '01025',
    name: 'Grim Resolve',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Leadership',
    ruling: 'Readies ALL characters in play—both Heroes and Allies controlled by all players.',
  },
  {
    code: '01026',
    name: 'Steward of Gondor',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Leadership',
    ruling:
      'Exhausts Steward of Gondor itself, NOT the attached Hero. Usable immediately in the same Planning Phase you play it.',
  },
  {
    code: '01027',
    name: "Celebrían's Stone",
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Leadership',
    ruling:
      'Does not generate an extra resource token; instead every resource in Aragorn’s pool counts as both Leadership and Spirit, and Aragorn counts as both a Leadership Hero and Spirit Hero.',
  },

  // === CORE SET TACTICS ===
  {
    code: '01029',
    name: 'Gondorian Spearman',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Tactics',
    ruling:
      'If the 1 Response damage destroys the attacking enemy, the attack immediately cancels and the enemy is discarded along with its unresolved shadow card.',
  },
  {
    code: '01031',
    name: 'Beorn',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Tactics',
    ruling:
      'Always shuffles into his original owner’s deck. If brought in with Sneak Attack, you choose the order of end-of-phase effects—meaning Beorn can return to your hand instead of shuffling into your deck (Official FAQ).',
  },
  {
    code: '01032',
    name: 'Blade Mastery',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Tactics',
    ruling: 'Can target any player’s character, and multiple copies stack on the same character.',
  },
  {
    code: '01033',
    name: 'Rain of Arrows',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Tactics',
    ruling:
      'You may choose yourself. The exhausted Ranged character does NOT make an attack—so Legolas gets no kill progress bonus if enemies die from Rain of Arrows.',
  },
  {
    code: '01034',
    name: 'Feint',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Tactics',
    ruling:
      'Must be played BEFORE the chosen enemy begins its attack. Its shadow card is discarded at end of Combat with no effect, and no defender is declared against it (Official FAQ 1.1).',
  },
  {
    code: '01035',
    name: 'Quick Strike',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Tactics',
    ruling:
      'Usable in ANY Action Window (even outside Combat), allowing you to attack the same enemy twice in a round. Ranged characters may hit other players’ engaged enemies; Dúnhere may hit Staging Area enemies. No other characters may join the attack (Official FAQ 1.2).',
  },
  {
    code: '01037',
    name: 'Swift Strike',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Tactics',
    ruling:
      'If the 2 damage kills the attacking enemy, the enemy does not complete its attack and its shadow card is discarded unresolved. Multiple copies may be played on the same defense.',
  },
  {
    code: '01038',
    name: 'Stand Together',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Tactics',
    ruling:
      'Cost 0 still requires controlling an alive, uncaptured Tactics Hero. Sentinel characters from other players cannot join a defended attack. Combined Defense of all defenders is subtracted from enemy ATK; ALL remaining damage must be assigned to a SINGLE defender (Official FAQ).',
  },
  {
    code: '01039',
    name: 'Blade of Gondolin',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Tactics',
    ruling:
      'Progress goes to the Active Location first (Official FAQ 1.1). When paired with Legolas, you choose the Response order—if 1 progress finishes the stage, trigger Blade of Gondolin first so Legolas places 2 progress on the next stage!',
  },
  {
    code: '01040',
    name: 'Citadel Plate',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Tactics',
    ruling:
      'If Citadel Plate is discarded/removed and the Hero’s damage tokens now equal or exceed their remaining Hit Points, the Hero is immediately destroyed.',
  },
  {
    code: '01042',
    name: 'Horn of Gondor',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Tactics',
    ruling:
      'Triggers whenever ANY player’s character is destroyed (by damage or a "destroy" effect). Does NOT trigger when a character leaves play via Sneak Attack, Gandalf’s end-of-round discard, or discard effects. Does not trigger when the Hero wearing Horn of Gondor dies.',
    errata: 'Official Revised Core / FAQ Errata: Changed from "After a character leaves play" to "After a character is destroyed".',
  },

  // === CORE SET SPIRIT ===
  {
    code: '01043',
    name: 'Wandering Took',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Spirit',
    ruling:
      'Action does not exhaust him; he keeps his current state. If he was defending an attack when handed over, the attack becomes undefended. Returns to original owner’s discard pile when leaving play.',
  },
  {
    code: '01044',
    name: 'Lórien Guide',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Spirit',
    ruling:
      'Places progress on the Active Location ONLY (never on the Quest card). If this explores the Active Location, it leaves play immediately so Quest Resolution progress flows directly onto the Quest.',
  },
  {
    code: '01045',
    name: 'Northern Tracker',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Spirit',
    ruling:
      'Triggers immediately upon committing to the quest—BEFORE Staging reveals new Encounter cards. Any Staging Location whose progress reaches its Quest Points is explored and discarded immediately (Rulebook p. 15).',
  },
  {
    code: '01047',
    name: 'Strength of Will',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Spirit',
    ruling:
      'Cost 0 still requires a Spirit Hero. Any Travel or Forced trigger on the location resolves BEFORE Strength of Will (Official FAQ 1.1). Multiple copies can trigger off the same travel event.',
  },
  {
    code: '01049',
    name: 'Will of the West',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Spirit',
    ruling:
      'Dead Heroes in the discard pile are NEVER shuffled back into the draw deck.',
    errata: 'Official Revised Core / FAQ Errata: "Remove Will of the West from the game." (Instead of placing it in the discard pile.)',
  },
  {
    code: '01050',
    name: 'A Test of Will',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Spirit',
    ruling:
      'Cancels When Revealed effects only—does NOT work on Shadow effects (even Shadow effects that say "Resolve this card’s When Revealed effect") and does NOT cancel Doomed or Surge.',
  },
  {
    code: '01051',
    name: 'Stand and Fight',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Spirit',
    ruling:
      'Does NOT include Neutral allies (e.g., Gandalf) because Neutral is not a Sphere of influence (Official FAQ 1.2). Pay X Spirit resources for a non-Neutral ally of printed cost ≤ X. Printed cost is 0 when out of play.',
    errata: 'Official FAQ 1.2: Cannot target Neutral allies (only Leadership, Tactics, Spirit, or Lore).',
  },
  {
    code: '01052',
    name: 'A Light in the Dark',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Spirit',
    ruling:
      'Returned enemy contributes Threat again during the next Quest Phase and may re-engage next Encounter Phase. Best played at the end of the Encounter Phase or start of Combat before attacks.',
  },
  {
    code: '01053',
    name: 'Dwarven Tomb',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Spirit',
    ruling: 'Heroes can NEVER be placed in your hand, so Dwarven Tomb cannot target a dead Spirit Hero.',
  },
  {
    code: '01054',
    name: 'Fortune or Fate',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Spirit',
    ruling:
      'A revived Hero no longer counts as dead for Final Score calculations. Cannot revive a Hero belonging to an eliminated player.',
  },
  {
    code: '01056',
    name: 'Power in the Earth',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Spirit',
    ruling: 'When the attached Location is explored, Power in the Earth returns to your discard pile.',
  },
  {
    code: '01057',
    name: 'Unexpected Courage',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Spirit',
    ruling:
      'Lets a Hero perform multiple actions per round (e.g., Quest + Defend + Attack), even if Caught in a Web is attached. Cannot allow the same player to attack the same enemy twice in one Combat phase (Official FAQ 1.1).',
  },

  // === CORE SET LORE & NEUTRAL ===
  {
    code: '01058',
    name: 'Daughter of the Nimrodel',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Lore',
    ruling:
      'During Combat you may heal in the Action Window BEFORE damage is dealt, but once lethal damage kills a character it is too late to heal.',
  },
  {
    code: '01061',
    name: 'Miner of the Iron Hills',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Lore',
    ruling:
      'Optional Response. CAN discard Encounter Condition attachments such as Caught in a Web because Miner does not require you to control the discarded attachment.',
  },
  {
    code: '01063',
    name: 'Lore of Imladris',
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Lore',
    ruling:
      'You can heal a wounded character in the Combat Action Window before damage resolves, but cannot save a character after lethal damage is applied.',
  },
  {
    code: '01067',
    name: "Gandalf's Search",
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Lore',
    ruling:
      'Choose any X ≥ 1 resources to pay; look at the top X cards of any player’s deck, take 1, and reorder the rest on top. Printed cost is considered 0 when not being played.',
  },
  {
    code: '01068',
    name: "Beorn's Hospitality",
    set: 'Core Set',
    cardType: 'Event',
    sphereOrSet: 'Lore',
    ruling: 'Dead Heroes in the discard pile are out of play and are not healed or revived.',
  },
  {
    code: '01069',
    name: 'Forest Snare',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Lore',
    ruling:
      'Playable only during Planning. You still control Forest Snare even though attached to an enemy (so Shadow effects forcing you to discard an attachment you control CAN force discarding it!). The snared enemy is still dealt a Shadow card each Combat, which is discarded unresolved at end of Combat.',
  },
  {
    code: '01070',
    name: 'Protector of Lórien',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Lore',
    ruling:
      'A single discarded card can only pay for one Action. Attaching a second copy does not increase value since one discard only triggers one ability.',
    errata: 'Official Revised Core / FAQ Errata: "(Limit 3 times per phase.)"',
  },
  {
    code: '01071',
    name: 'Dark Knowledge',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Lore',
    ruling:
      'Lets you peek at 1 shadow card right after it is dealt—BEFORE you declare a defender—so you can adjust defense or heal proactively.',
  },
  {
    code: '01072',
    name: 'Self Preservation',
    set: 'Core Set',
    cardType: 'Attachment',
    sphereOrSet: 'Lore',
    ruling:
      'Usable during Combat Action Windows before damage is applied, but cannot prevent death once lethal damage is dealt.',
  },
  {
    code: '01073',
    name: 'Gandalf',
    set: 'Core Set',
    cardType: 'Ally',
    sphereOrSet: 'Neutral',
    ruling:
      'His "deal 4 damage" Response is NOT an attack—it ignores Defense and can target any enemy in play (Staging or Engaged). Gandalf can still attack normally in Combat. Unique: only 1 Gandalf in play at a time (until he leaves at end of round or via Sneak Attack).',
  },

  // === CORE SET ENCOUNTER & QUEST CARDS ===
  {
    code: '01074',
    name: 'King Spider',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Spiders of Mirkwood',
    ruling:
      'Forced exhaust does NOT allow simultaneously triggering an exhaust Action on that character, and the newly exhausted character is not committed to the quest.',
  },
  {
    code: '01075',
    name: 'Hummerhorns',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Spiders of Mirkwood',
    ruling:
      'Forced 5 damage ignores Hero Defense and triggers on BOTH optional engagement and engagement checks (Rulebook p. 16). Shadow: Resolves immediately before player Actions; if it kills the defender, the attack becomes UNDEFENDED!',
  },
  {
    code: '01077',
    name: 'Great Forest Web',
    set: 'Core Set',
    cardType: 'Location',
    sphereOrSet: 'Spiders of Mirkwood',
    ruling:
      'Cannot travel here unless EVERY player is able to exhaust 1 ready Hero. The forced exhaust cannot simultaneously pay for an Action.',
  },
  {
    code: '01078',
    name: 'Mountains of Mirkwood',
    set: 'Core Set',
    cardType: 'Location',
    sphereOrSet: 'Spiders of Mirkwood',
    ruling:
      'Travel: If a Treachery is revealed, resolve it normally (it does not stay in Staging). Response: Triggers even if explored directly in Staging (e.g., Northern Tracker) and bypasses "cannot draw cards" effects (like Enchanted Stream) because searching is not drawing.',
  },
  {
    code: '01080',
    name: 'Caught in a Web',
    set: 'Core Set',
    cardType: 'Treachery',
    sphereOrSet: 'Spiders of Mirkwood',
    ruling:
      'A 2nd copy requires paying 4 resources to ready (Official FAQ 1.1). Only blocks free Refresh Phase readying—Unexpected Courage / Aragorn still ready normally. You do NOT control this attachment, so you cannot discard it for Shadow effects that require discarding "an attachment you control" (Official FAQ). Miner of the Iron Hills CAN discard it.',
  },
  {
    code: '01081',
    name: 'Wolf Rider',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Wilderlands',
    ruling:
      'Shadow: Ceases to be a shadow card and immediately attacks with its own shadow card, staying engaged until shadow cards are discarded at end of Combat—giving you a window to counterattack him before he returns to the top of the deck (Official FAQ 1.1).',
  },
  {
    code: '01082',
    name: 'Hill Troll',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Wilderlands',
    ruling:
      'If undefended, all damage is applied to a single Hero first, and any damage exceeding that Hero’s remaining HP raises your Threat.',
  },
  {
    code: '01083',
    name: 'Goblin Sniper',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Wilderlands',
    ruling:
      'If the only enemies in Staging are two Goblin Snipers, you cannot optionally engage either one (Official FAQ 1.1).',
  },
  {
    code: '01084',
    name: 'Marsh Adder',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Wilderlands',
    ruling: 'The attacked player raises their Threat even if another player defends with a Sentinel.',
  },
  {
    code: '01085',
    name: 'Wargs',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Wilderlands',
    ruling:
      'Returns to Staging immediately after combat damage before player Actions or counterattacks (Official FAQ 1.1). If its shadow effect was canceled (e.g., A Burning Brand / Hasty Stroke), it STILL had a shadow effect and stays engaged.',
  },
  {
    code: '01086',
    name: 'Despair',
    set: 'Core Set',
    cardType: 'Treachery',
    sphereOrSet: 'Wilderlands',
    ruling:
      'Always removes progress from the current Quest card, NEVER the Active Location (Official FAQ).',
  },
  {
    code: '01087',
    name: 'The Brown Lands',
    set: 'Core Set',
    cardType: 'Location',
    sphereOrSet: 'Wilderlands',
    ruling:
      'Forced progress immediately explores it upon traveling, consuming your single Travel choice for that round.',
  },
  {
    code: '01089',
    name: 'Dol Guldur Orcs',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Dol Guldur Orcs',
    ruling:
      'When Revealed: Ignored if revealed outside the Quest Phase (no committed characters). If the 2 damage kills a committed character, it no longer contributes Willpower.',
  },
  {
    code: '01090',
    name: 'Chieftain Ufthak',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Dol Guldur Orcs',
    ruling:
      'Forced resource token is added AFTER attack damage is determined—so his 1st attack is ATK 3 and his 2nd attack is ATK 5 (Official FAQ 1.1).',
  },
  {
    code: '01091',
    name: 'Dol Guldur Beastmaster',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Dol Guldur Orcs',
    ruling:
      'Resolves immediately when chosen as an attacker, so he normally attacks with 2 shadow cards unless prevented from attacking (e.g., Feint).',
    errata: 'Official FAQ Errata: Should read "Forced: When Dol Guldur Beastmaster attacks…"',
  },
  {
    code: '01092',
    name: 'Driven by Shadow',
    set: 'Core Set',
    cardType: 'Treachery',
    sphereOrSet: 'Dol Guldur Orcs',
    ruling:
      'When Revealed: Affects only cards currently in Staging at that moment. Shadow: CAN discard Caught in a Web from a defending character, but CANNOT discard Caught in a Web if undefended because you do not control it (Official FAQ).',
  },
  {
    code: '01093',
    name: "The Necromancer's Reach",
    set: 'Core Set',
    cardType: 'Treachery',
    sphereOrSet: 'Dol Guldur Orcs',
    ruling:
      'Damages every exhausted character controlled by all players; killed characters lose their committed Willpower. No effect when dealt as a Shadow card.',
  },
  {
    code: '01094',
    name: "Necromancer's Pass",
    set: 'Core Set',
    cardType: 'Location',
    sphereOrSet: 'Dol Guldur Orcs',
    ruling: 'If the First Player has fewer than 2 cards in hand, players cannot travel here (Rulebook p. 23).',
  },
  {
    code: '01095',
    name: 'Enchanted Stream',
    set: 'Core Set',
    cardType: 'Location',
    sphereOrSet: 'Dol Guldur Orcs',
    ruling:
      'Blocks both the normal Phase 1 draw and any card effect that says "draw". Does NOT block search/add-to-hand effects like Mountains of Mirkwood.',
  },
  {
    code: '01096',
    name: 'Forest Spider',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Passage Through Mirkwood',
    ruling:
      'Forced +1 ATK applies only on the round Forest Spider engages (normal ATK on subsequent rounds). Shadow: Applies even if undefended! Cannot discard Caught in a Web (uncontrolled), CAN force discarding your own Forest Snare. Cards in hand are immune.',
  },
  {
    code: '01098',
    name: 'Black Forest Bats',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Passage Through Mirkwood',
    ruling:
      'Removed character remains exhausted and does not contribute Willpower. Ignored if revealed outside the Quest Phase.',
  },
  {
    code: '01102',
    name: 'Nazgûl of Dol Guldur',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: 'Escape from Dol Guldur',
    ruling:
      'Forced character discard only fires if the dealt shadow card actually has a Shadow effect and resolves (canceled shadow effects do not trigger it, Official FAQ 1.1).',
    errata: 'Official FAQ Errata: No attachments can be played on Nazgûl of Dol Guldur.',
  },
  {
    code: '01115',
    name: 'Eastern Crows',
    set: 'Core Set',
    cardType: 'Enemy',
    sphereOrSet: "Sauron's Reach",
    ruling:
      'Surge does NOT trigger if destroyed immediately on reveal (e.g., Thalin). Forced reshuffle does not occur when discarded as a Shadow card (Official FAQ 1.1)—and only Eastern Crows shuffles in, not the whole discard pile.',
  },
  {
    code: '01121a',
    name: 'A Chosen Path — "Don\'t Leave the Path!"',
    set: 'Core Set',
    cardType: 'Quest',
    sphereOrSet: 'Passage Through Mirkwood 3A',
    ruling:
      'Must search for a card with the Spider trait (always best to pull Ungoliant’s Spawn). Even if defeated earlier, Ungoliant’s Spawn must be brought out and defeated again. Surge/Doomed/Guarded trigger on searched cards, NOT When Revealed (Official FAQ 1.1). You win immediately when Ungoliant’s Spawn is defeated, even with an incomplete Active Location.',
  },
  {
    code: '01121b',
    name: "A Chosen Path — Beorn's Path",
    set: 'Core Set',
    cardType: 'Quest',
    sphereOrSet: 'Passage Through Mirkwood 3B',
    ruling:
      'Game is won immediately when Quest Progress ≥ 10 AND Ungoliant’s Spawn is NOT in play (whether it has not appeared yet or was already defeated).',
  },

  // === SHADOWS OF MIRKWOOD & EXPANSION HIGHLIGHTS ===
  {
    name: 'Bilbo Baggins',
    set: 'Shadows of Mirkwood',
    cardType: 'Hero',
    sphereOrSet: 'Lore · The Hunt for Gollum',
    ruling: 'First player draws 1 additional card in Phase 1. Notable as the first Hero whose Threat cost exceeds the sum of his base stats.',
  },
  {
    name: 'Winged Guardian',
    set: 'Shadows of Mirkwood',
    cardType: 'Ally',
    sphereOrSet: 'Tactics · The Hunt for Gollum',
    ruling:
      'Forced upkeep triggers immediately after combat damage before player Actions. With Stand Together + Horn of Gondor, one leaving play can generate the Tactics resource to keep another.',
  },
  {
    name: 'The Eagles Are Coming!',
    set: 'Shadows of Mirkwood',
    cardType: 'Event',
    sphereOrSet: 'Tactics · The Hunt for Gollum',
    ruling: 'Even at Cost 0, you must control an alive, uncaptured Tactics Hero to play it.',
  },
  {
    name: 'Westfold Horse-Breaker',
    set: 'Shadows of Mirkwood',
    cardType: 'Ally',
    sphereOrSet: 'Spirit · The Hunt for Gollum',
    ruling:
      'Must be in play to trigger his discard Action (never from hand). Can ready any player’s Hero, even one with Caught in a Web attached.',
  },
  {
    name: 'Rivendell Minstrel',
    set: 'Shadows of Mirkwood',
    cardType: 'Ally',
    sphereOrSet: 'Lore · The Hunt for Gollum',
    ruling: 'Does NOT have the Minstrel trait—card titles do not grant traits.',
  },
  {
    name: "Strider's Path",
    set: 'Shadows of Mirkwood',
    cardType: 'Event',
    sphereOrSet: 'Lore · The Hunt for Gollum',
    ruling:
      'Ignores only the Travel keyword—NOT Forced effects on the location. A previous active location returned to Staging keeps its progress tokens.',
  },
  {
    name: 'Song of Kings',
    set: 'Shadows of Mirkwood',
    cardType: 'Attachment',
    sphereOrSet: 'Neutral · The Hunt for Gollum',
    ruling:
      'Adds a Leadership icon to the Hero’s pool (does not add extra resources); the Hero now counts as a Leadership Hero for all rules.',
  },
  {
    name: 'Frodo Baggins',
    set: 'Shadows of Mirkwood',
    cardType: 'Hero',
    sphereOrSet: 'Spirit · Conflict at the Carrock',
    ruling:
      'Response is optional and can cancel damage even exceeding his 2 HP—however Frodo was still "damaged" for Forced triggers like Muck Adder or Signs of Gollum.',
  },
  {
    name: 'A Burning Brand',
    set: 'Shadows of Mirkwood',
    cardType: 'Attachment',
    sphereOrSet: 'Lore · Conflict at the Carrock',
    ruling:
      'Cancels shadow effects ONLY when the attached Lore character actually defends—not when a Hero takes undefended damage.',
  },
  {
    name: 'Éomund',
    set: 'Shadows of Mirkwood',
    cardType: 'Ally',
    sphereOrSet: 'Spirit · Conflict at the Carrock',
    ruling:
      'Must be in play before leaving play, and cannot be discarded voluntarily—must die or leave via another card effect.',
  },
  {
    name: 'Born Aloft',
    set: 'Shadows of Mirkwood',
    cardType: 'Attachment',
    sphereOrSet: 'Tactics · Conflict at the Carrock',
    ruling: 'Cost 0 still requires controlling an alive, uncaptured Tactics Hero.',
  },
  {
    name: 'Parting Gifts',
    set: 'Shadows of Mirkwood',
    cardType: 'Event',
    sphereOrSet: 'Leadership · A Journey to Rhosgobel',
    ruling:
      'Cost 0 still requires a Leadership Hero. Moved resources become the destination Hero’s Sphere(s). Cannot move resources onto an Ally (like Radagast).',
  },
  {
    name: 'Landroval',
    set: 'Shadows of Mirkwood',
    cardType: 'Ally',
    sphereOrSet: 'Tactics · A Journey to Rhosgobel',
    ruling: 'Limit once per game is per player.',
  },
  {
    name: 'Radagast',
    set: 'Shadows of Mirkwood',
    cardType: 'Ally',
    sphereOrSet: 'Neutral · A Journey to Rhosgobel',
    ruling:
      'Can pay for Creature cards of ANY Sphere without needing a matching Hero if paid solely from Radagast’s pool (Official). Unlike Gandalf, Radagast stays in play at end of round.',
  },
  {
    name: 'Brand son of Bain',
    set: 'Shadows of Mirkwood',
    cardType: 'Hero',
    sphereOrSet: 'Tactics · The Hills of Emyn Muil',
    ruling: 'Response triggers even when Brand joins an attack declared by another character (Official FAQ 1.2).',
  },
  {
    name: "Meneldor's Flight",
    set: 'Shadows of Mirkwood',
    cardType: 'Event',
    sphereOrSet: 'Tactics · The Hills of Emyn Muil',
    ruling:
      'Cost 0 requires a Tactics Hero. Cannot save Vassal of the Windlord or Winged Guardian after attacking/defending because their Forced discard resolves before Actions.',
  },
  {
    name: 'Boromir',
    set: 'Shadows of Mirkwood',
    cardType: 'Hero',
    sphereOrSet: 'Tactics · The Dead Marshes',
    ruling: 'Threat only raises by 1 when using his Action to ready—not during normal Refresh Phase readying.',
  },
  {
    name: 'Vassal of the Windlord',
    set: 'Shadows of Mirkwood',
    cardType: 'Ally',
    sphereOrSet: 'Tactics · The Dead Marshes',
    ruling: 'Forced discard triggers immediately after combat damage is determined, before player Actions.',
  },
  {
    name: 'Dáin Ironfoot',
    set: 'Shadows of Mirkwood',
    cardType: 'Hero',
    sphereOrSet: 'Leadership · Return to Mirkwood',
    ruling: 'If Dáin exhausts to quest, defend, or attack, all Dwarves immediately lose his +1 ATK / +1 WP bonus until he is readied.',
  },
  {
    name: 'Dawn Take You All',
    set: 'Shadows of Mirkwood',
    cardType: 'Event',
    sphereOrSet: 'Leadership · Return to Mirkwood',
    ruling:
      'Discarded shadow cards are never checked for shadow effects—meaning Wargs WILL trigger its Forced return to Staging.',
  },
  {
    name: 'Rumour from the Earth',
    set: 'Shadows of Mirkwood',
    cardType: 'Event',
    sphereOrSet: 'Lore · Return to Mirkwood',
    ruling: 'Cost 0 still requires controlling an alive, uncaptured Lore Hero.',
  },

  // === KHAZAD-DÛM & DWARROWDELF HIGHLIGHTS ===
  {
    name: "Narvi's Belt",
    set: 'Khazad-dûm',
    cardType: 'Attachment',
    sphereOrSet: 'Leadership · Khazad-dûm',
    ruling:
      'Temporarily makes all resources on the attached Dwarf Hero count as both their original Sphere and the chosen Sphere until end of phase.',
  },
  {
    name: 'Khazâd! Khazâd!',
    set: 'Khazad-dûm',
    cardType: 'Event',
    sphereOrSet: 'Tactics · Khazad-dûm',
    ruling: 'Cost 0 still requires controlling an alive, uncaptured Tactics Hero.',
  },
  {
    name: 'Zigil Miner',
    set: 'Khazad-dûm',
    cardType: 'Ally',
    sphereOrSet: 'Spirit · Khazad-dûm',
    ruling: 'Cards with Cost X have a printed cost of 0 for Zigil Miner’s named number.',
  },
  {
    name: 'Ancestral Knowledge',
    set: 'Khazad-dûm',
    cardType: 'Event',
    sphereOrSet: 'Lore · Khazad-dûm',
    ruling: 'Progress tokens from Ancestral Knowledge can only go on the Active Location—never on the Quest card.',
  },
  {
    name: 'Bofur',
    set: 'Dwarrowdelf',
    cardType: 'Ally',
    sphereOrSet: 'Spirit · The Redhorn Gate',
    ruling:
      'If you quest UNSUCCESSFULLY, Bofur stays in play permanently for just 1 Spirit resource! Returning him to hand triggers "ally leaves play" effects.',
  },
  {
    name: "Elrond's Counsel",
    set: 'Dwarrowdelf',
    cardType: 'Event',
    sphereOrSet: 'Spirit · The Watcher in the Water',
    ruling: 'Cost 0 still requires controlling an alive, uncaptured Spirit Hero (in addition to a Unique Noldor).',
  },
  {
    name: 'The Witch-king',
    set: 'Massing at Osgiliath',
    cardType: 'Enemy',
    sphereOrSet: 'The Massing at Osgiliath',
    ruling:
      'Feint prevents him from attacking and thus prevents his Forced return to the Staging Area. Forced effect fires immediately after damage before Actions.',
  },
];

function normalizeKey(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const FAQ_BY_CODE = new Map<string, CardFaqEntry>();
const FAQ_BY_NAME = new Map<string, CardFaqEntry>();

for (const entry of CARD_FAQ_ENTRIES) {
  if (entry.code) FAQ_BY_CODE.set(entry.code.toLowerCase(), entry);
  FAQ_BY_NAME.set(normalizeKey(entry.name), entry);
}

export interface ResolvedCardFaq {
  hasFaq: boolean;
  ruling?: string;
  errata?: string;
  catalogNotes?: string;
  sourceLabel?: string;
}

/**
 * Look up official FAQ / Errata for any CardDefinition by code, normalized name,
 * and catalog `faqNotes` from the imported JSON dataset.
 */
export function getCardFaq(card: CardDefinition | null | undefined): ResolvedCardFaq {
  if (!card) return { hasFaq: false };
  const byCode = FAQ_BY_CODE.get(card.code.toLowerCase());
  const byName =
    byCode ??
    FAQ_BY_NAME.get(normalizeKey(card.baseName)) ??
    FAQ_BY_NAME.get(normalizeKey(card.name));

  const catalogNotes = card.faqNotes?.trim() || undefined;
  const ruling = byName?.ruling;
  const errata = byName?.errata;

  if (!ruling && !errata && !catalogNotes) {
    return { hasFaq: false };
  }

  return {
    hasFaq: true,
    ruling,
    errata,
    catalogNotes:
      catalogNotes && ruling && normalizeKey(catalogNotes) === normalizeKey(ruling)
        ? undefined
        : catalogNotes,
    sourceLabel: byName ? `Official FAQ · ${byName.set}` : 'Catalog FAQ',
  };
}

/**
 * Extracts recognized keywords & ability timing headers present on a card
 * so tooltips and the Card Inspector can explain every keyword automatically.
 */
export function extractCardKeywords(card: CardDefinition): KeywordRule[] {
  const found = new Map<string, KeywordRule>();

  if (card.unique) {
    found.set('unique', KEYWORD_GLOSSARY.unique);
  }

  const combinedText = [
    ...(card.keywords ?? []),
    card.text ?? '',
    card.shadowText ?? '',
    card.setupText ?? '',
  ]
    .join('\n')
    .toLowerCase();

  const patterns: [string, RegExp][] = [
    ['quest action', /\bquest action:/i],
    ['combat action', /\bcombat action:/i],
    ['refresh action', /\brefresh action:/i],
    ['action', /(?:^|[\s.])action:/i],
    ['response', /\bresponse:/i],
    ['forced', /\bforced:/i],
    ['when revealed', /\bwhen revealed:/i],
    ['travel', /\btravel:/i],
    ['setup', /\bsetup:/i],
    ['shadow', /\bshadow:/i],
    ['sentinel', /\bsentinel\b/i],
    ['ranged', /\branged\b/i],
    ['restricted', /\brestricted\b/i],
    ['doomed', /\bdoomed\s*\d*/i],
    ['surge', /\bsurge\b/i],
    ['guarded', /\bguarded(?:\s*\([^)]+\))?\b/i],
    ['victory', /\bvictory\s+\d+/i],
    ['secrecy', /\bsecrecy\s+\d+/i],
    ['ambush', /\bambush\b/i],
    ['regenerate', /\bregenerate\s+\d+/i],
    ['immune', /\bimmune\b/i],
    ['battle', /\bbattle\b/i],
    ['siege', /\bsiege\b/i],
    ['archery', /\barchery\s+\d+/i],
    ['peril', /\bperil\b/i],
    ['time', /\btime\s+\d+/i],
    ['valour', /\bvalour\b/i],
    ['dire', /\bdire\b/i],
    ['indestructible', /\bindestructible\b/i],
    ['toughness', /\btoughness\s+\d+/i],
    ['phantom', /\bphantom\b/i],
    ['hinder', /\bhinder\b/i],
    ['defense', /\bdefense\s+quest\b/i],
    ['assault', /\bassault\b/i],
    ['prowl', /\bprowl\s+\d+/i],
    ['safe', /\bsafe\b/i],
    ['mire', /\bmire\s+\d+/i],
    ['aflame', /\baflame\s+\d+/i],
    ['side quest', /\bside quest\b/i],
    ['sailing', /\bsailing\b/i],
    ['weather', /\bweather\b/i],
    ['deep', /\bdeep\b/i],
    ['loot', /\bloot\b/i],
    ['hide', /\bhide\s+\d+/i],
  ];

  for (const [key, regex] of patterns) {
    if (regex.test(combinedText) && KEYWORD_GLOSSARY[key]) {
      found.set(key, KEYWORD_GLOSSARY[key]);
    }
  }

  if (card.victoryPoints && card.victoryPoints > 0) {
    found.set('victory', KEYWORD_GLOSSARY.victory);
  }

  return Array.from(found.values());
}

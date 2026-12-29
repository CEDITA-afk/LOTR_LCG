import { DeckDefinition } from './types';

export const DECK_BLOCK_ORDER: string[] = [
  'Core Set & Revised Core',
  'Official Starter Decks',
  'The Hobbit Saga Block',
  'The Fellowship of the Ring Block',
  'The Two Towers Block',
  'The Return of the King Block',
  'Custom Decks',
];

export const STARTER_DECKS: DeckDefinition[] = [
  // =========================================================================
  // BLOCK 1: CORE SET & REVISED CORE
  // =========================================================================
  {
    id: 'starter-leadership',
    name: 'Core Leadership (Starter)',
    description: 'Resource acceleration, Gondor & Dúnedain allies, and strong board readying.',
    block: 'Core Set & Revised Core',
    expansion: 'Core Set',
    isStarterDeck: true,
    heroCodes: ['01001', '01002', '01003'], // Aragorn, Théodred, Glóin (Threat 29)
    cardCounts: {
      '01013': 3, // Guard of the Citadel
      '01014': 2, // Faramir
      '01015': 2, // Son of Arnor
      '01016': 3, // Snowbourn Scout
      '01017': 2, // Silverlode Archer
      '01018': 2, // Longbeard Orc Slayer
      '01019': 1, // Brok Ironfist
      '01020': 2, // Ever Vigilant
      '01021': 2, // Common Cause
      '01022': 2, // For Gondor!
      '01023': 2, // Sneak Attack
      '01024': 2, // Valiant Sacrifice
      '01025': 1, // Grim Resolve
      '01026': 2, // Steward of Gondor
      '01027': 1, // Celebrían's Stone
      '01073': 1, // Gandalf (total 30)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'starter-tactics',
    name: 'Core Tactics (Starter)',
    description: 'Combat supremacy with Ranged/Sentinel warriors, Feint, and heavy weapons.',
    block: 'Core Set & Revised Core',
    expansion: 'Core Set',
    isStarterDeck: true,
    heroCodes: ['01004', '01005', '01006'], // Gimli, Legolas, Thalin (Threat 29)
    cardCounts: {
      '01028': 3, // Veteran Axehand
      '01029': 3, // Gondorian Spearman
      '01030': 2, // Horseback Archer
      '01031': 1, // Beorn
      '01032': 3, // Blade Mastery
      '01033': 2, // Rain of Arrows
      '01034': 2, // Feint
      '01035': 2, // Quick Strike
      '01036': 2, // Thicket of Spears
      '01037': 1, // Swift Strike
      '01038': 1, // Stand Together
      '01039': 2, // Blade of Gondolin
      '01040': 2, // Citadel Plate
      '01041': 2, // Dwarven Axe
      '01042': 1, // Horn of Gondor
      '01073': 1, // Gandalf (total 30)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'starter-spirit',
    name: 'Core Spirit (Starter)',
    description: 'High Willpower questing, threat reduction, and treachery/shadow cancellation.',
    block: 'Core Set & Revised Core',
    expansion: 'Core Set',
    isStarterDeck: true,
    heroCodes: ['01007', '01008', '01009'], // Éowyn, Eleanor, Dúnhere (Threat 24)
    cardCounts: {
      '01043': 2, // Wandering Took
      '01044': 3, // Lórien Guide
      '01045': 2, // Northern Tracker
      '01046': 2, // The Galadhrim's Greeting
      '01047': 2, // Strength of Will
      '01048': 2, // Hasty Stroke
      '01049': 2, // Will of the West
      '01050': 2, // A Test of Will
      '01051': 3, // Stand and Fight
      '01052': 2, // A Light in the Dark
      '01053': 1, // Dwarven Tomb
      '01054': 1, // Fortune or Fate
      '01055': 2, // The Favor of the Lady
      '01056': 2, // Power in the Earth
      '01057': 1, // Unexpected Courage
      '01073': 1, // Gandalf (total 30)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'starter-lore',
    name: 'Core Lore (Starter)',
    description: 'Card draw, healing, encounter deck scrying, and Forest Snare lockdown.',
    block: 'Core Set & Revised Core',
    expansion: 'Core Set',
    isStarterDeck: true,
    heroCodes: ['01010', '01011', '01012'], // Denethor, Glorfindel, Beravor (Threat 30)
    cardCounts: {
      '01058': 3, // Daughter of the Nimrodel
      '01059': 2, // Erebor Hammersmith
      '01060': 1, // Henamarth Riversong
      '01061': 2, // Miner of the Iron Hills
      '01062': 2, // Gléowine
      '01063': 3, // Lore of Imladris
      '01064': 2, // Lórien's Wealth
      '01065': 2, // Radagast's Cunning
      '01066': 2, // Secret Paths
      '01067': 2, // Gandalf's Search
      '01068': 1, // Beorn's Hospitality
      '01069': 2, // Forest Snare
      '01070': 2, // Protector of Lórien
      '01071': 1, // Dark Knowledge
      '01072': 2, // Self Preservation
      '01073': 1, // Gandalf (total 30)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'revised-core-leadership-spirit',
    name: 'Revised Core: Leadership & Spirit',
    description: 'Official Revised Core dual-sphere 50-card deck pairing questing willpower, threat control, and Sneak Attack Gandalf.',
    block: 'Core Set & Revised Core',
    expansion: 'Revised Core Set',
    isStarterDeck: true,
    heroCodes: ['01001', '01002', '01007'], // Aragorn, Théodred, Éowyn (Threat 29)
    cardCounts: {
      '01073': 3, // Gandalf
      '01014': 2, // Faramir
      '01013': 3, // Guard of the Citadel
      '01018': 2, // Longbeard Orc Slayer
      '01017': 2, // Silverlode Archer
      '01016': 3, // Snowbourn Scout
      '01015': 2, // Son of Arnor
      '01044': 2, // Lórien Guide
      '01045': 2, // Northern Tracker
      '01043': 3, // Wandering Took
      '01025': 2, // Grim Resolve
      '01023': 3, // Sneak Attack
      '01024': 3, // Valiant Sacrifice
      '01050': 3, // A Test of Will
      '01053': 2, // Dwarven Tomb
      '01051': 2, // Stand and Fight
      '01046': 2, // The Galadhrim's Greeting
      '01027': 3, // Celebrían's Stone
      '01026': 3, // Steward of Gondor
      '01057': 3, // Unexpected Courage (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'revised-core-lore-tactics',
    name: 'Revised Core: Lore & Tactics',
    description: 'Official Revised Core dual-sphere 50-card deck combining card draw, Forest Snare, and Legolas combat progress.',
    block: 'Core Set & Revised Core',
    expansion: 'Revised Core Set',
    isStarterDeck: true,
    heroCodes: ['01012', '01010', '01005'], // Beravor, Denethor, Legolas (Threat 27)
    cardCounts: {
      '01073': 3, // Gandalf
      '01062': 3, // Gléowine
      '01060': 3, // Henamarth Riversong
      '01058': 3, // Daughter of the Nimrodel
      '01059': 3, // Erebor Hammersmith
      '01061': 3, // Miner of the Iron Hills
      '01029': 3, // Gondorian Spearman
      '01028': 3, // Veteran Axehand
      '01065': 3, // Radagast's Cunning
      '01066': 3, // Secret Paths
      '01032': 3, // Blade Mastery
      '01034': 3, // Feint
      '01035': 3, // Quick Strike
      '01069': 2, // Forest Snare
      '01070': 3, // Protector of Lórien
      '01042': 3, // Horn of Gondor
      '01039': 3, // Blade of Gondolin (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'standard-mirkwood-fellowship',
    name: 'Mirkwood Fellowship (50-Card Standard)',
    description: 'Balanced Leadership/Tactics/Spirit standard deck built to crush Passage Through Mirkwood solo.',
    block: 'Core Set & Revised Core',
    expansion: 'Core Set',
    isStarterDeck: false,
    heroCodes: ['01001', '01005', '01007'], // Aragorn, Legolas, Éowyn (Threat 30)
    cardCounts: {
      '01013': 3, // Guard of the Citadel
      '01014': 2, // Faramir
      '01016': 3, // Snowbourn Scout
      '01018': 2, // Longbeard Orc Slayer
      '01022': 2, // For Gondor!
      '01023': 3, // Sneak Attack
      '01026': 3, // Steward of Gondor
      '01027': 2, // Celebrían's Stone
      '01029': 3, // Gondorian Spearman
      '01032': 3, // Blade Mastery
      '01034': 3, // Feint
      '01035': 2, // Quick Strike
      '01039': 2, // Blade of Gondolin
      '01044': 3, // Lórien Guide
      '01045': 2, // Northern Tracker
      '01046': 2, // The Galadhrim's Greeting
      '01048': 3, // Hasty Stroke
      '01050': 3, // A Test of Will
      '01057': 1, // Unexpected Courage
      '01073': 3, // Gandalf (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },

  // =========================================================================
  // BLOCK 2: OFFICIAL PRE-BUILT STARTER DECKS (FFG 2022)
  // =========================================================================
  {
    id: 'official-starter-dwarves-of-durin',
    name: 'Dwarves of Durin (Starter Deck)',
    description: 'Official FFG Dwarf swarm deck led by Dáin Ironfoot, Bifur, and Ori with mining and 5-Dwarf synergies.',
    block: 'Official Starter Decks',
    expansion: 'Dwarves of Durin',
    isStarterDeck: true,
    heroCodes: ['02116', '03002', '131004'], // Dáin Ironfoot, Bifur, Ori
    cardCounts: {
      '12066': 3,
      '131009': 2,
      '131011': 2,
      '131013': 2,
      '131014': 2,
      '132006': 2,
      '132018': 3,
      '01059': 3,
      '01061': 2,
      '01073': 3,
      '03003': 2,
      '03004': 2,
      '03011': 3,
      '04030': 2,
      '04035': 1,
      '04061': 2,
      '04102': 3,
      '04109': 2,
      '04129': 3,
      '06141': 3,
      '06143': 3,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'official-starter-elves-of-lorien',
    name: 'Elves of Lórien (Starter Deck)',
    description: 'Official FFG Silvan bounce-and-enter-play tempo deck led by Celeborn, Haldir of Lórien, and Galadriel.',
    block: 'Official Starter Decks',
    expansion: 'Elves of Lórien',
    isStarterDeck: true,
    heroCodes: ['08001', '08056', '08112'], // Celeborn, Haldir of Lórien, Galadriel
    cardCounts: {
      '16003': 3,
      '22036': 2,
      '01050': 2,
      '01060': 2,
      '01073': 2,
      '02102': 2,
      '02123': 2,
      '04059': 2,
      '04108': 2,
      '06037': 2,
      '08002': 3,
      '08009': 2,
      '08027': 3,
      '08058': 3,
      '08063': 3,
      '08064': 2,
      '08065': 3,
      '08092': 2,
      '08114': 2,
      '08117': 3,
      '08121': 3,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'official-starter-defenders-of-gondor',
    name: 'Defenders of Gondor (Starter Deck)',
    description: 'Official FFG Valour and Gondor defense deck led by Prince Imrahil, Boromir, and Mablung.',
    block: 'Official Starter Decks',
    expansion: 'Defenders of Gondor',
    isStarterDeck: true,
    heroCodes: ['02050', '05002', '08084'], // Prince Imrahil, Boromir, Mablung
    cardCounts: {
      '22002': 3,
      '22003': 2,
      '22028': 2,
      '22029': 2,
      '22083': 3,
      '131015': 2,
      '01014': 2,
      '01024': 2,
      '01026': 2,
      '01029': 2,
      '01034': 2,
      '01073': 2,
      '05003': 2,
      '05004': 2,
      '05007': 3,
      '05008': 2,
      '05018': 3,
      '06005': 2,
      '06108': 3,
      '06135': 2,
      '06136': 3,
      '08113': 1,
      '08140': 1,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'official-starter-riders-of-rohan',
    name: 'Riders of Rohan (Starter Deck)',
    description: 'Official FFG Rohan sacrifice-and-charge deck led by Éomer, Hirgon, and Lothíriel.',
    block: 'Official Starter Decks',
    expansion: 'Riders of Rohan',
    isStarterDeck: true,
    heroCodes: ['07001', '17055', '22027'], // Éomer, Hirgon, Lothíriel
    cardCounts: {
      '17005': 2,
      '17058': 1,
      '17085': 2,
      '17112': 3,
      '22032': 2,
      '22035': 2,
      '22062': 2,
      '22142': 3,
      '01030': 2,
      '01034': 2,
      '01050': 2,
      '01073': 2,
      '02006': 2,
      '02030': 3,
      '02055': 3,
      '02056': 2,
      '02121': 3,
      '02122': 2,
      '06110': 1,
      '06138': 2,
      '07006': 3,
      '07007': 2,
      '08004': 2,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },

  // =========================================================================
  // BLOCK 3: THE HOBBIT SAGA BLOCK
  // =========================================================================
  {
    id: 'hobbit-ohauh-leadership-spirit',
    name: 'Over Hill & Under Hill: Leadership & Spirit',
    description: 'Official Hobbit Saga starter deck led by Thorin Oakenshield, Glóin, and Nori with Dwarf resource & threat control.',
    block: 'The Hobbit Saga Block',
    expansion: 'Over Hill and Under Hill',
    isStarterDeck: true,
    heroCodes: ['131002', '01003', '131003'], // Thorin Oakenshield, Glóin, Nori
    cardCounts: {
      '131006': 3, // Fíli
      '131007': 2, // Kíli
      '131010': 3, // Gandalf (OHaUH)
      '131011': 3, // Cram
      '131012': 2, // Spare Hood and Cloak
      '131014': 3, // A Very Good Tale
      '131017': 3, // Late Adventurer
      '131019': 3, // Burglar Baggins
      '01019': 1, // Brok Ironfist
      '01018': 2, // Longbeard Orc Slayer
      '01017': 2, // Silverlode Archer
      '01043': 2, // Wandering Took
      '01013': 3, // Guard of the Citadel
      '01016': 3, // Snowbourn Scout
      '01050': 2, // A Test of Will
      '01048': 2, // Hasty Stroke
      '01053': 1, // Dwarven Tomb
      '01020': 2, // Ever Vigilant
      '01023': 2, // Sneak Attack
      '01046': 2, // The Galadhrim's Greeting
      '01025': 1, // Grim Resolve
      '01057': 1, // Unexpected Courage
      '01026': 2, // Steward of Gondor (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'hobbit-ohauh-tactics-lore',
    name: 'Over Hill & Under Hill: Tactics & Lore',
    description: 'Official Hobbit Saga starter deck led by Gimli, Thalin, and Ori built around Dwarf weapons and Goblin-cleaver.',
    block: 'The Hobbit Saga Block',
    expansion: 'Over Hill and Under Hill',
    isStarterDeck: true,
    heroCodes: ['01004', '01006', '131004'], // Gimli, Thalin, Ori
    cardCounts: {
      '131008': 3, // Bofur
      '131009': 2, // Dori
      '131013': 2, // Thrór's Map
      '131015': 3, // Foe-hammer
      '131016': 3, // Goblin-cleaver
      '131018': 3, // Expecting Mischief
      '131019': 3, // Burglar Baggins
      '01073': 3, // Gandalf (Core)
      '01031': 1, // Beorn
      '01028': 3, // Veteran Axehand
      '01029': 2, // Gondorian Spearman
      '01059': 2, // Erebor Hammersmith
      '01060': 1, // Henamarth Riversong
      '01035': 2, // Quick Strike
      '01034': 2, // Feint
      '01066': 2, // Secret Paths
      '01065': 2, // Radagast's Cunning
      '01063': 2, // Lore of Imladris
      '01042': 1, // Horn of Gondor
      '01039': 2, // Blade of Gondolin
      '01070': 2, // Protector of Lórien
      '01041': 2, // Dwarven Axe
      '01040': 2, // Citadel Plate (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'hobbit-otd-leadership-spirit',
    name: 'On the Doorstep: Leadership & Spirit',
    description: 'Official Hobbit Saga starter deck led by Thorin Oakenshield, Balin, and Nori with King Under the Mountain.',
    block: 'The Hobbit Saga Block',
    expansion: 'On the Doorstep',
    isStarterDeck: true,
    heroCodes: ['131002', '132002', '131003'], // Thorin Oakenshield, Balin, Nori
    cardCounts: {
      '131006': 3, // Fíli
      '131007': 2, // Kíli
      '131010': 3, // Gandalf (OHaUH)
      '131011': 3, // Cram
      '131012': 2, // Spare Hood and Cloak
      '131014': 3, // A Very Good Tale
      '131017': 3, // Late Adventurer
      '132006': 1, // Glóin (Ally)
      '132008': 2, // Dwalin (Ally)
      '132012': 3, // To Me! O My Kinsfolk!
      '132013': 3, // The Lucky Number
      '132016': 1, // Thrór's Key
      '132018': 2, // King Under the Mountain
      '01019': 1, // Brok Ironfist
      '01018': 2, // Longbeard Orc Slayer
      '01017': 2, // Silverlode Archer
      '01043': 2, // Wandering Took
      '01016': 3, // Snowbourn Scout
      '01050': 2, // A Test of Will
      '01048': 2, // Hasty Stroke
      '01023': 2, // Sneak Attack
      '01046': 2, // The Galadhrim's Greeting
      '01025': 1, // Grim Resolve
      '01026': 2, // Steward of Gondor (total 52)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'hobbit-otd-tactics-lore',
    name: 'On the Doorstep: Tactics & Lore',
    description: 'Official Hobbit Saga starter deck led by Gimli, Bombur, and Ori featuring Expert Treasure-hunter and Ravens of the Mountain.',
    block: 'The Hobbit Saga Block',
    expansion: 'On the Doorstep',
    isStarterDeck: true,
    heroCodes: ['01004', '132005', '131004'], // Gimli, Bombur, Ori
    cardCounts: {
      '131008': 2, // Bofur
      '131009': 1, // Dori
      '131013': 1, // Thrór's Map
      '131015': 3, // Foe-hammer
      '131016': 3, // Goblin-cleaver
      '131018': 3, // Expecting Mischief
      '131019': 3, // Burglar Baggins
      '132007': 2, // Bifur (Ally)
      '132011': 3, // Ravens of the Mountain
      '132017': 2, // Expert Treasure-hunter
      '01073': 3, // Gandalf (Core)
      '01031': 1, // Beorn
      '01028': 3, // Veteran Axehand
      '01059': 2, // Erebor Hammersmith
      '01061': 2, // Miner of the Iron Hills
      '01034': 2, // Feint
      '01066': 2, // Secret Paths
      '01065': 2, // Radagast's Cunning
      '01063': 2, // Lore of Imladris
      '01042': 1, // Horn of Gondor
      '01039': 2, // Blade of Gondolin
      '01070': 2, // Protector of Lórien
      '01041': 2, // Dwarven Axe
      '01040': 1, // Citadel Plate (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },

  // =========================================================================
  // BLOCK 4: THE FELLOWSHIP OF THE RING BLOCK
  // =========================================================================
  {
    id: 'fotr-tbr-hobbits',
    name: 'The Black Riders: Hobbit Fellowship',
    description: 'Official Black Riders starter deck led by Sam Gamgee, Merry, and Pippin with Hobbit Cloak & Dagger of Westernesse.',
    block: 'The Fellowship of the Ring Block',
    expansion: 'The Black Riders',
    isStarterDeck: true,
    heroCodes: ['141002', '141003', '141004'], // Sam Gamgee, Merry, Pippin
    cardCounts: {
      '141006': 2, // Bill the Pony
      '141007': 2, // Barliman Butterbur
      '141008': 2, // Farmer Maggot
      '141009': 3, // Halfling Determination
      '141011': 3, // Take No Notice
      '141012': 3, // Frodo's Intuition
      '141013': 2, // Hobbit Cloak
      '141014': 2, // Dagger of Westernesse
      '141016': 2, // Elf-stone
      '01073': 3, // Gandalf
      '01031': 1, // Beorn
      '01014': 1, // Faramir
      '01062': 2, // Gléowine
      '01059': 2, // Erebor Hammersmith
      '01013': 2, // Guard of the Citadel
      '01060': 1, // Henamarth Riversong
      '01016': 3, // Snowbourn Scout
      '01025': 1, // Grim Resolve
      '01034': 2, // Feint
      '01066': 2, // Secret Paths
      '01023': 2, // Sneak Attack
      '01065': 2, // Radagast's Cunning
      '01070': 2, // Protector of Lórien
      '01042': 1, // Horn of Gondor
      '01026': 2, // Steward of Gondor (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'fotr-rd-leadership-lore',
    name: 'The Road Darkens: Leadership & Lore',
    description: 'Official Road Darkens starter deck led by Aragorn, Sam Gamgee, and Pippin with Elrond, Galadriel, and Elf-stone.',
    block: 'The Fellowship of the Ring Block',
    expansion: 'The Road Darkens',
    isStarterDeck: true,
    heroCodes: ['01001', '141002', '141004'], // Aragorn, Sam Gamgee, Pippin
    cardCounts: {
      '141006': 2, // Bill the Pony
      '141011': 2, // Take No Notice
      '141012': 2, // Frodo's Intuition
      '141013': 2, // Hobbit Cloak
      '141016': 3, // Elf-stone
      '142003': 2, // Galadriel (Ally)
      '142005': 3, // Elrond (Ally)
      '142010': 2, // Fellowship of the Ring
      '01014': 2, // Faramir
      '01058': 2, // Daughter of the Nimrodel
      '01017': 2, // Silverlode Archer
      '01062': 2, // Gléowine
      '01013': 3, // Guard of the Citadel
      '01059': 2, // Erebor Hammersmith
      '01061': 1, // Miner of the Iron Hills
      '01060': 1, // Henamarth Riversong
      '01016': 3, // Snowbourn Scout
      '01025': 1, // Grim Resolve
      '01023': 2, // Sneak Attack
      '01020': 2, // Ever Vigilant
      '01066': 2, // Secret Paths
      '01065': 2, // Radagast's Cunning
      '01026': 2, // Steward of Gondor
      '01027': 1, // Celebrían's Stone
      '01070': 2, // Protector of Lórien (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'fotr-rd-tactics-spirit',
    name: 'The Road Darkens: Tactics & Spirit',
    description: 'Official Road Darkens starter deck led by Gandalf Hero, Merry, and Fatty Bolger with Pipe and Flame of Anor combos.',
    block: 'The Fellowship of the Ring Block',
    expansion: 'The Road Darkens',
    isStarterDeck: true,
    heroCodes: ['142002', '141003', '141005'], // Gandalf, Merry, Fatty Bolger
    cardCounts: {
      '141008': 2, // Farmer Maggot
      '141009': 3, // Halfling Determination
      '141010': 3, // Smoke Rings
      '141012': 1, // Frodo's Intuition
      '141014': 2, // Dagger of Westernesse
      '141015': 3, // Hobbit Pipe
      '142004': 2, // Boromir (Ally)
      '142006': 2, // Bilbo Baggins (Ally)
      '142007': 3, // Flame of Anor
      '142008': 2, // Gandalf's Staff
      '142009': 2, // Wizard Pipe
      '01031': 1, // Beorn
      '01045': 2, // Northern Tracker
      '01044': 3, // Lórien Guide
      '01029': 3, // Gondorian Spearman
      '01028': 3, // Veteran Axehand
      '01043': 2, // Wandering Took
      '01046': 1, // The Galadhrim's Greeting
      '01050': 2, // A Test of Will
      '01048': 2, // Hasty Stroke
      '01034': 2, // Feint
      '01053': 1, // Dwarven Tomb
      '01051': 1, // Stand and Fight
      '01057': 1, // Unexpected Courage
      '01042': 1, // Horn of Gondor (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },

  // =========================================================================
  // BLOCK 5: THE TWO TOWERS BLOCK
  // =========================================================================
  {
    id: 'ttt-tos-leadership-spirit',
    name: 'Treason of Saruman: Leadership & Spirit',
    description: 'Official Treason of Saruman starter deck led by Gandalf, Théoden, and Théodred with Shadowfax and Herugrim.',
    block: 'The Two Towers Block',
    expansion: 'The Treason of Saruman',
    isStarterDeck: true,
    heroCodes: ['142002', '143002', '01002'], // Gandalf, Théoden, Théodred
    cardCounts: {
      '141006': 2, // Bill the Pony
      '142003': 2, // Galadriel (Ally)
      '142006': 2, // Bilbo Baggins (Ally)
      '142007': 3, // Flame of Anor
      '142008': 2, // Gandalf's Staff
      '142009': 2, // Wizard Pipe
      '143004': 2, // Gimli (Ally)
      '143007': 2, // Háma (Ally)
      '143010': 1, // Herugrim
      '143012': 1, // Helm! Helm!
      '143013': 2, // The Three Hunters
      '143014': 2, // Shadowfax
      '01014': 2, // Faramir
      '01045': 2, // Northern Tracker
      '01017': 2, // Silverlode Archer
      '01013': 2, // Guard of the Citadel
      '01043': 2, // Wandering Took
      '01016': 3, // Snowbourn Scout
      '01025': 1, // Grim Resolve
      '01020': 2, // Ever Vigilant
      '01050': 2, // A Test of Will
      '01048': 2, // Hasty Stroke
      '01051': 1, // Stand and Fight
      '01046': 2, // The Galadhrim's Greeting
      '01026': 2, // Steward of Gondor
      '01027': 1, // Celebrían's Stone
      '01057': 1, // Unexpected Courage (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ttt-tos-tactics-lore',
    name: 'Treason of Saruman: Tactics & Lore',
    description: 'Official Treason of Saruman starter deck led by Merry, Pippin, and Treebeard with Quickbeam, Entmoot, and Ent Draught.',
    block: 'The Two Towers Block',
    expansion: 'The Treason of Saruman',
    isStarterDeck: true,
    heroCodes: ['141003', '141004', '143003'], // Merry, Pippin, Treebeard
    cardCounts: {
      '141007': 1, // Barliman Butterbur
      '141008': 1, // Farmer Maggot
      '141009': 2, // Halfling Determination
      '141012': 3, // Frodo's Intuition
      '141014': 2, // Dagger of Westernesse
      '141016': 3, // Elf-stone
      '142004': 1, // Boromir (Ally)
      '142005': 3, // Elrond (Ally)
      '143005': 2, // Legolas (Ally)
      '143006': 3, // Quickbeam
      '143008': 1, // Arod
      '143009': 3, // Ent Draught
      '143011': 2, // Entmoot
      '01031': 1, // Beorn
      '01058': 2, // Daughter of the Nimrodel
      '01029': 3, // Gondorian Spearman
      '01062': 2, // Gléowine
      '01059': 2, // Erebor Hammersmith
      '01061': 2, // Miner of the Iron Hills
      '01060': 1, // Henamarth Riversong
      '01065': 2, // Radagast's Cunning
      '01066': 2, // Secret Paths
      '01034': 2, // Feint
      '01042': 1, // Horn of Gondor
      '01070': 2, // Protector of Lórien
      '01072': 1, // Self Preservation (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ttt-los-leadership-lore',
    name: 'The Land of Shadow: Leadership & Lore',
    description: 'Official Land of Shadow starter deck led by Sam Gamgee, Faramir, and Damrod featuring Ithilien Rangers and Traps.',
    block: 'The Two Towers Block',
    expansion: 'The Land of Shadow',
    isStarterDeck: true,
    heroCodes: ['141002', '144002', '144003'], // Sam Gamgee, Faramir, Damrod
    cardCounts: {
      '141006': 2, // Bill the Pony
      '141011': 1, // Take No Notice
      '141012': 2, // Frodo's Intuition
      '141013': 2, // Hobbit Cloak
      '142003': 2, // Galadriel (Ally)
      '142005': 2, // Elrond (Ally)
      '143004': 2, // Gimli (Ally)
      '144004': 2, // Anborn (Ally)
      '144005': 2, // Mablung (Ally)
      '144008': 1, // Staff of Lebethron
      '144009': 3, // Ambush
      '144011': 2, // Taste it Again!
      '144012': 2, // In the Shadows
      '144013': 2, // Speak Your Promise!
      '01073': 3, // Gandalf
      '01017': 2, // Silverlode Archer
      '01059': 2, // Erebor Hammersmith
      '01013': 2, // Guard of the Citadel
      '01060': 1, // Henamarth Riversong
      '01016': 3, // Snowbourn Scout
      '01025': 1, // Grim Resolve
      '01022': 1, // For Gondor!
      '01023': 2, // Sneak Attack
      '01066': 2, // Secret Paths
      '01026': 2, // Steward of Gondor
      '01070': 1, // Protector of Lórien
      '01069': 1, // Forest Snare (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },

  // =========================================================================
  // BLOCK 6: THE RETURN OF THE KING BLOCK
  // =========================================================================
  {
    id: 'rotk-fotw-leadership-lore',
    name: 'Flame of the West: Leadership & Lore',
    description: 'Official Flame of the West starter deck led by Faramir, Denethor, and Pippin with Halbarad and Ghân-buri-Ghân.',
    block: 'The Return of the King Block',
    expansion: 'The Flame of the West',
    isStarterDeck: true,
    heroCodes: ['144002', '01010', '141004'], // Faramir, Denethor, Pippin
    cardCounts: {
      '141011': 2, // Take No Notice
      '141016': 2, // Elf-stone
      '142003': 1, // Galadriel (Ally)
      '142005': 2, // Elrond (Ally)
      '143004': 1, // Gimli (Ally)
      '143006': 2, // Quickbeam
      '143013': 1, // The Three Hunters
      '144004': 1, // Anborn
      '144005': 2, // Mablung
      '144009': 2, // Ambush
      '144011': 2, // Taste it Again!
      '144012': 2, // In the Shadows
      '145006': 2, // Halbarad
      '145007': 2, // Ghân-buri-Ghân
      '145012': 1, // Roheryn
      '145013': 1, // Banner of Elendil
      '01073': 2, // Gandalf
      '01062': 2, // Gléowine
      '01059': 2, // Erebor Hammersmith
      '01013': 3, // Guard of the Citadel
      '01060': 1, // Henamarth Riversong
      '01016': 3, // Snowbourn Scout
      '01022': 2, // For Gondor!
      '01066': 2, // Secret Paths
      '01023': 2, // Sneak Attack
      '01026': 2, // Steward of Gondor
      '01027': 1, // Celebrían's Stone
      '01070': 2, // Protector of Lórien (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rotk-fotw-tactics-spirit',
    name: 'Flame of the West: Tactics & Spirit',
    description: 'Official Flame of the West starter deck led by Théoden, Éowyn (Tactics), and Merry with Pelennor Riders and Snowmane.',
    block: 'The Return of the King Block',
    expansion: 'The Flame of the West',
    isStarterDeck: true,
    heroCodes: ['143002', '145002', '141003'], // Théoden, Éowyn (FotW), Merry
    cardCounts: {
      '141008': 1, // Farmer Maggot
      '141014': 3, // Dagger of Westernesse
      '142004': 2, // Boromir (Ally)
      '142006': 2, // Bilbo Baggins (Ally)
      '143005': 2, // Legolas (Ally)
      '143007': 2, // Háma (Ally)
      '143010': 1, // Herugrim
      '143013': 1, // The Three Hunters
      '144006': 1, // Gamling
      '144007': 1, // Skinbark
      '144010': 2, // Snowmane
      '145004': 2, // Grimbold
      '145005': 1, // Prince Imrahil (Ally)
      '145008': 2, // Sterner than Steel
      '145009': 2, // Desperate Defense
      '145010': 1, // Golden Shield
      '145011': 1, // Livery of the Tower
      '145013': 1, // Banner of Elendil
      '01073': 2, // Gandalf
      '01030': 2, // Horseback Archer
      '01029': 3, // Gondorian Spearman
      '01028': 2, // Veteran Axehand
      '01043': 2, // Wandering Took
      '01046': 1, // The Galadhrim's Greeting
      '01034': 2, // Feint
      '01050': 2, // A Test of Will
      '01035': 2, // Quick Strike
      '01051': 2, // Stand and Fight
      '01057': 1, // Unexpected Courage
      '01042': 1, // Horn of Gondor (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rotk-mof-leadership-lore-tactics',
    name: 'Mountain of Fire: Hobbit Fellowship',
    description: 'Official Mountain of Fire starter deck led by Sam Gamgee, Merry, and Pippin with Rosie Cotton, Orc Disguise, and Friend of Friends.',
    block: 'The Return of the King Block',
    expansion: 'The Mountain of Fire',
    isStarterDeck: true,
    heroCodes: ['141002', '141003', '141004'], // Sam Gamgee, Merry, Pippin
    cardCounts: {
      '141006': 2, // Bill the Pony
      '141007': 1, // Barliman Butterbur
      '141009': 3, // Halfling Determination
      '141012': 3, // Frodo's Intuition
      '141013': 2, // Hobbit Cloak
      '141014': 3, // Dagger of Westernesse
      '141016': 2, // Elf-stone
      '142003': 2, // Galadriel (Ally)
      '142004': 1, // Boromir (Ally)
      '142005': 2, // Elrond (Ally)
      '142010': 2, // Fellowship of the Ring
      '143004': 1, // Gimli (Ally)
      '143005': 1, // Legolas (Ally)
      '143006': 1, // Quickbeam
      '144005': 2, // Mablung
      '144008': 1, // Staff of Lebethron
      '144011': 2, // Taste it Again!
      '144013': 2, // Speak Your Promise!
      '145006': 1, // Halbarad
      '145007': 1, // Ghân-buri-Ghân
      '146005': 2, // Rosie Cotton
      '146009': 2, // Orc Disguise
      '146012': 3, // Friend of Friends
      '01073': 3, // Gandalf
      '01060': 1, // Henamarth Riversong
      '01023': 2, // Sneak Attack
      '01034': 2, // Feint (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rotk-mof-leadership-spirit',
    name: 'Mountain of Fire: Captains of the West',
    description: 'Official Mountain of Fire starter deck led by Gandalf, Éomer, and Beregond marching on the Black Gate.',
    block: 'The Return of the King Block',
    expansion: 'The Mountain of Fire',
    isStarterDeck: true,
    heroCodes: ['142002', '146003', '145003'], // Gandalf, Éomer (MoF), Beregond (FotW)
    cardCounts: {
      '142003': 1, // Galadriel (Ally)
      '142006': 2, // Bilbo Baggins (Ally)
      '142007': 3, // Flame of Anor
      '142008': 3, // Gandalf's Staff
      '142009': 2, // Wizard Pipe
      '143004': 1, // Gimli (Ally)
      '143005': 1, // Legolas (Ally)
      '143007': 2, // Háma (Ally)
      '143013': 1, // The Three Hunters
      '143014': 2, // Shadowfax
      '144004': 1, // Anborn
      '145005': 1, // Prince Imrahil (Ally)
      '145006': 1, // Halbarad
      '145009': 3, // Desperate Defense
      '145013': 2, // Banner of Elendil
      '146006': 2, // Elfhelm (Ally)
      '146007': 2, // Elrohir (Ally)
      '146008': 2, // Elladan (Ally)
      '146010': 2, // Guthwinë
      '146011': 2, // Captains of the West
      '01014': 1, // Faramir
      '01013': 3, // Guard of the Citadel
      '01016': 3, // Snowbourn Scout
      '01050': 2, // A Test of Will
      '01051': 1, // Stand and Fight
      '01026': 2, // Steward of Gondor
      '01027': 1, // Celebrían's Stone
      '01057': 1, // Unexpected Courage (total 50)
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export interface DeckBlockGroup {
  block: string;
  decks: DeckDefinition[];
}

export function groupDecksByBlock(decks: DeckDefinition[]): DeckBlockGroup[] {
  const buckets = new Map<string, DeckDefinition[]>();
  for (const deck of decks) {
    const key = deck.block || 'Custom Decks';
    const list = buckets.get(key) || [];
    list.push(deck);
    buckets.set(key, list);
  }

  const orderedKeys = [
    ...DECK_BLOCK_ORDER.filter(b => buckets.has(b)),
    ...Array.from(buckets.keys()).filter(b => !DECK_BLOCK_ORDER.includes(b)),
  ];

  return orderedKeys.map(block => ({
    block,
    decks: buckets.get(block) || [],
  }));
}

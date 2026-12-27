import type { WatchClassId } from '../../domain/types.ts';

export type WatchEditionId =
  | 'chrono_anthracite'
  | 'diver_abyss_blue'
  | 'dress_obsidian'
  | 'chrono_salmon'
  | 'diver_bronze'
  | 'dress_night_sky'
  | 'chrono_rosegold_panda'
  | 'diver_emerald'
  | 'dress_champagne_gold'
  | 'chrono_stealth'
  | 'diver_signal_orange'
  | 'dress_burgundy'
  | 'chrono_meteorite'
  | 'diver_polar'
  | 'dress_ice_blue';

export interface WatchEditionSpec {
  id: WatchEditionId;
  watchClass: WatchClassId;
  name: string;
  reference: string;
  materialLabel: string;
  swatchHex: string;
  caseMetal:
    | 'steel'
    | 'platinum'
    | 'black'
    | 'bronze'
    | 'rosegold'
    | 'yellowgold';
  dialTheme:
    | 'anthracite'
    | 'panda'
    | 'salmon'
    | 'stealth'
    | 'meteorite'
    | 'abyss_blue'
    | 'emerald'
    | 'bronze_fume'
    | 'signal_orange'
    | 'polar'
    | 'obsidian'
    | 'champagne'
    | 'burgundy'
    | 'ice_blue'
    | 'night_sky';
  bezelTheme: 'black' | 'brown_gold' | 'navy' | 'emerald' | 'none';
  /** Tint of the brown alligator strap */
  leatherHex?: string;
  /** Strap dyed in this colour */
  strapHex?: string;
}

/** Classes alternate, so stepping through the list always brings a different watch. */
export const WATCH_EDITIONS: readonly WatchEditionSpec[] = [
  {
    id: 'chrono_anthracite',
    watchClass: 'chronograph',
    name: 'Calibre CS1 Anthracite',
    reference: 'Ref. CS1.904L',
    materialLabel: '904L Steel · Ceramic',
    swatchHex: '#252a35',
    caseMetal: 'steel',
    dialTheme: 'anthracite',
    bezelTheme: 'black',
  },
  {
    id: 'diver_abyss_blue',
    watchClass: 'diver',
    name: 'Abyss 300M Deep Blue',
    reference: 'Ref. 300.12B',
    materialLabel: '904L Steel · Navy Ceramic',
    swatchHex: '#15345c',
    caseMetal: 'steel',
    dialTheme: 'abyss_blue',
    bezelTheme: 'navy',
  },
  {
    id: 'dress_obsidian',
    watchClass: 'dress',
    name: 'Genève Obsidian',
    reference: 'Ref. 108.38S',
    materialLabel: 'Polished Steel · Alligator',
    swatchHex: '#1c202a',
    caseMetal: 'steel',
    dialTheme: 'obsidian',
    bezelTheme: 'none',
    leatherHex: '#3c261b',
  },
  {
    id: 'chrono_salmon',
    watchClass: 'chronograph',
    name: 'Calibre CS1 Salmon',
    reference: 'Ref. CS1.904S',
    materialLabel: '904L Steel · Salmon Dial',
    swatchHex: '#dc9477',
    caseMetal: 'steel',
    dialTheme: 'salmon',
    bezelTheme: 'black',
  },
  {
    id: 'diver_bronze',
    watchClass: 'diver',
    name: 'Abyss 300M Bronze',
    reference: 'Ref. 300.12Z',
    materialLabel: 'Bronze · Smoked Dial',
    swatchHex: '#7a4a22',
    caseMetal: 'bronze',
    dialTheme: 'bronze_fume',
    bezelTheme: 'brown_gold',
  },
  {
    id: 'dress_night_sky',
    watchClass: 'dress',
    name: 'Genève Night Sky',
    reference: 'Ref. 108.38N',
    materialLabel: 'Platinum · Aventurine Glass',
    swatchHex: '#16306c',
    caseMetal: 'platinum',
    dialTheme: 'night_sky',
    bezelTheme: 'none',
    strapHex: '#1c2c52',
  },
  {
    id: 'chrono_rosegold_panda',
    watchClass: 'chronograph',
    name: 'Calibre CS1 Rose Gold',
    reference: 'Ref. CS1.18R',
    materialLabel: '18k Rose Gold · Panda',
    swatchHex: '#d49a7a',
    caseMetal: 'rosegold',
    dialTheme: 'panda',
    bezelTheme: 'brown_gold',
  },
  {
    id: 'diver_emerald',
    watchClass: 'diver',
    name: 'Abyss 300M Emerald',
    reference: 'Ref. 300.12G',
    materialLabel: '904L Steel · Emerald Ceramic',
    swatchHex: '#0f4c3a',
    caseMetal: 'steel',
    dialTheme: 'emerald',
    bezelTheme: 'emerald',
  },
  {
    id: 'dress_champagne_gold',
    watchClass: 'dress',
    name: 'Genève Champagne Gold',
    reference: 'Ref. 108.18Y',
    materialLabel: '18k Yellow Gold · Silver Dial',
    swatchHex: '#d8b66c',
    caseMetal: 'yellowgold',
    dialTheme: 'champagne',
    bezelTheme: 'none',
    leatherHex: '#1a1817',
  },
  {
    id: 'chrono_stealth',
    watchClass: 'chronograph',
    name: 'Calibre CS1 Stealth',
    reference: 'Ref. CS1.904K',
    materialLabel: 'Black Steel · Black Dial',
    swatchHex: '#101215',
    caseMetal: 'black',
    dialTheme: 'stealth',
    bezelTheme: 'black',
  },
  {
    id: 'diver_signal_orange',
    watchClass: 'diver',
    name: 'Abyss 300M Signal Orange',
    reference: 'Ref. 300.12O',
    materialLabel: '904L Steel · Black Ceramic',
    swatchHex: '#ee6510',
    caseMetal: 'steel',
    dialTheme: 'signal_orange',
    bezelTheme: 'black',
  },
  {
    id: 'dress_burgundy',
    watchClass: 'dress',
    name: 'Genève Burgundy',
    reference: 'Ref. 108.18B',
    materialLabel: '18k Rose Gold · Guilloché Dial',
    swatchHex: '#6f1626',
    caseMetal: 'rosegold',
    dialTheme: 'burgundy',
    bezelTheme: 'none',
    strapHex: '#5a1a22',
  },
  {
    id: 'chrono_meteorite',
    watchClass: 'chronograph',
    name: 'Calibre CS1 Meteorite',
    reference: 'Ref. CS1.904M',
    materialLabel: '904L Steel · Meteorite Dial',
    swatchHex: '#8a919b',
    caseMetal: 'steel',
    dialTheme: 'meteorite',
    bezelTheme: 'black',
  },
  {
    id: 'diver_polar',
    watchClass: 'diver',
    name: 'Abyss 300M Polar',
    reference: 'Ref. 300.12W',
    materialLabel: '904L Steel · White Dial',
    swatchHex: '#eceeef',
    caseMetal: 'steel',
    dialTheme: 'polar',
    bezelTheme: 'black',
  },
  {
    id: 'dress_ice_blue',
    watchClass: 'dress',
    name: 'Genève Ice Blue',
    reference: 'Ref. 108.38P',
    materialLabel: 'Platinum · Guilloché Dial',
    swatchHex: '#aecbdb',
    caseMetal: 'platinum',
    dialTheme: 'ice_blue',
    bezelTheme: 'none',
    strapHex: '#2b4560',
  },
] as const;

export function getDefaultEditionForClass(
  watchClass: WatchClassId,
): WatchEditionSpec {
  return (
    WATCH_EDITIONS.find((e) => e.watchClass === watchClass) ?? WATCH_EDITIONS[0]
  );
}

export function getEditionById(
  id: WatchEditionId | undefined,
  fallbackClass: WatchClassId,
): WatchEditionSpec {
  if (id) {
    const found = WATCH_EDITIONS.find((e) => e.id === id);
    if (found) return found;
  }
  return getDefaultEditionForClass(fallbackClass);
}

/** How the fictional demo models look when nobody picked a finish */
const MODEL_LOOKS: Record<string, WatchEditionId> = {
  'Orbit Chronograph': 'chrono_anthracite',
  'Meridian Chronograph': 'chrono_meteorite',
  'Navigator Chronograph': 'chrono_stealth',
  'Regatta Timer': 'chrono_salmon',
  'Harbour 39': 'diver_abyss_blue',
  'Tideline GMT': 'diver_signal_orange',
  'Deepwater Date': 'diver_emerald',
  'Abyssal Automatic': 'diver_bronze',
  'Slimline Thirty-Eight': 'dress_champagne_gold',
  'Winter Field': 'dress_ice_blue',
  'Carré Louis': 'dress_burgundy',
  'Classic Sector': 'dress_night_sky',
};

/** The look of a watch in an order: the picked finish, else the look of its model, else of its class. */
export function getEditionForWatch({
  watchClass,
  finish,
  model,
}: {
  watchClass: WatchClassId;
  finish: string;
  model: string;
}): WatchEditionSpec {
  const known = (id: string | undefined) =>
    WATCH_EDITIONS.find((e) => e.id === id && e.watchClass === watchClass);
  return (
    known(finish) ??
    known(MODEL_LOOKS[model]) ??
    getDefaultEditionForClass(watchClass)
  );
}

/** The edition before or after this one, round the list. */
export function stepEdition(id: WatchEditionId, by: 1 | -1): WatchEditionSpec {
  const index = WATCH_EDITIONS.findIndex((e) => e.id === id);
  const { length } = WATCH_EDITIONS;
  return WATCH_EDITIONS[(index + by + length) % length];
}

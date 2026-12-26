import type { WatchClassId } from '../../domain/types.ts';

export type WatchEditionId =
  | 'chrono_anthracite'
  | 'chrono_rosegold_panda'
  | 'diver_abyss_blue'
  | 'diver_emerald'
  | 'dress_obsidian'
  | 'dress_champagne_gold';

export interface WatchEditionSpec {
  id: WatchEditionId;
  watchClass: WatchClassId;
  name: string;
  reference: string;
  materialLabel: string;
  swatchHex: string;
  caseMetal: 'steel' | 'rosegold' | 'yellowgold';
  dialTheme:
    | 'anthracite'
    | 'panda'
    | 'abyss_blue'
    | 'emerald'
    | 'obsidian'
    | 'champagne';
  bezelTheme: 'black' | 'brown_gold' | 'navy' | 'emerald' | 'none';
  leatherHex?: string;
}

export const WATCH_EDITIONS: readonly WatchEditionSpec[] = [
  {
    id: 'chrono_anthracite',
    watchClass: 'chronograph',
    name: 'Calibre 321 Anthracite',
    reference: 'Ref. 321.904L',
    materialLabel: '904L Steel · Ceramic',
    swatchHex: '#252a35',
    caseMetal: 'steel',
    dialTheme: 'anthracite',
    bezelTheme: 'black',
  },
  {
    id: 'chrono_rosegold_panda',
    watchClass: 'chronograph',
    name: 'Calibre 321 Rose Gold',
    reference: 'Ref. 321.18R',
    materialLabel: '18k Rose Gold · Panda',
    swatchHex: '#d49a7a',
    caseMetal: 'rosegold',
    dialTheme: 'panda',
    bezelTheme: 'brown_gold',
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
    id: 'dress_champagne_gold',
    watchClass: 'dress',
    name: 'Genève Patrimony Gold',
    reference: 'Ref. 108.18Y',
    materialLabel: '18k Yellow Gold · Silver Dial',
    swatchHex: '#d8b66c',
    caseMetal: 'yellowgold',
    dialTheme: 'champagne',
    bezelTheme: 'none',
    leatherHex: '#1a1817',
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

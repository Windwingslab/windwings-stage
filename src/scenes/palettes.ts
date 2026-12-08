import * as THREE from 'three';
import type { PaletteId } from '../types/signals';

export interface StagePalette {
  id: PaletteId;
  name: string;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  bgHex: string;
  primary: THREE.Color;
  secondary: THREE.Color;
  accent: THREE.Color;
  bg: THREE.Color;
}

export const STAGE_PALETTES: Record<PaletteId, StagePalette> = {
  windwings: {
    id: 'windwings',
    name: '风翮焰钢',
    primaryHex: '#FF5900',
    secondaryHex: '#A8BBD6',
    accentHex: '#FFD8BE',
    bgHex: '#0D0B0A',
    primary: new THREE.Color('#FF5900'),
    secondary: new THREE.Color('#A8BBD6'),
    accent: new THREE.Color('#FFD8BE'),
    bg: new THREE.Color('#0D0B0A'),
  },
  cyber: {
    id: 'cyber',
    name: '赛博紫青',
    primaryHex: '#00f5ff',
    secondaryHex: '#a855f7',
    accentHex: '#ff2a85',
    bgHex: '#04020c',
    primary: new THREE.Color('#00f5ff'),
    secondary: new THREE.Color('#a855f7'),
    accent: new THREE.Color('#ff2a85'),
    bg: new THREE.Color('#04020c'),
  },
  lava: {
    id: 'lava',
    name: '熔岩炽金',
    primaryHex: '#ff3b00',
    secondaryHex: '#e11d48',
    accentHex: '#ffd000',
    bgHex: '#0a0202',
    primary: new THREE.Color('#ff3b00'),
    secondary: new THREE.Color('#e11d48'),
    accent: new THREE.Color('#ffd000'),
    bg: new THREE.Color('#0a0202'),
  },
  aurora: {
    id: 'aurora',
    name: '极光绿蓝',
    primaryHex: '#00ffaa',
    secondaryHex: '#0ea5e9',
    accentHex: '#e0f2fe',
    bgHex: '#02080d',
    primary: new THREE.Color('#00ffaa'),
    secondary: new THREE.Color('#0ea5e9'),
    accent: new THREE.Color('#e0f2fe'),
    bg: new THREE.Color('#02080d'),
  },
  strobe: {
    id: 'strobe',
    name: '纯白频闪',
    primaryHex: '#F4F4F2',
    secondaryHex: '#8A8C8E',
    accentHex: '#FFFFFF',
    bgHex: '#060607',
    primary: new THREE.Color('#F4F4F2'),
    secondary: new THREE.Color('#8A8C8E'),
    accent: new THREE.Color('#FFFFFF'),
    bg: new THREE.Color('#060607'),
  },
};

export const PALETTE_LIST: StagePalette[] = [
  STAGE_PALETTES.windwings,
  STAGE_PALETTES.cyber,
  STAGE_PALETTES.lava,
  STAGE_PALETTES.aurora,
  STAGE_PALETTES.strobe,
];

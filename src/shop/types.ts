/** Contracts of "la previa". No three.js here: everything in this file can be unit tested and stored. */
import type { CutKind, FuelLoad, Piece } from '../shared/cuts';

export type FuelGood = 'quebracho' | 'comun' | 'humeda' | 'carbon' | 'diario' | 'astillas';
export type ExtraGood = 'sal' | 'pan' | 'lechuga' | 'tomate' | 'cebolla' | 'morron' | 'limon' | 'ajo' | 'perejil' | 'oregano' | 'aji' | 'vinagre' | 'chimichurri' | 'vino' | 'fernet' | 'cola' | 'hielo';
export type GoodId = FuelGood | ExtraGood;

/** What walks out of the door. `pieces` are the very specs that lay in the counter. */
export interface Purchase { pieces: Piece[]; fuel: FuelLoad; extras: Record<string, number>; spent: number; left: number; fiado: number; }
/** What Cacho remembers from one Sunday to the next. Save shop.memory() and pass it back in ShopOpts. */
export interface ShopMemory { visits: number; last: CutKind[]; forgot: ('sal' | 'pan' | 'fuego')[]; debt: number; /** What the barrio thinks of the cook, 0..100 (career fame); the butcher has heard. */ fame?: number; }
export type ShopQuality = 'alta' | 'media' | 'baja';
export interface ShopOpts { seed: number; budget?: number; guests?: number; quality: ShopQuality; memory?: ShopMemory; }
export const NO_MEMORY: ShopMemory = { visits: 0, last: [], forgot: [], debt: 0 };

/** Names of the sound hooks passed to `sfx`. */
export type ShopSfx = 'paso' | 'cuchillo' | 'sierra' | 'golpe_tabla' | 'balanza' | 'papel' | 'agarrar' | 'dejar' | 'bolsa' | 'plata' | 'cortina' | 'timbre' | 'gato' | 'radio' | 'ventilador' | 'heladera' | 'murmullo' | 'tiza';
export type SfxFn = (name: ShopSfx, x: number, y: number, z: number, gain: number, /** what is being said, for 'murmullo' */ text?: string) => void;

/** $ 12.350 */
export const pesos = (n: number): string => '$ ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** 1,250 kg / 480 g, the way a scale ticket says it */
export const kilos = (kg: number): string => (kg < 0.995 ? `${Math.round(kg * 100) * 10} g` : `${(Math.round(kg * 100) / 100).toFixed(2).replace('.', ',')} kg`);

import { noiseData, type NoiseId } from './noisedata';
import { fieldData } from './meatfield';
import { POSES, handData, type HandData, type PoseName } from './handmesh';
import type { CutSpec } from '../shared/cuts';

/** Number crunching that loading needs and that no picture waits for in the meantime. No three.js in here: it goes into a worker. */
export type Job = { k: 'noise'; id: NoiseId } | { k: 'field'; c: CutSpec } | { k: 'hand'; pose: PoseName };
export type JobData = Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer> | HandData;
export const doJob = (j: Job): JobData => (j.k === 'noise' ? noiseData(j.id) : j.k === 'field' ? fieldData(j.c) : handData(POSES[j.pose]));

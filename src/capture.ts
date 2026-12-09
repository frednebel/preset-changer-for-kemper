import { inRange, type Assignment, type Mode } from './midi';

const manufacturer = [0xf0, 0, 0x20, 0x33];
export const rigNameRequest = (productType: 0 | 2) => [...manufacturer, productType, 0x7f, 0x43, 0, 0, 1, 0xf7];

export type ProfilerMode = 'browser' | 'performance';

// PROFILER single-parameter readback for the operating mode (0x3FFD).
export const modeRequest = (productType: 0 | 2) => [...manufacturer, productType, 0x7f, 0x41, 0, 0x7f, 0x7d, 0xf7];

export function decodeProfilerMode(bytes: readonly number[]): ProfilerMode | undefined {
  if (bytes.length !== 13 || bytes[12] !== 0xf7 || manufacturer.some((byte, i) => byte !== bytes[i])
    || (bytes[4] !== 0 && bytes[4] !== 2) || !inRange(bytes[5], 0, 127)
    || bytes[6] !== 1 || bytes[7] !== 0 || bytes[8] !== 0x7f || bytes[9] !== 0x7d || bytes[10] !== 0) return;
  if (bytes[11] === 0) return 'browser';
  if (bytes[11] === 1) return 'performance';
}

export function decodeRigName(bytes: readonly number[]) {
  // PROFILER replies carry a product and device byte between the manufacturer and function.
  // Some implementations respond with the legacy product byte, others use 0x02.
  if (bytes.length < 12 || bytes.length > 112 || bytes.at(-1) !== 0xf7
    || manufacturer.some((byte, i) => byte !== bytes[i])
    || (bytes[4] !== 0 && bytes[4] !== 2) || !inRange(bytes[5], 0, 127)
    || bytes[6] !== 3 || bytes[7] !== 0 || bytes[8] !== 0 || bytes[9] !== 1) return;
  const name = bytes.slice(10, -1);
  const end = name.indexOf(0);
  const text = end === -1 ? name : name.slice(0, end);
  if (!text.length || !text.every((byte) => inRange(byte, 32, 126))) return;
  return String.fromCharCode(...text).trim() || undefined;
}

export function assignmentFromMidi(mode: Mode, program: number, bank?: number, firstBank = 1): Assignment | undefined {
  if (!inRange(program, 0, 127)) return;
  if (mode === 'browser') return { mode, program: program + 1, label: '' };
  if (mode === 'player' && program > 49) return;
  const address = mode === 'player' ? program : inRange(bank, firstBank, firstBank + 4)
    ? (bank - firstBank) * 128 + program : undefined;
  if (address === undefined || address > 624) return;
  const row = Math.floor(address / 5) + 1;
  const slot = address % 5 + 1;
  return mode === 'performance' ? { mode, performance: row, slot, label: '' }
    : { mode, playerBank: row, slot, label: '' };
}

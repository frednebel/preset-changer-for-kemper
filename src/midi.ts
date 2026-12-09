export const modes = ['performance', 'browser', 'player', 'player-iii'] as const;
export type Mode = typeof modes[number];
export type Assignment = { label: string } & (
  { mode?: 'performance'; performance: number; slot: number }
  | { mode: 'browser'; program: number }
  | { mode: 'player' | 'player-iii'; playerBank: number; slot: number }
);
export interface Settings { endpoint: string; channel: number; mode?: Mode; input?: string; firstBank?: 0 | 1; debounce?: number }
export const modeOf = (value: { mode?: Mode }): Mode => value.mode ?? 'performance';

export const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function midiAddress(performance: number, slot: number) {
  if (!inRange(performance, 1, 125) || !inRange(slot, 1, 5)) throw new Error('Choisis une Performance (1 à 125) et un Slot (1 à 5).');
  const index = (performance - 1) * 5 + slot - 1;
  return { bank: 1 + Math.floor(index / 128), program: index % 128 };
}
export function assignmentAddress(value: Assignment): { bank?: number; program: number } {
  switch (value.mode) {
    case 'browser':
      if (!inRange(value.program, 1, 128)) throw new Error('Choisis un Program Change de 1 à 128.');
      return { program: value.program - 1 };
    case 'player':
      if (!inRange(value.playerBank, 1, 10)) throw new Error('Choisis une banque Player de 1 à 10.');
      return { program: midiAddress(value.playerBank, value.slot).program };
    case 'player-iii':
      return midiAddress(value.playerBank, value.slot);
    default:
      return midiAddress(value.performance, value.slot);
  }
}

export function assignmentLabel(value: Assignment, language: 'en' | 'fr' = 'en') {
  switch (value.mode) {
    case 'browser': return 'Program Change ' + value.program;
    case 'player':
    case 'player-iii': return (language === 'fr' ? 'Banque Player ' : 'Player bank ') + value.playerBank + ' · Slot ' + value.slot;
    default: return 'Performance ' + value.performance + ' · Slot ' + value.slot;
  }
}
export class SelectionGate {
  private selection = '';
  private generation = 0;
  baseline(uids: readonly string[]): void {
    this.selection = this.key(uids);
    this.cancel();
  }
  observe(uids: readonly string[]): { uid: string; token: number } | undefined {
    const key = this.key(uids);
    if (key === this.selection) return;
    this.selection = key;
    this.cancel();
    if (uids.length === 1 && uids[0]) return { uid: uids[0], token: this.generation };
  }
  cancel(): void { ++this.generation; }
  manual(): number { this.cancel(); return this.generation; }
  current(token: number): boolean { return token === this.generation; }
  private key(uids: readonly string[]): string { return JSON.stringify([...uids].sort()); }
}

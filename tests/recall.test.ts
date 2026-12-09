import { describe, expect, it, vi } from 'vitest';
import { midiAddress } from '../src/midi';
import { Recall } from '../src/recall';

describe('Kemper Performance addressing', () => {
  it.each([[1, 1, 1, 0], [26, 3, 1, 127], [26, 4, 2, 0], [52, 2, 3, 0], [125, 5, 5, 112]])(
    'translates Performance %i Slot %i into bank %i and wire Program Change %i',
    (performance, slot, bank, program) => expect(midiAddress(performance, slot)).toEqual({ bank, program }),
  );
  it('rejects invalid addresses', () => {
    expect(() => midiAddress(126, 1)).toThrow();
    expect(() => midiAddress(1, 0)).toThrow();
  });
});

it('recalls the correct Kemper slot over the selected MIDI port and persists by project', async () => {
  const engine = new Luna.MockEngine();
  engine.addSession('demo', { tracks: ['Clean', 'Solo'] });
  engine.addMidiDevice('PROFILER Stage', { uid: 'kemper' });
  engine.addMidiDevice('Other device', { uid: 'other' });
  const luna = await Luna.connect({ port_: engine.port() });
  const app = new Recall(luna, () => {});
  try {
    await app.start();
    const [clean, solo] = app.session!.visibleTracks;
    const select = async (id: string) => {
      await app.session!.context.selectionTracks.set([id]);
      await engine.settled();
      await luna.settled();
    };
    await app.configure({ endpoint: 'PROFILER Stage', channel: 3 });
    await select(clean.id);
    await app.saveAssignment(clean.id, { performance: 26, slot: 4, label: 'Clean' });
    await app.saveAssignment(solo.id, { performance: 125, slot: 5, label: 'Solo' });
    expect(engine.midiSent).toHaveLength(0);
    await app.manual();
    expect(engine.midiSent.map(({ bytes }) => bytes)).toEqual([[0xb2, 32, 2], [0xc2, 0, 0]]);
    expect(engine.midiSent.every((event) => event.outputPortUid === app.port()?.outputPort?.uid.value)).toBe(true);
    await app.saveFlags({ auto: true });
    await select(solo.id);
    await vi.waitFor(() => expect(engine.midiSent).toHaveLength(4));
    expect(engine.midiSent.slice(2).map(({ bytes }) => bytes)).toEqual([[0xb2, 32, 5], [0xc2, 112, 0]]);
    const reopened = new Recall(luna, () => {});
    try {
      await reopened.start();
      expect(reopened.data.assignments[clean.id]).toEqual({ performance: 26, slot: 4, label: 'Clean' });
      expect(engine.midiSent).toHaveLength(4);
    } finally { reopened.dispose(); }
  } finally { app.dispose(); await luna.close(); }
});

it('honors Browser and Player levels and does not send mismatched assignments', async () => {
  const engine = new Luna.MockEngine();
  engine.addSession('compat', { tracks: ['Rig'] });
  engine.addMidiDevice('PROFILER', { uid: 'profiler' });
  const luna = await Luna.connect({ port_: engine.port() });
  const app = new Recall(luna, () => {});
  try {
    await app.start();
    const [track] = app.session!.visibleTracks;
    await app.session!.context.selectionTracks.set([track.id]);
    await engine.settled();
    await luna.settled();
    await app.configure({ endpoint: 'PROFILER', channel: 1, mode: 'browser' });
    await app.saveAssignment(track.id, { mode: 'browser', program: 128, label: '' });
    await app.manual();
    expect(engine.midiSent.map(({ bytes }) => bytes)).toEqual([[0xc0, 127, 0]]);
    await app.configure({ endpoint: 'PROFILER', channel: 1, mode: 'player' });
    expect(app.canRecall()).toBe(false);
    await app.manual();
    expect(engine.midiSent).toHaveLength(1);
    await expect(app.saveAssignment(track.id, { mode: 'player', playerBank: 11, slot: 1, label: '' })).rejects.toThrow();
    await app.saveAssignment(track.id, { mode: 'player', playerBank: 10, slot: 5, label: '' });
    await app.manual();
    expect(engine.midiSent[1].bytes).toEqual([0xc0, 49, 0]);
    await app.configure({ endpoint: 'PROFILER', channel: 1, mode: 'player-iii' });
    await app.saveAssignment(track.id, { mode: 'player-iii', playerBank: 125, slot: 5, label: '' });
    await app.manual();
    expect(engine.midiSent.slice(2).map(({ bytes }) => bytes)).toEqual([[0xb0, 32, 5], [0xc0, 112, 0]]);
  } finally { app.dispose(); await luna.close(); }
});

const profilerModeReply = (value: number) => [0xf0, 0, 0x20, 0x33, 2, 0, 1, 0, 0x7f, 0x7d, 0, value, 0xf7];

it('captures Bank Select and Program Change from the selected input, then reads the Rig name', async () => {
  const engine = new Luna.MockEngine();
  engine.addSession('capture', { tracks: ['Clean'] });
  const kemper = engine.addMidiDevice('PROFILER', { uid: 'kemper' });
  const foreign = engine.addMidiDevice('Other', { uid: 'other' });
  const luna = await Luna.connect({ port_: engine.port() });
  const app = new Recall(luna, () => {});
  try {
    await app.start();
    const [track] = app.session!.visibleTracks;
    await app.session!.context.selectionTracks.set([track.id]);
    await engine.settled();
    await luna.settled();
    await app.configure({ input: 'PROFILER', endpoint: 'PROFILER', channel: 3, mode: 'performance', firstBank: 0 });
    const capture = app.capture();
    await vi.waitFor(() => expect(engine.midiSent).toHaveLength(1));
    expect(engine.midiSent[0].sysex).toEqual([0xf0, 0, 0x20, 0x33, 2, 0x7f, 0x41, 0, 0x7f, 0x7d, 0xf7]);
    engine.receiveMidi(kemper, [profilerModeReply(1)]);
    await vi.waitFor(() => expect(app.status).toBe(app.text('waiting')));
    await engine.settled();
    await luna.settled();
    engine.receiveMidi(foreign, [[0xb2, 32, 0], [0xc2, 1, 0]]);
    engine.receiveMidi(kemper, [[0xb2, 32, 1], [0xc2, 0, 0]]);
    await vi.waitFor(() => expect(engine.midiSent).toHaveLength(2));
    expect(engine.midiSent[1].sysex).toEqual([0xf0, 0, 0x20, 0x33, 2, 0x7f, 0x43, 0, 0, 1, 0xf7]);
    await vi.waitFor(() => expect(engine.midiSent).toHaveLength(3), { timeout: 1500 });
    expect(engine.midiSent[2].sysex).toEqual([0xf0, 0, 0x20, 0x33, 0, 0x7f, 0x43, 0, 0, 1, 0xf7]);
    engine.receiveMidi(kemper, [[0xf0, 0, 0x20, 0x33, 2, 0x7f, 3, 0, 0, 1, 67, 108, 101, 97, 110, 0, 0xf7]]);
    await capture;
    expect(app.data.assignments[track.id]).toEqual({ mode: 'performance', performance: 26, slot: 4, label: 'Clean' });
    const cancelled = app.capture();
    app.stopCapture();
    await cancelled;
    expect(app.capturing).toBe(false);
    expect(app.data.assignments[track.id].label).toBe('Clean');
  } finally { app.dispose(); await luna.close(); }
});

it('defaults to English and restores the chosen language with a new controller', async () => {
  const engine = new Luna.MockEngine();
  engine.addSession('preferences', { tracks: ['Clean'] });
  const luna = await Luna.connect({ port_: engine.port() });
  const app = new Recall(luna, () => {});
  try {
    await app.start();
    expect(app.language).toBe('en');
    await app.setLanguage('fr');
    const reopened = new Recall(luna, () => {});
    try {
      await reopened.start();
      expect(reopened.language).toBe('fr');
      expect(reopened.text('capture')).toBe('Capturer le preset');
    } finally { reopened.dispose(); }
  } finally { app.dispose(); await luna.close(); }
});

it('stops promptly on a Program Change without a bank in Performance mode', async () => {
  const engine = new Luna.MockEngine();
  engine.addSession('missing-bank', { tracks: ['Clean'] });
  const kemper = engine.addMidiDevice('PROFILER', { uid: 'kemper' });
  const luna = await Luna.connect({ port_: engine.port() });
  const app = new Recall(luna, () => {});
  try {
    await app.start();
    await app.configure({ input: 'PROFILER', endpoint: 'PROFILER', channel: 1 });
    const [track] = app.session!.visibleTracks;
    await app.session!.context.selectionTracks.set([track.id]);
    await engine.settled();
    await luna.settled();
    const capture = app.capture();
    await vi.waitFor(() => expect(engine.midiSent).toHaveLength(1));
    expect(engine.midiSent[0].sysex).toEqual([0xf0, 0, 0x20, 0x33, 2, 0x7f, 0x41, 0, 0x7f, 0x7d, 0xf7]);
    engine.receiveMidi(kemper, [profilerModeReply(1)]);
    await vi.waitFor(() => expect(app.status).toBe(app.text('waiting')));
    await engine.settled();
    await luna.settled();
    engine.receiveMidi(kemper, [[0xc0, 0, 0]]);
    await vi.waitFor(() => expect(app.capturing).toBe(false), { timeout: 500 });
    await capture;
    expect(app.status).toBe(app.text('incompleteAddress'));
    expect(app.diagnostics().events.map(({ event }) => event)).toEqual([
      'PROFILER mode SysEx requested',
      'PROFILER mode SysEx received',
      'PROFILER mode detected · performance',
      'Capture started · performance · channel 1',
      'MIDI received · programChange · channel 1',
      'Capture stopped · incomplete or invalid address',
    ]);
    expect(app.data.assignments[track.id]).toBeUndefined();
  } finally { app.dispose(); await luna.close(); }
});


it('captures Browser addresses after detecting Browser with Performance saved as fallback', async () => {
  const engine = new Luna.MockEngine();
  engine.addSession('browser-detected', { tracks: ['Clean'] });
  const kemper = engine.addMidiDevice('PROFILER', { uid: 'kemper' });
  const luna = await Luna.connect({ port_: engine.port() });
  const app = new Recall(luna, () => {});
  try {
    await app.start();
    await app.configure({ endpoint: 'PROFILER', channel: 1, mode: 'performance' });
    const [track] = app.session!.visibleTracks;
    await app.session!.context.selectionTracks.set([track.id]);
    await engine.settled();
    await luna.settled();
    const capture = app.capture();
    await vi.waitFor(() => expect(engine.midiSent).toHaveLength(1));
    engine.receiveMidi(kemper, [profilerModeReply(0)]);
    await vi.waitFor(() => expect(app.status).toBe(app.text('waiting')));
    expect(app.diagnostics()).toMatchObject({ detectedMode: 'browser', settings: { mode: 'performance' } });
    await engine.settled();
    await luna.settled();
    engine.receiveMidi(kemper, [[0xc0, 12, 0]]);
    await vi.waitFor(() => expect(engine.midiSent).toHaveLength(2));
    engine.receiveMidi(kemper, [[0xf0, 0, 0x20, 0x33, 2, 0, 3, 0, 0, 1, 67, 0xf7]]);
    await capture;
    expect(app.data.assignments[track.id]).toEqual({ mode: 'browser', program: 13, label: 'C' });

    await app.detectMode();
    expect(app.diagnostics()).toMatchObject({ detectedMode: null, activeMode: 'performance' });
    expect(app.status).toBe(app.text('modeUnconfirmed'));
  } finally { app.dispose(); await luna.close(); }
});

it('reads the active Rig name for the entered address without waiting for Program Change', async () => {
  const engine = new Luna.MockEngine();
  engine.addSession('entered-address', { tracks: ['Clean'] });
  const kemper = engine.addMidiDevice('PROFILER', { uid: 'kemper' });
  const luna = await Luna.connect({ port_: engine.port() });
  const app = new Recall(luna, () => {});
  try {
    await app.start();
    await app.configure({ endpoint: 'PROFILER', channel: 1 });
    const [track] = app.session!.visibleTracks;
    await app.session!.context.selectionTracks.set([track.id]);
    await engine.settled();
    await luna.settled();
    const capture = app.capture({ mode: 'performance', performance: 6, slot: 1, label: '' });
    await vi.waitFor(() => expect(engine.midiSent).toHaveLength(1));
    expect(engine.midiSent[0].sysex).toEqual([0xf0, 0, 0x20, 0x33, 2, 0x7f, 0x43, 0, 0, 1, 0xf7]);
    engine.receiveMidi(kemper, [[0xf0, 0, 0x20, 0x33, 0, 0, 3, 0, 0, 1, 67, 0xf7]]);
    await capture;
    expect(app.data.assignments[track.id]).toEqual({ mode: 'performance', performance: 6, slot: 1, label: 'C' });
  } finally { app.dispose(); await luna.close(); }
});

import { strings, type Key, type Language } from './strings';
import { assignmentFromMidi, decodeProfilerMode, decodeRigName, modeRequest, rigNameRequest, type ProfilerMode } from './capture';
import { assignmentAddress, assignmentLabel, inRange, modeOf, modes, SelectionGate, type Assignment, type Settings } from './midi';

export const namespace = 'com.kemperrecall.performance';
const empty = () => ({ version: 1, assignments: {} as Record<string, Assignment>, auto: false, lock: true });

export class Recall {
  settings: Settings = { endpoint: '', channel: 1 };
  data = empty();
  session?: Luna.Session;
  busy = false;
  capturing = false;
  status = '';
  language: Language = 'en';
  lastSent?: Assignment;
  lastRead?: Assignment;
  private readonly events: { time: string; event: string }[] = [];
  text = (key: Key) => strings[this.language][key];
  private lifetime: Luna.Unsubscribe[] = [];
  private local: Luna.Unsubscribe[] = [];
  private tracks: Luna.Unsubscribe[] = [];
  private readonly gate = new SelectionGate();
  private readonly midi: Luna.SendMidi;
  private store?: Luna.StorageContext;
  private timer?: ReturnType<typeof setTimeout>;
  private revision = 0;
  private saving = false;
  private settingsWrite = false;
  private abortCapture?: () => void;
  private modeReading?: { mode: ProfilerMode; input: string; output: string };
  private queue: Promise<void> = Promise.resolve();

  constructor(readonly luna: Luna.Client, private readonly render: () => void) {
    this.midi = new Luna.SendMidi(luna);
  }

  async start() {
    const watch = this.luna.midiDevices.watch();
    this.lifetime.push(watch.release);
    const prefs = this.luna.preferences.context(namespace);
    const [, , saved, language] = await Promise.all([
      this.luna.sessions.ready(), watch.ready, prefs.get<Settings>('midi'), prefs.get<Language>('language'),
    ]);
    if (saved && typeof saved.endpoint === 'string' && inRange(saved.channel, 1, 16)) {
      this.settings = { ...saved, mode: modes.includes(modeOf(saved)) ? modeOf(saved) : 'performance' };
    }
    this.language = language === 'fr' ? 'fr' : 'en';
    this.lifetime.push(this.luna.sessions.focused.onChange(() => void this.bind()),
      this.luna.midiDevices.onChange(() => {
        if (!this.detectedMode()) this.modeReading = undefined;
        this.render();
      }),
      this.luna.status.onChange(() => { if (this.luna.status.value === 'connected') void this.bind(); else { this.modeReading = undefined; this.cancel(); } this.render(); }));
    await this.bind();
  }

  async setLanguage(language: Language) {
    await this.luna.preferences.context(namespace).set('language', language);
    this.language = language;
    this.status = '';
    this.render();
  }

  diagnostics() {
    return { session: this.session?.uid, track: this.selected()?.id, autoRecall: this.data.auto, recordingLock: this.data.lock,
      recordingBlocked: this.locked(), settings: this.settings, activeMode: this.activeMode(), detectedMode: this.detectedMode() ?? null, inputAvailable: !!this.input(), outputAvailable: !!this.port(),
      lastSent: this.lastSent, lastCaptured: this.lastRead, events: this.events };
  }

  private log(event: string) {
    this.events.push({ time: new Date().toISOString(), event });
    if (this.events.length > 50) this.events.shift();
  }

  private cancel() { this.gate.cancel(); clearTimeout(this.timer); this.abortCapture?.(); }
  private watchTrackNames(session: Luna.Session) {
    this.tracks.forEach((off) => off());
    this.tracks = session.visibleTracks.map((track) => track.name.onChange(this.render));
  }

  private async bind() {
    const revision = ++this.revision;
    this.cancel();
    this.local.forEach((off) => off());
    this.tracks.forEach((off) => off());
    this.tracks = [];
    this.local = [];
    this.store = undefined;
    this.session = undefined;
    this.saving = false;
    this.data = empty();
    this.status = '';
    this.render();
    const session = this.luna.sessions.current();
    if (!session) return;
    try {
      await session.ready();
      const store = session.storage.context(namespace);
      await store.load();
      if (revision !== this.revision) return;
      const saved = store.value<ReturnType<typeof empty>>('session', 'configuration').value;
      if (saved?.version === 1 && saved.assignments && typeof saved.assignments === 'object') this.data = saved;
      this.session = session;
      this.store = store;
      this.gate.baseline(session.context.selectionTracks.value ?? []);
      this.watchTrackNames(session);
      this.local = [
        session.context.selectionTracks.onChange(() => this.selectionChanged()),
        session.recordTakes.onChange(() => { if (this.locked()) this.cancel(); this.render(); }),
        session.tracks.onChange(() => { this.watchTrackNames(session); this.render(); }),
        session.name.onChange(this.render), session.readOnly.onChange(this.render),
      ];
    } catch (error) {
      if (revision === this.revision) this.status = String(error);
    }
    this.render();
  }

  selected() {
    const ids = this.session?.context.selectionTracks.value ?? [];
    return ids.length === 1 ? this.session?.visibleTracks.find(({ id }) => id === ids[0]) : undefined;
  }
  locked() { return this.data.lock && !!this.session?.recordTakes.items.length; }
  ports() { return this.luna.midiDevices.items.filter((port) => port.isPhysical && port.outputPort?.uid.value && port.name.value); }
  port() {
    const ports = this.ports().filter((port) => port.name.value === this.settings.endpoint);
    return ports.length === 1 && this.luna.status.value === 'connected' ? ports[0] : undefined;
  }
  canSave() { return !!this.store && !this.saving && !this.session?.readOnly.value; }
  canRecall() {
    const track = this.selected();
    const assignment = track && this.data.assignments[track.id];
    return !this.busy && !this.capturing && !this.saving && !this.settingsWrite && !this.locked() && !!this.port()
      && !!assignment && modeOf(assignment) === this.activeMode();
  }

  private selectionChanged() {
    const ids = this.session?.context.selectionTracks.value ?? [];
    const next = this.gate.observe(ids);
    if (this.capturing) this.abortCapture?.();
    clearTimeout(this.timer);
    if (!this.capturing && this.data.auto && next && this.data.assignments[next.uid] && !this.locked()) {
      const endpoint = this.port()?.outputPort?.uid.value;
      if (endpoint) this.timer = setTimeout(() => {
        if (endpoint === this.port()?.outputPort?.uid.value) void this.recall(next.uid, next.token, true);
      }, inRange(this.settings.debounce, 0, 1000) ? this.settings.debounce : 75);
    }
    this.render();
  }

  manual() {
    const selection = this.selected();
    if (!selection || !this.canRecall()) return Promise.resolve();
    clearTimeout(this.timer);
    return this.recall(selection.id, this.gate.manual(), false);
  }

  private recall(uid: string, token: number, automatic: boolean) {
    const assignment = this.data.assignments[uid];
    const session = this.session;
    const port = this.port();
    const settings = this.settings;
    const endpoint = port?.outputPort?.uid.value;
    const current = () => this.gate.current(token) && this.session === session && this.luna.sessions.current() === session
      && this.selected()?.id === uid && this.data.assignments[uid] === assignment && !this.saving && !this.settingsWrite
      && this.settings === settings && this.port()?.outputPort?.uid.value === endpoint && !this.locked()
      && (!automatic || this.data.auto) && !!assignment && modeOf(assignment) === this.activeMode();
    const run = async () => {
      if (this.busy || this.capturing || !assignment || !port || !endpoint || !current()) return;
      this.busy = true;
      this.status = '';
      this.render();
      try {
        const { bank, program } = assignmentAddress(assignment);
        const channel = settings.channel - 1;
        if (bank !== undefined) {
          const bankValue = bank - 1 + (settings.firstBank ?? 1);
          await this.midi.sendControllerToOutput(port, 32, bankValue, channel);
          this.log('Bank Select LSB');
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        if (!current()) return;
        await this.midi.sendProgramChangeToOutput(port, program, undefined, undefined, channel);
        this.lastSent = assignment;
        this.log('Program Change');
        this.status = this.text('sent') + ' · ' + assignmentLabel(assignment, this.language);
      } catch (error) { this.status = String(error); }
      finally { this.busy = false; this.render(); }
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }

  inputs() {
    return this.luna.midiDevices.items.filter((port) => port.isPhysical && port.inputPort?.uid.value && port.name.value);
  }

  private input() {
    const name = this.settings.input || this.settings.endpoint;
    const matches = this.inputs().filter((port) => port.name.value === name);
    return matches.length === 1 && this.luna.status.value === 'connected' ? matches[0] : undefined;
  }

  detectedMode() {
    const reading = this.modeReading;
    if (reading && this.input()?.inputPort?.uid.value === reading.input
      && this.port()?.outputPort?.uid.value === reading.output) return reading.mode;
  }

  activeMode() { return this.detectedMode() ?? modeOf(this.settings); }

  canDetectMode() {
    const mode = modeOf(this.settings);
    return (mode === 'performance' || mode === 'browser') && !!this.input() && !!this.port()
      && !this.busy && !this.capturing && !this.settingsWrite && !this.saving && !this.locked();
  }

  private async probeMode(input: Luna.MidiDevice, output: Luna.MidiDevice, current: () => boolean) {
    const inputUid = input.inputPort?.uid.value;
    const outputUid = output.outputPort?.uid.value;
    if (!inputUid || !outputUid) return;
    this.modeReading = undefined;
    let replies = 0;
    for (const product of [2, 0] as const) {
      if (!current()) return;
      const request = modeRequest(product);
      const mode = await this.waitForMidi(input, 450, (message) => {
        if (!message.sysex || !current()) return;
        ++replies;
        const decoded = decodeProfilerMode(message.sysex);
        if (replies <= 3 || decoded) this.log(decoded ? 'PROFILER mode SysEx received' : 'Other SysEx received during mode query');
        return decoded;
      }, true, async () => {
        this.log('PROFILER mode SysEx requested');
        try { await this.midi.sendSysExToOutput(output, request); }
        catch (error) {
          this.log('PROFILER mode SysEx send failed · ' + String(error));
          throw error;
        }
      });
      if (!current() || input.inputPort?.uid.value !== inputUid || output.outputPort?.uid.value !== outputUid) return;
      if (mode) {
        this.modeReading = { mode, input: inputUid, output: outputUid };
        this.log('PROFILER mode detected · ' + mode);
        return mode;
      }
    }
    this.log('PROFILER mode unconfirmed · ' + replies + ' SysEx replies · manual mode ' + modeOf(this.settings));
  }

  async detectMode() {
    const input = this.input();
    const output = this.port();
    if (!input || !output || !this.canDetectMode()) return;
    const settings = this.settings;
    this.cancel();
    const token = this.gate.manual();
    this.busy = true;
    const current = () => this.gate.current(token) && this.settings === settings
      && this.input() === input && this.port() === output && !this.locked();
    this.status = this.text('detectingMode');
    this.render();
    try {
      const mode = await this.probeMode(input, output, current);
      this.status = current() ? this.text(mode ? 'modeChecked' : 'modeUnconfirmed') : this.text('cancelled');
    } finally { this.busy = false; this.render(); }
  }

  canCapture() {
    return !!this.selected() && !!this.input() && !!this.port() && this.canSave() && !this.busy && !this.capturing && !this.settingsWrite && !this.locked();
  }

  stopCapture() {
    this.cancel();
  }

  private waitForMidi<T>(input: Luna.MidiDevice, timeout: number, decode: (message: Luna.MidiInputMessage) => T | undefined,
    sysex = false, send?: () => Promise<void>): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      let off: Luna.Unsubscribe | undefined;
      let finished = false;
      const finish = (value?: T) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        off?.();
        this.abortCapture = undefined;
        resolve(value);
      };
      const timer = setTimeout(finish, timeout);
      this.abortCapture = () => finish();
      try {
        off = new Luna.MidiInput(this.luna).listen(input, (message) => {
          const value = decode(message);
          if (value !== undefined) finish(value);
        }, { sysex, onGap: () => finish() });
        void send?.().catch(() => finish());
      } catch (error) {
        clearTimeout(timer);
        off?.();
        this.abortCapture = undefined;
        reject(error);
      }
    });
  }

  async capture(entered?: Assignment) {
    const input = this.input();
    const output = this.port();
    const track = this.selected();
    const session = this.session;
    if (!input || !output || !track || !this.canCapture()) throw new Error(this.text('captureSetup'));
    const settings = this.settings;
    const fallback = modeOf(settings);
    if (entered) {
      if (modeOf(entered) !== this.activeMode()) throw new Error(this.text('mismatch'));
      assignmentAddress(entered);
    }
    this.cancel();
    const token = this.gate.manual();
    this.capturing = true;
    const current = () => this.gate.current(token) && this.settings === settings && this.input() === input && this.port() === output
      && this.session === session && this.luna.sessions.current() === session && this.selected()?.id === track.id && !this.locked();
    try {
      if (!entered && (fallback === 'performance' || fallback === 'browser')) {
        this.status = this.text('detectingMode');
        this.render();
        await this.probeMode(input, output, current);
        if (!current()) { this.status = this.text('cancelled'); return; }
      }
      const mode = this.activeMode();
      this.log(entered ? 'Reading Rig name for entered address · ' + assignmentLabel(entered, this.language)
        : 'Capture started · ' + mode + ' · channel ' + settings.channel);
      this.status = this.text(entered ? 'reading' : 'waiting');
      this.render();
      let bank: number | undefined;
      let bankTime = -Infinity;
      let messagesReceived = 0;
      const address = entered ?? await this.waitForMidi(input, 8000, (message) => {
        if (!current()) return;
        ++messagesReceived;
        const programChange = message.type === 'programChange';
        const bankSelect = message.type === 'controlChange' && message.data1 === 32;
        if (programChange || bankSelect || messagesReceived <= 3) {
          this.log('MIDI received · ' + message.type + ' · channel ' + (message.channel + 1));
        }
        if (message.channel !== settings.channel - 1) return;
        if (message.type === 'controlChange' && message.data1 === 32) {
          bank = message.data2;
          bankTime = message.time;
        }
        if (message.type === 'programChange') {
          return assignmentFromMidi(mode, message.data1, message.time - bankTime <= 1500 ? bank : undefined, settings.firstBank ?? 1) ?? null;
        }
      });
      if (!current()) {
        this.log('Capture cancelled before address');
        this.status = this.text('cancelled');
        return;
      }
      if (!address) {
        this.log(address === null ? 'Capture stopped · incomplete or invalid address'
          : 'Capture timed out · ' + messagesReceived + ' MIDI messages received');
        this.status = this.text(address === null ? 'incompleteAddress' : messagesReceived ? 'noAddress' : 'noMidi');
        return;
      }
      this.log('Capture address received · ' + assignmentLabel(address, this.language));
      this.status = this.text('reading');
      this.render();
      // Wait until the unit has switched Rigs, then try the two observed product headers.
      const switched = Symbol('rig changed');
      let name: string | typeof switched | undefined;
      let sawSysEx = false;
      for (const [product, settle, timeout] of [[2, entered ? 0 : 120, 650], [0, 0, 850]] as const) {
        name = await this.waitForMidi(input, timeout, (message) => {
          if (message.type === 'programChange' && message.channel === settings.channel - 1) return switched;
          if (!message.sysex) return;
          const decoded = decodeRigName(message.sysex);
          if (!sawSysEx || decoded) this.log(decoded ? 'Rig name SysEx received' : 'Other SysEx received during name query');
          sawSysEx = true;
          return decoded;
        }, true, async () => {
          if (settle) await new Promise((resolve) => setTimeout(resolve, settle));
          if (!current()) return;
          const request = rigNameRequest(product);
          try {
            await this.midi.sendSysExToOutput(output, request);
            this.log('Rig name SysEx requested');
          } catch (error) {
            this.log('Rig name SysEx send failed · ' + String(error));
            throw error;
          }
        });
        if (name || !current()) break;
      }
      if (!name && current()) this.log(sawSysEx ? 'No matching Rig name response' : 'No SysEx received during name query');
      if (!current() || name === switched) { this.status = this.text('cancelled'); return; }
      if (entered && !name) { this.status = this.text('noRigName'); return; }
      const captured = { ...address, label: name ?? '' };
      await this.saveAssignment(track.id, captured);
      this.lastRead = captured;
      this.log('Capture · ' + assignmentLabel(captured, this.language));
      this.status = this.text('captured') + ' · ' + assignmentLabel(address, this.language) + (name ? ' · ' + name : ' · ' + this.text('capturedWithoutName'));
    } finally { this.capturing = false; this.render(); }
  }

  async saveAssignment(uid: string, value?: Assignment) {
    if (!this.session?.visibleTracks.some((track) => track.id === uid)) throw new Error(this.text('noTrack'));
    if (value) {
      if (modeOf(value) !== this.activeMode()) throw new Error(this.text('mismatch'));
      assignmentAddress(value);
    }
    const assignments = { ...this.data.assignments };
    if (value) assignments[uid] = value;
    else delete assignments[uid];
    await this.save({ ...this.data, assignments });
  }

  async saveFlags(flags: { auto?: boolean; lock?: boolean }) { await this.save({ ...this.data, ...flags }); }
  private async save(next: typeof this.data) {
    const store = this.store;
    if (!store || !this.canSave()) throw new Error(this.text('cannotSave'));
    this.cancel();
    this.saving = true;
    this.render();
    try {
      if (store.value('session', 'configuration').value === undefined) await store.add('session', 'configuration', next);
      else await store.set('session', 'configuration', next);
      if (this.store === store) { this.data = next; this.status = this.text('saved'); }
    } finally { if (this.store === store) { this.saving = false; this.render(); } }
  }

  async configure(next: Settings) {
    if (!inRange(next.channel, 1, 16) || !modes.includes(modeOf(next)) || (next.debounce !== undefined && !inRange(next.debounce, 0, 1000))) throw new Error(this.text('invalidMidi'));
    if (this.settingsWrite) throw new Error(this.text('settingsBusy'));
    this.cancel();
    this.settingsWrite = true;
    try {
      await this.luna.preferences.context(namespace).set('midi', next);
      this.modeReading = undefined;
      this.settings = next;
      this.status = this.text('midiSaved');
    } finally { this.settingsWrite = false; this.render(); }
  }

  dispose() {
    ++this.revision;
    this.cancel();
    for (const off of [...this.lifetime, ...this.local, ...this.tracks]) off();
  }
}

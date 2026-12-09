import { strings, type Key, type Language } from './strings';
import { assignmentLabel, modeOf, type Assignment, type Mode } from './midi';
import { Recall } from './recall';

function get<T extends HTMLElement = HTMLElement>(id: string) { return document.getElementById(id) as T; }
const port = get<HTMLSelectElement>('port');
const input = get<HTMLSelectElement>('input-port');
const firstBank = get<HTMLSelectElement>('first-bank');
const channel = get<HTMLSelectElement>('channel');
const deviceMode = get<HTMLSelectElement>('device-mode');
const slot = get<HTMLSelectElement>('slot');
const performance = get<HTMLInputElement>('performance');
const label = get<HTMLInputElement>('label');
const auto = get<HTMLInputElement>('auto');
const lock = get<HTMLInputElement>('lock');
let app: Recall | undefined;
let formTrack: string | undefined;
let formSession: Luna.Session | undefined;
let formValue: object | undefined;
let formMode: Mode | undefined;
let midiSettings: object | undefined;
const languageMenu = get<HTMLSelectElement>('language');
const filter = get<HTMLInputElement>('filter');
const debounce = get<HTMLInputElement>('debounce');
const diagnosticsDialog = get<HTMLDialogElement>('diagnostics-dialog');
const t = (key: Key) => (app?.language ? strings[app.language] : strings.en)[key];

for (let n = 1; n <= 16; n++) channel.add(new Option(String(n), String(n)));
for (let n = 1; n <= 5; n++) slot.add(new Option(String(n), String(n)));

function run(action: () => Promise<unknown>) {
  void action().catch((error) => { get('status').textContent = error instanceof Error ? error.message : String(error); });
}

function render() {
  const language = app?.language ?? 'en';
  document.documentElement.lang = language;
  languageMenu.value = language;
  languageMenu.setAttribute('aria-label', t('language'));
  for (const element of document.querySelectorAll<HTMLElement>('[data-t]')) {
    if (element.id !== 'project') element.textContent = t(element.dataset.t as Key);
  }
  for (const [id, key] of Object.entries({port:'output', 'input-port':'input', 'device-mode':'deviceMode', channel:'channel',
    'first-bank':'firstBank', filter:'filter'} as const)) get(id).setAttribute('aria-label', t(key));
  filter.placeholder = t('filter');
  label.placeholder = t('optional');
  const track = app?.selected();
  const saved = track && app?.data.assignments[track.id];
  const edit = Boolean(track && app?.canSave() && !app.capturing);
  const ports = app?.ports() ?? [];
  const previous = midiSettings === app?.settings ? port.value : app?.settings.endpoint;
  const names = [...new Set(ports.map((p) => p.name.value!))];
  if (previous && !names.includes(previous)) names.push(previous);
  port.replaceChildren(new Option(t('chooseOutput'), ''), ...names.map((name) =>
    new Option(ports.some((p) => p.name.value === name) ? name : name + ' (' + t('offline') + ')', name)));
  port.value = previous ?? '';
  const selectedInput = (midiSettings === app?.settings ? input.value : app?.settings.input) ?? '';
  const inputs = [...new Set(app?.inputs().map((item) => item.name.value!) ?? [])];
  if (selectedInput && !inputs.includes(selectedInput)) inputs.push(selectedInput);
  input.replaceChildren(new Option(t('sameInput'), ''), ...inputs.map((name) => new Option(name, name)));
  input.value = selectedInput;
  const mode = app?.activeMode() ?? 'performance';
  if (midiSettings !== app?.settings) {
    channel.value = String(app?.settings.channel ?? 1);
    deviceMode.value = modeOf(app?.settings ?? {});
    firstBank.value = String(app?.settings.firstBank ?? 1);
    debounce.value = String(app?.settings.debounce ?? 75);
  }
  midiSettings = app?.settings;
  get('project').textContent = app?.session?.name.value ?? t('openSession');
  const modeName = mode === 'performance' ? t('performance') : mode === 'browser' ? 'Browser'
    : t(mode === 'player' ? 'playerI' : 'playerIII');
  get('port-status').textContent = app?.port() ? t(app.detectedMode() ? 'modeDetected' : 'modeFallback') + ' · ' + modeName : t('choosePort');
  const compatible = !saved || modeOf(saved) === mode;
  const title = track ? track.name.value ?? track.id : t('selectTrack');
  get('track').textContent = compatible ? title : title + ' · ' + t('mismatch');
  get('address-label').textContent = mode === 'performance' ? t('performance') : mode === 'browser' ? t('program') : t('playerBank');
  performance.max = mode === 'browser' ? '128' : mode === 'player' ? '10' : '125';
  get('slot-field').hidden = mode === 'browser';
  if (formTrack !== track?.id || formSession !== app?.session || formValue !== saved || formMode !== mode) {
    formTrack = track?.id;
    formSession = app?.session;
    formValue = saved;
    formMode = mode;
    const value = compatible ? saved : undefined;
    performance.value = String(value ? 'program' in value ? value.program : 'playerBank' in value ? value.playerBank : value.performance : '');
    slot.value = String(value && 'slot' in value ? value.slot : 1);
    label.value = value?.label ?? '';
  }
  for (const control of get('assignment-form').querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button')) control.disabled = !edit;
  auto.checked = app?.data.auto ?? false;
  lock.checked = app?.data.lock ?? true;
  auto.disabled = lock.disabled = !app?.canSave() || app.capturing;
  get<HTMLButtonElement>('capture').disabled = !app?.canCapture();
  get('cancel-capture').hidden = !app?.capturing;
  get<HTMLButtonElement>('recall').disabled = !app?.canRecall();
  get<HTMLButtonElement>('remove').disabled = !edit || !saved;
  const session = app?.session;
  const rows = (session?.visibleTracks ?? []).filter((item) =>
    (item.name.value ?? item.id).toLowerCase().includes(filter.value.trim().toLowerCase())).map((item) => {
    const row = document.createElement('tr');
    if (item.id === track?.id) row.className = 'selected';
    const name = document.createElement('button');
    name.type = 'button';
    name.textContent = item.name.value ?? item.id;
    name.onclick = () => { if (session) run(() => session.context.selectionTracks.set([item.id])); };
    row.insertCell().append(name);
    const assigned = app?.data.assignments[item.id];
    for (const value of [assigned && assignmentLabel(assigned, language), assigned?.label]) row.insertCell().textContent = value ? String(value) : '—';
    return row;
  });
  get('tracks').replaceChildren(...rows);
  get('last-state').textContent = [
    app?.lastRead && t('lastRead') + ' · ' + assignmentLabel(app.lastRead, language),
    app?.lastSent && t('lastSent') + ' · ' + assignmentLabel(app.lastSent, language),
  ].filter(Boolean).join('  |  ');
  if (diagnosticsDialog.open) paintDiagnostics();
  get('status').textContent = app?.locked() ? t('locked') : app?.status ?? '';
}

get<HTMLFormElement>('midi-form').onsubmit = (event) => {
  event.preventDefault();
  if (app) run(async () => {
    await app!.configure({ endpoint: port.value, input: input.value, channel: Number(channel.value), mode: deviceMode.value as Mode, firstBank: firstBank.value === '0' ? 0 : 1, debounce: debounce.valueAsNumber });
    await app!.detectMode();
  });
};
get('refresh').onclick = () => {
  if (app) run(async () => {
    await app!.luna.midiDevices.reload();
    await app!.detectMode();
  });
};
function enteredAddress(): Assignment {
  const mode = app?.activeMode() ?? 'performance';
  const number = performance.valueAsNumber;
  const common = { label: label.value.trim() };
  const addressedSlot = Number(slot.value);
  return mode === 'browser' ? { ...common, mode, program: number }
    : mode === 'performance' ? { ...common, mode, performance: number, slot: addressedSlot }
    : { ...common, mode, playerBank: number, slot: addressedSlot };
}

get<HTMLFormElement>('assignment-form').onsubmit = (event) => {
  event.preventDefault();
  const track = app?.selected();
  if (track) run(() => app!.saveAssignment(track.id, enteredAddress()));
};
get('capture').onclick = () => {
  if (!app) return;
  if ((performance.value || performance.validity.badInput) && !performance.reportValidity()) return;
  run(() => app!.capture(performance.value ? enteredAddress() : undefined));
};
get('cancel-capture').onclick = () => app?.stopCapture();
get('remove').onclick = () => {
  const track = app?.selected();
  if (track) run(() => app!.saveAssignment(track.id));
};
get('recall').onclick = () => { if (app) run(() => app!.manual()); };
auto.onchange = () => { if (app) run(() => app!.saveFlags({ auto: auto.checked })); };
lock.onchange = () => { if (app) run(() => app!.saveFlags({ lock: lock.checked })); };

languageMenu.onchange = () => { if (app) run(() => app!.setLanguage(languageMenu.value as Language)); };
filter.oninput = render;
function paintDiagnostics() {
  get('diagnostics-data').textContent = JSON.stringify(app?.diagnostics() ?? {}, null, 2);
}
get('diagnostics-open').onclick = () => {
  paintDiagnostics();
  get('diagnostics-status').textContent = '';
  diagnosticsDialog.showModal();
};
get('diagnostics-close').onclick = () => diagnosticsDialog.close();
get('diagnostics-copy').onclick = () => {
  void navigator.clipboard.writeText(get('diagnostics-data').textContent ?? '').then(
    () => { get('diagnostics-status').textContent = t('copied'); },
    () => { get('diagnostics-status').textContent = t('copyFailed'); },
  );
};

async function start() {
  render();
  const luna = await Luna.connect();
  app = new Recall(luna, render);
  await app.start();
  await app.detectMode();
}
run(start);
window.addEventListener('pagehide', () => app?.dispose(), { once: true });

// Sintonia no navegador: a mesma tela dos apps (app/.../ui e desktop/.../ui), com o som gerado
// por engine.js num AudioWorklet. Abrir com ?mudo testa tudo sem som (o motor roda e a saída fica zerada).
import { PIX } from './pix.js';
import * as uso from './uso.js';

// Repositório no GitHub ("conta/repositório") de onde se baixa a versão mais nova dos apps.
const REPO = 'neurointegrativa/sintonia';

const MUDO = new URLSearchParams(location.search).has('mudo');
// Navegador de dentro do Instagram ou do Facebook: toca, mas não instala.
const IN_APP = /Instagram|FBAN|FBAV|FB_IAB/.test(navigator.userAgent);
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const SUPPORTED = window.isSecureContext && 'AudioWorkletNode' in window;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

// Ícones de traço fino, 24×24, os mesmos de ui/Icons.kt. Lua, vento e fones seguem o Feather Icons (MIT).
const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const ICONS = {
  play: ['M8 5.5v13l10.5-6.5z'],
  pause: ['M7 5h3.2v14H7z', 'M13.8 5H17v14h-3.2z'],
  timer: [circle(12, 12, 9), 'M12 7.5V12l3 2'],
  waves: ['M3 9q2.25-2.5 4.5 0t4.5 0t4.5 0t4.5 0', 'M3 15q2.25-2.5 4.5 0t4.5 0t4.5 0t4.5 0'],
  info: [circle(12, 12, 9), 'M12 16v-4.5', 'M12 8h.01'],
  heart: [
    'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z',
  ],
  copy: [
    'M11 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z',
    'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  ],
  check: ['M20 6L9 17l-5-5'],
  headphones: [
    'M3 18v-6a9 9 0 0 1 18 0v6',
    'M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z',
    'M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z',
  ],
  moon: ['M21 12.79A9 9 0 1 1 11.21 3A7 7 0 0 0 21 12.79z'],
  wind: ['M9.59 4.59A2 2 0 1 1 11 8H2', 'M12.59 19.41A2 2 0 1 0 14 16H2', 'M17.73 7.73A2.5 2.5 0 1 1 19.5 12H2'],
  lotus: [
    'M12 4.5c2 2.2 2.6 6.6 0 11c-2.6-4.4-2-8.8 0-11z',
    'M12 15.5c-3.8-.2-7-2.6-7.8-6.3c3.1.2 6 2.4 7.8 6.3z',
    'M12 15.5c3.8-.2 7-2.6 7.8-6.3c-3.1.2-6 2.4-7.8 6.3z',
    'M5 19.5h14',
  ],
  target: [circle(12, 12, 9), circle(12, 12, 5), circle(12, 12, 1.2)],
  download: ['M12 4v11', 'M7.5 10.5L12 15l4.5-4.5', 'M5 19.5h14'],
};

function icon(name) {
  const filled = name === 'play' || name === 'pause';
  const paths = ICONS[name].map((d) => `<path d="${d}"/>`).join('');
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${filled ? 1.5 : 1.8}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

// Camadas e faixas: a mesma lista de core/.../model/Catalog.kt.
const CATEGORIES = [
  { id: 'RELAXAR', label: 'Relaxar', rgb: '111 214 192', icon: 'wind' },
  { id: 'DORMIR', label: 'Dormir', rgb: '142 162 255', icon: 'moon' },
  { id: 'MEDITAR', label: 'Meditar', rgb: '194 165 255', icon: 'lotus' },
  { id: 'FOCAR', label: 'Focar', rgb: '255 194 122', icon: 'target' },
];

const tone = (carrier, beatStart, beatEnd = beatStart, rampSeconds = 0) => ({ carrier, beatStart, beatEnd, rampSeconds });

const TRACKS = [
  ['calma', 'RELAXAR', 'Calma', 'Relaxa sem dar sono.', tone(200, 10)],
  ['desacelerar', 'RELAXAR', 'Desacelerar', 'Desce de 14 a 9 Hz em 10 min, para sair do ritmo do dia.', tone(200, 14, 9, 10 * 60)],
  ['respiro', 'RELAXAR', 'Respiro', 'Corpo solto, mente quieta.', tone(180, 8)],
  ['adormecer', 'DORMIR', 'Adormecer', 'Desce de 8 a 2 Hz em 25 min, para pegar no sono.', tone(140, 8, 2, 25 * 60)],
  ['sono-profundo', 'DORMIR', 'Sono profundo', 'Tom grave e contínuo para o sono pesado.', tone(120, 2)],
  ['noite-inteira', 'DORMIR', 'Noite inteira', 'O ritmo mais lento. Combine com timer longo.', tone(110, 1)],
  ['meditacao', 'MEDITAR', 'Meditação', 'Atenção solta, voltada para dentro.', tone(180, 6)],
  ['theta-profundo', 'MEDITAR', 'Theta profundo', 'Meditação longa, na beira do sono.', tone(160, 4.5)],
  ['imaginacao', 'MEDITAR', 'Imaginação', 'Ideias soltas, devaneio criativo.', tone(200, 7.5)],
  ['foco-calmo', 'FOCAR', 'Foco calmo', 'Leitura e estudo sem tensão.', tone(220, 14)],
  ['concentracao', 'FOCAR', 'Concentração', 'Alerta para tarefa pesada.', tone(240, 18)],
  ['atencao-total', 'FOCAR', 'Atenção total', 'O ritmo mais rápido. Prefira sessões curtas.', tone(280, 40)],
].map(([id, category, title, description, t]) => ({ id, category, title, description, tone: t }));

const TIMER_OPTIONS = [0, 10, 20, 30, 45, 60, 90, 120, 180];

const NOISES = [
  { id: 'NONE', title: 'Nenhum', hint: 'só o tom', label: 'Sem fundo' },
  { id: 'PINK', title: 'Ruído rosa', hint: 'chuva fina', label: 'Ruído rosa' },
  { id: 'BROWN', title: 'Ruído marrom', hint: 'cachoeira ao longe', label: 'Ruído marrom' },
  { id: 'WAVES', title: 'Ondas', hint: 'mar calmo', label: 'Ondas' },
];

const categoryOf = (id) => CATEGORIES.find((c) => c.id === id);
const trackOf = (id) => TRACKS.find((t) => t.id === id);

/** Faixa de ondas cerebrais correspondente à batida. */
const band = (hz) => (hz < 4 ? 'Delta' : hz < 8 ? 'Theta' : hz < 13 ? 'Alpha' : hz < 30 ? 'Beta' : 'Gamma');
/** 10 → "10", 4.5 → "4,5". */
const hz = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ','));
/** Sempre com uma casa: 5.43 → "5,4". */
const hz1 = (v) => v.toFixed(1).replace('.', ',');
const isRamp = (t) => t.rampSeconds > 0 && t.beatStart !== t.beatEnd;
const beatLabel = (t) => (isRamp(t) ? `${hz(t.beatStart)} → ${hz(t.beatEnd)} Hz` : `${hz(t.beatEnd)} Hz`);

function bandLabel(t) {
  const from = band(t.beatStart);
  const to = band(t.beatEnd);
  return from === to ? to : `${from} → ${to}`;
}

function timerLabel(minutes) {
  if (minutes <= 0) return 'Sem timer';
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60}`;
}

const noiseLabel = (id) => NOISES.find((n) => n.id === id).label;

// Estado único, como o PlayerState dos apps. As escolhas ficam guardadas no navegador.
const state = {
  trackId: TRACKS[0].id,
  timerMinutes: 30,
  noise: 'NONE',
  noiseLevel: 0.5,
  isPlaying: false,
  /** Quanto falta no timer. null = ainda não começou (a tela mostra o total). */
  remainingMs: null,
  /** Batida do momento, para as faixas que deslizam de uma frequência a outra. */
  liveBeatHz: null,
};

const STORE = 'sintonia';

try {
  const saved = JSON.parse(localStorage.getItem(STORE)) || {};
  if (trackOf(saved.track)) state.trackId = saved.track;
  if (Number.isInteger(saved.timer) && saved.timer >= 0) state.timerMinutes = saved.timer;
  if (NOISES.some((n) => n.id === saved.noise)) state.noise = saved.noise;
  if (typeof saved.noiseLevel === 'number') state.noiseLevel = Math.min(Math.max(saved.noiseLevel, 0), 1);
} catch {
  // Sem armazenamento (aba anônima, por exemplo): começa com o padrão.
}

function save() {
  try {
    const { trackId: track, timerMinutes: timer, noise, noiseLevel } = state;
    localStorage.setItem(STORE, JSON.stringify({ track, timer, noise, noiseLevel }));
  } catch {
    // Sem armazenamento: as escolhas valem até fechar a página.
  }
}

const currentTrack = () => trackOf(state.trackId);

function set(patch) {
  Object.assign(state, patch);
  render();
}

// Som. O motor avisa o andamento por mensagens; a tela só acompanha a sessão que pediu.
let ctx = null;
let node = null;
let ready = null; // promessa: o motor carregou
let sessionId = 0;
let awaitingPlay = false; // pediu para tocar e o motor ainda não respondeu
let resuming = false;
let audioError = null;

if ('audioSession' in navigator) {
  try {
    navigator.audioSession.type = 'playback'; // no iPhone, toca mesmo no modo silencioso
  } catch {
    // Navegador sem a API: segue o padrão do sistema.
  }
}

/** Abre a saída de som. Precisa rodar dentro do toque do usuário, por causa do iPhone. */
function startAudio() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'playback' });
    ctx.addEventListener('statechange', checkInterrupted);
    ready = ctx.audioWorklet.addModule('engine.js').then(() => {
      node = new AudioWorkletNode(ctx, 'sintonia', { numberOfInputs: 0, outputChannelCount: [2] });
      node.port.onmessage = (e) => onEngine(e.data);
      if (MUDO) {
        const silence = ctx.createGain();
        silence.gain.value = 0;
        node.connect(silence).connect(ctx.destination);
      } else {
        node.connect(ctx.destination);
      }
    });
    ready.catch(() => {
      audioError = 'Sem saída de som';
      sessionId = 0;
      awaitingPlay = false;
      releaseWakeLock();
      set({ isPlaying: false, liveBeatHz: null });
      uso.stopped();
    });
  }
  if (ctx.state !== 'running') {
    resuming = true;
    ctx.resume().catch(() => {}).finally(() => {
      resuming = false;
    });
  }
}

function send(message) {
  if (ready) ready.then(() => node.port.postMessage(message), () => {});
}

function onEngine(m) {
  switch (m.type) {
    case 'playing':
      sessionId = m.id;
      awaitingPlay = false;
      break;
    case 'remaining':
      if (m.id === sessionId) set({ remainingMs: m.ms });
      break;
    case 'beat':
      if (m.id === sessionId && state.isPlaying) set({ liveBeatHz: m.hz });
      break;
    case 'ended':
      if (m.id !== sessionId || awaitingPlay) break;
      set({ isPlaying: false, remainingMs: m.remainingMs, liveBeatHz: null });
      releaseWakeLock();
      ctx.suspend().catch(() => {}); // libera a saída de som até o próximo toque
      listened();
      break;
  }
}

/** Toca [track] (ou a faixa atual). Se já está tocando outra, troca sem parar. */
function play(track) {
  if (track) select(track);
  if (state.isPlaying || !SUPPORTED || audioError) return;
  startAudio();
  awaitingPlay = true;
  const { noise, noiseLevel, timerMinutes, remainingMs } = state;
  send({ type: 'play', state: { tone: currentTrack().tone, noise, noiseLevel, timerMinutes, remainingMs } });
  set({ isPlaying: true });
  holdWakeLock();
  uso.started(state.trackId, currentTrack().category.toLowerCase());
}

function pause() {
  if (!state.isPlaying) return;
  send({ type: 'pause' });
  set({ isPlaying: false, liveBeatHz: null });
  releaseWakeLock();
  listened();
}

/** Fim de uma sessão de escuta: conta o tempo e, para quem usa sempre, lembra de apoiar. */
function listened() {
  if (!uso.stopped() || sheets.some(isOpen)) return;
  const h = uso.hoursListened();
  $('#lembrete-texto').textContent =
    `Você já ouviu ${h} horas com o Sintonia. Ele é gratuito, sem anúncios, e se mantém com o apoio de quem usa. Se ele te faz bem, um Pix de qualquer valor ajuda a manter este e a criar novos projetos.`;
  openSheet('lembrete');
  uso.reminded();
}

const toggle = () => (state.isPlaying ? pause() : play());

function select(track) {
  if (track.id === state.trackId) return;
  set({ trackId: track.id, liveBeatHz: null });
  send({ type: 'switch', tone: track.tone });
  save();
}

function setTimer(minutes) {
  set({ timerMinutes: minutes, remainingMs: state.isPlaying && minutes > 0 ? minutes * 60000 : null });
  send({ type: 'timer', minutes });
  save();
}

function setNoise(noise) {
  set({ noise });
  send({ type: 'noise', noise });
  save();
}

function setNoiseLevel(level) {
  const l = Math.min(Math.max(level, 0), 1);
  set({ noiseLevel: l });
  send({ type: 'level', level: l });
}

/**
 * O iPhone corta o som da página quando a tela apaga ou o Safari sai da frente. A tela passa
 * a mostrar pausa, com o tempo guardado, e o próximo toque recomeça com a entrada suave.
 */
function checkInterrupted() {
  if (!state.isPlaying || resuming || !ctx || ctx.state === 'running') return;
  send({ type: 'stop' });
  sessionId = 0;
  awaitingPlay = false;
  set({ isPlaying: false, liveBeatHz: null });
  releaseWakeLock();
  listened();
}

// No iPhone, a tela não apaga sozinha enquanto toca.
let wakeLock = null; // promessa da trava

function holdWakeLock() {
  if (!IOS || !('wakeLock' in navigator) || wakeLock || document.visibilityState !== 'visible') return;
  const request = navigator.wakeLock.request('screen');
  wakeLock = request;
  const forget = () => {
    if (wakeLock === request) wakeLock = null;
  };
  request.then((lock) => lock.addEventListener('release', forget), forget);
}

function releaseWakeLock() {
  if (!wakeLock) return;
  wakeLock.then((lock) => lock.release(), () => {});
  wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.isPlaying) return;
  checkInterrupted();
  holdWakeLock();
});

// Tela
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

for (const el of $$('[data-icone]')) el.outerHTML = icon(el.dataset.icone);

const tabs = $('#camadas');
tabs.innerHTML = CATEGORIES.map(
  (c) =>
    `<button class="tab" type="button" role="tab" id="aba-${c.id}" aria-controls="lista-${c.id}" data-cat="${c.id}" style="--c: ${c.rgb}">${icon(c.icon)}<span>${c.label}</span></button>`,
).join('');

$('#listas').innerHTML = CATEGORIES.map(
  (c) =>
    `<div class="lista" id="lista-${c.id}" role="tabpanel" aria-labelledby="aba-${c.id}" hidden>${TRACKS.filter((t) => t.category === c.id)
      .map(
        (t) => `<button class="card" type="button" data-faixa="${t.id}" style="--c: ${c.rgb}">
          <span class="card-main"><span class="card-titulo">${t.title}<span class="ponto"></span></span><span class="card-desc">${t.description}</span></span>
          <span class="card-lado"><span class="card-batida">${beatLabel(t.tone)}</span><span class="card-banda">${bandLabel(t.tone)}</span></span>
        </button>`,
      )
      .join('')}</div>`,
).join('');

$('#timer-opcoes').innerHTML = TIMER_OPTIONS.map(
  (m) => `<button class="opcao" type="button" role="radio" data-min="${m}">${timerLabel(m)}</button>`,
).join('');

$('#fundo-opcoes').innerHTML = NOISES.map(
  (n) => `<button class="opcao" type="button" role="radio" data-ruido="${n.id}">${n.title}<small>${n.hint}</small></button>`,
).join('');

$('#pix-autor').textContent = PIX.owner;
$('#pix-chave').textContent = PIX.key;
$('#qr').innerHTML = qrSvg(PIX.qr);

for (const a of $$('[data-baixar]')) {
  const file = a.dataset.baixar === 'apk' ? 'Sintonia.apk' : 'sintonia_amd64.deb';
  a.href = `https://github.com/${REPO}/releases/latest/download/${file}`;
}

// Instalar como app: no Android e no computador o navegador oferece o botão; no iPhone, só pelo
// menu Compartilhar; dentro do Instagram, não dá, e a dica é abrir no navegador.
let installPrompt = null;

function showTip(title, text) {
  $('#dica-titulo').textContent = title;
  $('#dica-texto').textContent = text;
  $('#dica-card').hidden = false;
}

if (uso.installed()) {
  // Já abriu pelo ícone.
} else if (IN_APP) {
  showTip(
    'Abra no navegador',
    'Toque nos três pontinhos no canto da tela e em abrir no navegador. Lá dá para instalar o Sintonia na tela do celular.',
  );
} else if (IOS) {
  showTip('Instalar no iPhone', 'No Safari, toque em Compartilhar (o quadrado com a seta, que pode estar no menu ⋯) e em "Adicionar à Tela de Início".');
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('#instalar-card').hidden = false;
});

$('#instalar-card').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice;
  if (outcome === 'accepted') $('#instalar-card').hidden = true;
  installPrompt = null;
});

window.addEventListener('appinstalled', () => {
  $('#instalar-card').hidden = true;
  uso.mark('instalou');
});

if (IOS) {
  let text = 'Com a tela apagada ou o Safari em segundo plano, o iPhone pausa o som.';
  text += 'wakeLock' in navigator
    ? ' Enquanto toca, o Sintonia não deixa a tela apagar sozinha.'
    : ' Para ela não apagar sozinha, desligue o Bloqueio Automático em Ajustes > Tela e Brilho.';
  if (!('audioSession' in navigator)) text += ' Se não ouvir nada, tire o iPhone do modo silencioso.';
  $('#iphone-texto').textContent = text;
  $('#iphone-card').hidden = false;
}

/** QR do Pix módulo a módulo, em tamanho inteiro de pixel para ficar nítido. */
function qrSvg(rows) {
  const n = rows.length;
  const cell = Math.floor(196 / (n + 8)); // cabe na caixa de 196 px do app, com margem branca
  let d = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < n; x++) {
      if (row[x] !== '1') continue;
      let w = 1;
      while (row[x + w] === '1') w++;
      d += `M${x} ${y}h${w}v1h-${w}z`;
      x += w - 1;
    }
  });
  return `<svg viewBox="0 0 ${n} ${n}" width="${cell * n}" height="${cell * n}" shape-rendering="crispEdges" role="img" aria-label="QR code do Pix"><path d="${d}" fill="#000"/></svg>`;
}

const app = $('#app');
const lists = $$('.lista');
const cards = $$('.card');
const timerOptions = $$('[data-min]');
const noiseOptions = $$('[data-ruido]');
const sheets = $$('dialog.sheet');
const ui = {
  warning: $('#aviso-texto'),
  title: $('#titulo'),
  subtitle: $('#subtitulo'),
  countdown: $('#contagem'),
  play: $('#play'),
  timer: $('#pill-timer'),
  noise: $('#pill-fundo'),
  volume: $('#volume'),
  volumeLabel: $('#volume-rotulo'),
  copy: $('#copiar'),
  code: $('#pix-codigo'),
};

/** Camada aberta nas abas. Não precisa ser a da faixa que toca. */
let category = currentTrack().category;
let shownPlaying = null;

function subtitle() {
  const t = currentTrack().tone;
  const live = state.liveBeatHz;
  if (isRamp(t) && state.isPlaying && live != null) return `${band(live)} · agora ${hz1(live)} Hz`;
  if (isRamp(t)) return beatLabel(t);
  return `${bandLabel(t)} · ${beatLabel(t)}`;
}

function countdown() {
  const ms = state.remainingMs ?? state.timerMinutes * 60000;
  const total = Math.floor((ms + 999) / 1000);
  const two = (n) => String(n).padStart(2, '0');
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

function render() {
  const track = currentTrack();
  document.documentElement.style.setProperty('--accent-rgb', categoryOf(track.category).rgb);
  app.classList.toggle('tocando', state.isPlaying);

  for (const tab of tabs.children) {
    const selected = tab.dataset.cat === category;
    tab.setAttribute('aria-selected', selected);
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const list of lists) list.hidden = list.id !== `lista-${category}`;
  for (const card of cards) {
    const selected = card.dataset.faixa === state.trackId;
    card.classList.toggle('sel', selected);
    card.classList.toggle('tocando', selected && state.isPlaying);
    if (selected) card.setAttribute('aria-current', 'true');
    else card.removeAttribute('aria-current');
  }

  ui.title.textContent = track.title;
  ui.subtitle.textContent = subtitle();
  ui.countdown.hidden = state.timerMinutes <= 0;
  ui.countdown.textContent = countdown();
  if (shownPlaying !== state.isPlaying) {
    shownPlaying = state.isPlaying;
    ui.play.innerHTML = icon(state.isPlaying ? 'pause' : 'play');
    ui.play.setAttribute('aria-label', state.isPlaying ? 'Pausar' : 'Tocar');
  }
  ui.timer.textContent = timerLabel(state.timerMinutes);
  ui.noise.textContent = noiseLabel(state.noise);

  for (const b of timerOptions) b.setAttribute('aria-checked', Number(b.dataset.min) === state.timerMinutes);
  for (const b of noiseOptions) b.setAttribute('aria-checked', b.dataset.ruido === state.noise);
  const noNoise = state.noise === 'NONE';
  ui.volume.disabled = noNoise;
  ui.volumeLabel.classList.toggle('off', noNoise);
  if (Number(ui.volume.value) !== state.noiseLevel) ui.volume.value = state.noiseLevel;
  ui.volume.style.setProperty('--cheio', `${state.noiseLevel * 100}%`);

  ui.warning.textContent = audioError ?? (!SUPPORTED ? 'Sem som aqui' : MUDO ? 'Mudo' : 'Use fones');
  kickWaves();
}

// Duas ondas de frequências vizinhas, como os dois ouvidos. Se movem devagar enquanto toca
// (nunca na velocidade real da batida, para não piscar).
const canvas = $('#ondas');
const pen = canvas.getContext('2d');
let amplitude = state.isPlaying ? 1 : 0.2;
let phase = 0;
let lastFrame = 0;
let frame = 0;

function kickWaves() {
  if (!frame) frame = requestAnimationFrame(stepWaves);
}

function stepWaves(now) {
  frame = 0;
  const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.1) : 0;
  const target = state.isPlaying ? 1 : 0.2;
  const step = (dt * 0.8) / 1.2; // de 0,2 a 1 em 1,2 s
  amplitude = amplitude < target ? Math.min(target, amplitude + step) : Math.max(target, amplitude - step);
  const moving = state.isPlaying && !reduceMotion.matches;
  if (moving) phase += dt * 0.9;
  drawWaves();
  if (moving || amplitude !== target) {
    lastFrame = now;
    frame = requestAnimationFrame(stepWaves);
  } else {
    lastFrame = 0;
  }
}

function drawWaves() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  pen.setTransform(dpr, 0, 0, dpr, 0, 0);
  pen.clearRect(0, 0, w, h);
  const mid = h / 2;
  const a = h * 0.42 * amplitude;
  const front = new Path2D();
  const back = new Path2D();
  for (let x = 0; x <= w; x += 2) {
    const t = x / w;
    const envelope = Math.sin(Math.PI * t);
    const y1 = mid + a * envelope * Math.sin(t * 6 * Math.PI - phase);
    const y2 = mid + a * envelope * Math.sin(t * 7 * Math.PI - phase * 1.15);
    if (x === 0) {
      front.moveTo(x, y1);
      back.moveTo(x, y2);
    } else {
      front.lineTo(x, y1);
      back.lineTo(x, y2);
    }
  }
  const rgb = categoryOf(currentTrack().category).rgb.split(' ').join(', ');
  pen.lineWidth = 2;
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  pen.strokeStyle = `rgba(${rgb}, 0.35)`;
  pen.stroke(back);
  pen.strokeStyle = `rgba(${rgb}, 0.9)`;
  pen.stroke(front);
}

new ResizeObserver(kickWaves).observe(canvas);

// Folhas
const isOpen = (sheet) => sheet.hasAttribute('open');

function openSheet(id) {
  const sheet = document.getElementById(id);
  for (const other of sheets) if (other !== sheet && isOpen(other)) closeNow(other);
  if (isOpen(sheet)) return;
  if (sheet.showModal) sheet.showModal();
  else sheet.setAttribute('open', '');
}

function closeNow(sheet) {
  sheet.classList.remove('fechando');
  if (sheet.close) sheet.close();
  else sheet.removeAttribute('open');
}

function closeSheet(sheet) {
  if (!isOpen(sheet) || sheet.classList.contains('fechando')) return;
  if (reduceMotion.matches) return closeNow(sheet);
  sheet.classList.add('fechando'); // desce em 220 ms (style.css)
  setTimeout(() => closeNow(sheet), 220);
}

for (const sheet of sheets) {
  sheet.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeSheet(sheet);
  });
  // O clique fora da folha cai no próprio <dialog>, no fundo escurecido.
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) closeSheet(sheet);
  });
}

// Ações
document.addEventListener('click', (e) => {
  // Depois de um clique de mouse ou dedo o botão não guarda o foco, e a barra de espaço segue
  // tocando e pausando. Quem navega pelo teclado (e.detail = 0) continua com o foco onde está.
  const button = e.target.closest('button');
  if (button && e.detail > 0) button.blur();
  const opener = e.target.closest('[data-abre]');
  if (!opener) return;
  openSheet(opener.dataset.abre);
  if (opener.dataset.abre === 'apoiar') uso.mark('doacao/abriu-pix');
});

$('#lembrete-apoiar').addEventListener('click', () => uso.mark('doacao/pix-pelo-lembrete'));
$('#lembrete-apoiei').addEventListener('click', () => {
  uso.supported();
  closeSheet($('#lembrete'));
});
$('#lembrete-depois').addEventListener('click', () => {
  uso.mark('doacao/agora-nao');
  closeSheet($('#lembrete'));
});

const countBox = $('#contar');
countBox.checked = uso.counting();
countBox.addEventListener('change', () => uso.setCounting(countBox.checked));

// Fechou a página com o som tocando: conta o tempo ouvido mesmo assim.
window.addEventListener('pagehide', () => {
  if (state.isPlaying) uso.stopped();
});

tabs.addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  category = tab.dataset.cat;
  render();
});

tabs.addEventListener('keydown', (e) => {
  const i = CATEGORIES.findIndex((c) => c.id === category);
  const n = CATEGORIES.length;
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  category = CATEGORIES[next % n].id;
  render();
  $(`#aba-${category}`).focus();
});

$('#listas').addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (card) play(trackOf(card.dataset.faixa));
});

ui.play.addEventListener('click', toggle);

$('#timer-opcoes').addEventListener('click', (e) => {
  const option = e.target.closest('[data-min]');
  if (!option) return;
  setTimer(Number(option.dataset.min));
  closeSheet($('#timer'));
});

$('#fundo-opcoes').addEventListener('click', (e) => {
  const option = e.target.closest('[data-ruido]');
  if (option) setNoise(option.dataset.ruido);
});

ui.volume.addEventListener('input', () => setNoiseLevel(Number(ui.volume.value)));
ui.volume.addEventListener('change', save);

// Barra de espaço toca e pausa, como no desktop. Num botão com foco de teclado ou num campo,
// ela faz o de sempre.
document.addEventListener('keydown', (e) => {
  if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (sheets.some(isOpen) || e.target.closest('button, a, input, textarea, select')) return;
  e.preventDefault();
  if (!e.repeat) toggle();
});

let copiedTimeout = 0;

function showCopy(copied) {
  ui.copy.innerHTML = `${icon(copied ? 'check' : 'copy')}<span>${copied ? 'Copiado' : 'Copiar Pix copia e cola'}</span>`;
}

/** Cópia à moda antiga, para navegador sem a API da área de transferência. */
function copyBySelection() {
  const area = document.createElement('textarea');
  area.value = PIX.payload;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position: fixed; opacity: 0; pointer-events: none';
  ui.copy.after(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

ui.copy.addEventListener('click', async () => {
  let ok;
  try {
    await navigator.clipboard.writeText(PIX.payload);
    ok = true;
  } catch {
    ok = copyBySelection();
  }
  if (!ok) {
    // Não deu para copiar: mostra o código para a pessoa selecionar.
    ui.code.value = PIX.payload;
    ui.code.hidden = false;
    ui.code.select();
    return;
  }
  showCopy(true);
  uso.mark('doacao/copiou-pix');
  clearTimeout(copiedTimeout);
  copiedTimeout = setTimeout(() => showCopy(false), 2000);
});

showCopy(false);
render();
uso.opened();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Contagem de uso sem saber quem é a pessoa. Não há cadastro, cookie nem número do aparelho:
// cada envio é avulso, e o que liga um dia ao outro (dias de uso, semanas desde o começo) é
// calculado aqui no aparelho e sai só como resultado, por exemplo "usou 4 dos últimos 7 dias".
// Os envios vão para o GoatCounter, que conta sem guardar IP. Também decide quando lembrar de doar.

// Código do painel no GoatCounter: o "xxx" de https://xxx.goatcounter.com. Vazio = não envia nada.
const GOAT = 'sintoniaapp';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const MUDO = new URLSearchParams(location.search).has('mudo');
const STORE = 'sintonia-uso';

// Lembrete de doação: depois de 2 horas ouvidas em pelo menos 3 dias diferentes, no fim de uma
// sessão de 5 minutos ou mais. Volta no máximo a cada 30 dias; "Já apoiei" silencia por 90.
const LEMBRAR_MIN_TOTAL = 120;
const LEMBRAR_MIN_DIAS = 3;
const LEMBRAR_MIN_SESSAO = 5;
const DIA = 24 * 60 * 60 * 1000;
const LEMBRAR_INTERVALO = 30 * DIA;
const LEMBRAR_DEPOIS_DE_APOIAR = 90 * DIA;

const data = {
  contar: true,
  inicio: null, // primeiro dia de uso, "2026-12-18"
  dias: [], // dias em que tocou algo, os 60 mais recentes
  minutos: 0, // total ouvido, só para o lembrete
  lembrou: 0, // quando o lembrete apareceu pela última vez
  apoiou: 0, // quando tocou em "Já apoiei"
};

try {
  Object.assign(data, JSON.parse(localStorage.getItem(STORE)));
} catch {
  // Sem armazenamento: conta só o que dá para contar sem lembrar de nada.
}

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(data));
  } catch {
    // Sem armazenamento.
  }
}

/** Dia local no formato "2026-12-18". */
const today = () => new Date().toLocaleDateString('sv');
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DIA);

function send(path, event = true) {
  if (!data.contar) return;
  if (LOCAL) return console.info('[uso]', path); // testando no computador: só mostra
  if (MUDO || !GOAT) return;
  const params = { p: path, e: event, rnd: Math.random().toString(36).slice(2) };
  if (!event) {
    params.t = document.title;
    params.r = document.referrer;
    params.s = `${screen.width},${screen.height},${window.devicePixelRatio || 1}`;
  }
  const url = `https://${GOAT}.goatcounter.com/count?${new URLSearchParams(params)}`;
  try {
    if (navigator.sendBeacon && navigator.sendBeacon(url)) return;
  } catch {
    // Cai para a imagem.
  }
  new Image().src = url;
}

export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** Abriu a página: conta a visita (com o site de origem, como o Instagram) e se veio do ícone. */
export function opened() {
  send('/', false);
  send(installed() ? 'abriu/pelo-icone' : 'abriu/no-navegador');
}

let startedAt = 0;

/** Começou a tocar. No primeiro play do dia, manda a frequência calculada aqui. */
export function started(track, category) {
  startedAt = Date.now();
  send(`tocou/${category}/${track}`);
  const day = today();
  if (data.dias.includes(day)) return;
  data.inicio ??= day;
  data.dias = [...data.dias, day].slice(-60);
  save();
  const lastWeek = data.dias.filter((d) => daysBetween(d, day) < 7).length;
  const week = Math.floor(daysBetween(data.inicio, day) / 7) + 1;
  send(`frequencia/${lastWeek}-de-7-dias`);
  send(`retorno/semana-${week > 12 ? '13-ou-mais' : week}`);
}

function bucket(min) {
  if (min < 5) return 'menos-de-5-min';
  if (min < 15) return '5-a-15-min';
  if (min < 30) return '15-a-30-min';
  if (min < 60) return '30-a-60-min';
  return 'mais-de-1-hora';
}

/** Parou de tocar. Devolve true quando é hora do lembrete de doação. */
export function stopped() {
  if (!startedAt) return false;
  const min = (Date.now() - startedAt) / 60000;
  startedAt = 0;
  data.minutos += min;
  save();
  send(`ouviu/${bucket(min)}`);
  const now = Date.now();
  return (
    min >= LEMBRAR_MIN_SESSAO &&
    data.minutos >= LEMBRAR_MIN_TOTAL &&
    data.dias.length >= LEMBRAR_MIN_DIAS &&
    now - data.lembrou >= LEMBRAR_INTERVALO &&
    now - data.apoiou >= LEMBRAR_DEPOIS_DE_APOIAR
  );
}

export const hoursListened = () => Math.floor(data.minutos / 60);

export function reminded() {
  data.lembrou = Date.now();
  save();
  send('doacao/lembrete-apareceu');
}

export function supported() {
  data.apoiou = Date.now();
  save();
  send('doacao/ja-apoiei');
}

/** Eventos soltos: abriu o Pix, copiou, instalou o ícone. */
export const mark = (path) => send(path);

export const counting = () => data.contar;

export function setCounting(on) {
  if (!on) send('privacidade/desligou-contagem'); // o último envio, para saber quantos desligam
  data.contar = on;
  save();
}

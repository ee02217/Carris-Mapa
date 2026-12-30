import { city } from './city.js';

const TEXT = {
  pt: {
    other: 'EN', otherLabel: 'Switch to English', close: 'Fechar',
    demo: 'DEMO: veículos simulados.', leaveDemo: 'Ver em direto',
    search: 'Linha ou paragem', noResults: 'Nada encontrado.',
    all: 'Todos', tram: 'Elétricos', bus: 'Autocarros', metro: 'Metro',
    metroLine: (name) => `Linha ${name}`, metroTimetable: 'metro pelo horário',
    metroStatus: (n) => (n === 1 ? '1 comboio pelo horário, não em direto' : `${n} comboios pelo horário, não em direto`),
    metroNone: 'Não há comboios no horário a esta hora.', metroLoading: 'A carregar o horário do metro…', metroDown: 'Horário do metro indisponível.',
    metroEnded: 'O horário publicado do metro terminou. Ainda não há um novo.',
    metroNote: 'Posição segundo o horário, não em direto. O metro não divulga onde estão os comboios.',
    metroTimes: 'Partidas segundo o horário, não em direto. Atrasos e interrupções não aparecem aqui.',
    trains: (n) => (n === 1 ? '1 comboio no horário' : `${n} comboios no horário`),
    atStation: (name, at) => `Em ${name}, partida às ${at}`, nextStation: (name, at) => `Próxima estação: ${name}, às ${at}`, lastStation: (name) => `Chegou a ${name}`,
    loading: 'A ligar aos dados da Carris…',
    live: (n, age) => `${n} veículos, último GPS há ${age} s`,
    viewNow: 'Estimado agora', viewGps: (m) => `GPS, ${m} min atrás`, toGps: 'Mudar para posições GPS reais, com atraso', toNow: 'Mudar para posições estimadas agora',
    guess: 'Posição estimada para agora. O ponto azul marca o último GPS.', held: 'Aguarda na próxima paragem até o GPS confirmar que avançou.',
    demoStatus: (n) => `${n} veículos simulados`,
    noGraphics: 'Este navegador não consegue mostrar o mapa 3D. Ative a aceleração gráfica (WebGL 2) ou use outro navegador.',
    noMap: 'Mapa de base indisponível. Só veículos, percursos e paragens.',
    none: 'Nenhum veículo a transmitir.',
    frozen: 'A Carris não está a enviar posições novas.',
    down: 'Dados em direto indisponíveis.', tryDemo: 'Ver demonstração',
    age: (s) => `Posição GPS recebida há ${s}`, simAge: (s) => `Posição simulada há ${s}`,
    waiting: 'À espera da próxima posição. O veículo pode já ter avançado.',
    offRoute: 'Fora do percurso previsto. É mostrada a posição GPS.',
    noShape: 'Percurso desconhecido. É mostrada a posição GPS.',
    towards: (d) => `para ${d}`, lastStop: (s) => `Última paragem: ${s}`,
    follow: 'Seguir', ride: 'Ir a bordo',
    coming: 'A caminho', comingNote: 'Estimativas a partir da última posição GPS e do horário. Podem falhar.',
    demoNote: 'Veículos e estimativas simulados.',
    ends: 'Termina aqui',
    nobody: 'Nenhum veículo visível a caminho.',
    scheduled: 'Horário previsto', wrongTimetable: 'Os veículos em circulação não seguem o horário publicado. Estas horas podem não ser as de hoje.', scheduledNote: 'Só horário. Estes veículos ainda não foram localizados.',
    stopsAway: (n) => (n === 1 ? 'próxima paragem' : `a ${n} paragens`),
    minutes: (m) => (m < 1 ? 'a chegar' : `~${m} min`),
    running: (n) => (n === 1 ? '1 veículo a circular' : `${n} veículos a circular`),
    near: 'Paragens perto de mim', locating: 'A obter a localização…', noLocation: 'Não foi possível obter a localização.', tooFar: 'Não há paragens da Carris perto daqui.',
    diverted: (n, all) => `${n} de ${all} veículos estão fora do percurso previsto. Pode haver um desvio.`, unknownWay: 'Destino desconhecido', onTheWay: 'Em circulação',
    keep: 'Guardar paragem', unkeep: 'Retirar das guardadas', dark: 'Mapa escuro', light: 'Mapa claro',
    ago: (s) => `GPS há ${s}`, failed: 'Não foi possível carregar. A tentar de novo.', stop: 'Paragem',
  },
  en: {
    other: 'PT', otherLabel: 'Mudar para português', close: 'Close',
    demo: 'DEMO: simulated vehicles.', leaveDemo: 'See live',
    search: 'Line or stop', noResults: 'Nothing found.',
    all: 'All', tram: 'Trams', bus: 'Buses', metro: 'Metro',
    metroLine: (name) => ({ Azul: 'Blue line', Amarela: 'Yellow line', Verde: 'Green line', Vermelha: 'Red line' }[name] ?? `Line ${name}`), metroTimetable: 'metro by timetable',
    metroStatus: (n) => (n === 1 ? '1 train by timetable, not live' : `${n} trains by timetable, not live`),
    metroNone: 'No trains in the timetable at this hour.', metroLoading: 'Loading the metro timetable…', metroDown: 'Metro timetable unavailable.',
    metroEnded: 'The published metro timetable has ended. There is no new one yet.',
    metroNote: 'Position by the timetable, not live. The metro does not publish where its trains are.',
    metroTimes: 'Departures by the timetable, not live. Delays and closures do not show here.',
    trains: (n) => (n === 1 ? '1 train in the timetable' : `${n} trains in the timetable`),
    atStation: (name, at) => `At ${name}, leaving at ${at}`, nextStation: (name, at) => `Next station: ${name}, at ${at}`, lastStation: (name) => `Arrived at ${name}`,
    loading: 'Connecting to Carris data…',
    live: (n, age) => `${n} vehicles, latest GPS ${age} s ago`,
    viewNow: 'Estimated now', viewGps: (m) => `GPS, ${m} min behind`, toGps: 'Switch to real GPS positions, with a delay', toNow: 'Switch to estimated positions now',
    guess: 'Position estimated for now. The blue dot marks the last GPS.', held: 'Waiting at the next stop until GPS confirms it has moved on.',
    demoStatus: (n) => `${n} simulated vehicles`,
    noMap: 'Base map unavailable. Vehicles, routes and stops only.',
    none: 'No vehicle is reporting.',
    frozen: 'Carris is not sending new positions.',
    noGraphics: 'This browser cannot show the 3D map. Turn on graphics acceleration (WebGL 2) or try another browser.',
    down: 'Live data unavailable.', tryDemo: 'See the demo',
    age: (s) => `GPS position received ${s} ago`, simAge: (s) => `Simulated position ${s} ago`,
    waiting: 'Waiting for the next position. The vehicle may have moved on.',
    offRoute: 'Off its planned route. Showing the GPS position.',
    noShape: 'Route path unknown. Showing the GPS position.',
    towards: (d) => `to ${d}`, lastStop: (s) => `Last stop: ${s}`,
    follow: 'Follow', ride: 'Ride along',
    coming: 'On the way', comingNote: 'Estimates from the last GPS position and the timetable. They can be wrong.',
    demoNote: 'Simulated vehicles and estimates.',
    ends: 'Ends here',
    nobody: 'No visible vehicle on the way.',
    scheduled: 'Timetable', wrongTimetable: 'The vehicles running do not follow the published timetable. These times may not be the ones for today.', scheduledNote: 'Timetable only. These vehicles have not been located yet.',
    stopsAway: (n) => (n === 1 ? 'next stop' : `${n} stops away`),
    minutes: (m) => (m < 1 ? 'arriving' : `~${m} min`),
    running: (n) => (n === 1 ? '1 vehicle running' : `${n} vehicles running`),
    near: 'Stops near me', locating: 'Finding your location…', noLocation: 'Could not find your location.', tooFar: 'No Carris stops near here.',
    diverted: (n, all) => `${n} of ${all} vehicles are off the planned route. There may be a diversion.`, unknownWay: 'Destination unknown', onTheWay: 'Running',
    keep: 'Save stop', unkeep: 'Remove from saved', dark: 'Dark map', light: 'Light map',
    ago: (s) => `GPS ${s} ago`, failed: 'Could not load. Trying again.', stop: 'Stop',
  },
};
// Written for Carris. In Porto the same sentences are about STCP, where a line is a "linha".
if (city.operator !== 'Carris') {
  for (const words of Object.values(TEXT)) {
    for (const [key, value] of Object.entries(words)) if (typeof value === 'string') words[key] = value.replaceAll('Carris', city.operator);
  }
  // There a bus may be estimated two stops ahead, not one.
  TEXT.pt.held = 'Aguarda numa paragem até o GPS confirmar que avançou.';
  TEXT.en.held = 'Waiting at a stop until GPS confirms it has moved on.';
}
const asked = new URLSearchParams(location.search).get('lang');
let lang = asked === 'en' || asked === 'pt' ? asked : navigator.language?.startsWith('pt') ? 'pt' : 'en';
export const t = () => TEXT[lang];
export const language = () => lang;
export const htmlLang = () => (lang === 'pt' ? 'pt-PT' : 'en-GB');
export const switchLang = () => { lang = lang === 'pt' ? 'en' : 'pt'; };
export const duration = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

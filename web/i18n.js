const TEXT = {
  pt: {
    other: 'EN', otherLabel: 'Switch to English', close: 'Fechar',
    demo: 'DEMONSTRAÇÃO: veículos simulados, não são dados reais.', leaveDemo: 'Ver em direto',
    loading: 'A ligar aos dados da Carris…',
    live: (n, age, delay) => `${n} veículos, com ${delay} s de atraso. Último GPS há ${age} s.`,
    demoStatus: (n) => `${n} veículos simulados`,
    none: 'Nenhum veículo destas linhas está a transmitir.',
    down: 'Dados em direto indisponíveis.', tryDemo: 'Ver demonstração',
    age: (s) => `Última posição GPS recebida há ${s}`, simAge: (s) => `Última posição simulada há ${s}`,
    waiting: 'À espera da próxima posição. O veículo pode já ter avançado.',
    offRoute: 'Fora do percurso previsto. É mostrada a posição GPS.',
    noShape: 'Percurso desconhecido. É mostrada a posição GPS.',
    towards: (h) => `para ${h}`,
  },
  en: {
    other: 'PT', otherLabel: 'Mudar para português', close: 'Close',
    demo: 'DEMO: simulated vehicles, not real data.', leaveDemo: 'See live',
    loading: 'Connecting to Carris data…',
    live: (n, age, delay) => `${n} vehicles, shown ${delay} s behind. Latest GPS ${age} s ago.`,
    demoStatus: (n) => `${n} simulated vehicles`,
    none: 'No vehicle on these lines is reporting.',
    down: 'Live data unavailable.', tryDemo: 'See the demo',
    age: (s) => `Last GPS position received ${s} ago`, simAge: (s) => `Last simulated position ${s} ago`,
    waiting: 'Waiting for the next position. The vehicle may have moved on.',
    offRoute: 'Off its planned route. Showing the GPS position.',
    noShape: 'Route path unknown. Showing the GPS position.',
    towards: (h) => `to ${h}`,
  },
};
const asked = new URLSearchParams(location.search).get('lang');
let lang = asked === 'en' || asked === 'pt' ? asked : navigator.language?.startsWith('pt') ? 'pt' : 'en';
export const t = () => TEXT[lang];
export const htmlLang = () => (lang === 'pt' ? 'pt-PT' : 'en-GB');
export const switchLang = () => { lang = lang === 'pt' ? 'en' : 'pt'; };
export const duration = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

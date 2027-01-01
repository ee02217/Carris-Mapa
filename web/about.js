// The words and links of the "about" panel. What differs by city is in CITIES,
// so another city only needs its own entry there.
const CITIES = {
  lisbon: {
    lamps: true,
    data: [['Carris GTFS', 'https://www.carris.pt']],
    // The licence asks for the name, a link to the licence, and a word on what was changed.
    suburb: [['Carris Metropolitana (TML)', 'https://www.carrismetropolitana.pt', 'suburb'], ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', 'suburbLicence'], ['Mobility Database', 'https://mobilitydatabase.org/feeds/gtfs/mdb-2027', 'suburbCopy']],
    ferry: [['Transtejo Soflusa GTFS', 'https://ttsl.pt'], ['Mobility Database', 'https://mobilitydatabase.org/feeds/gtfs/mdb-2921', null]],
    metro: [['Metropolitano de Lisboa GTFS', 'https://www.metrolisboa.pt/dados-abertos/', 'CC BY-SA 4.0'], ['Mobility Database', 'https://mobilitydatabase.org/feeds/gtfs/tld-716', null]],
    trains: [['Fertagus GTFS', 'https://www.fertagus.pt', 'fertagus'], ['Mobility Database', 'https://mobilitydatabase.org/feeds/gtfs/tld-715', 'fertagusCopy']],
    pt: {
      what: 'Mostra os autocarros e elétricos da Carris a circular num mapa 3D de Lisboa, o metro, os comboios urbanos da CP e da Fertagus e os barcos do Tejo. Os autocarros da Carris Metropolitana têm o número a vermelho. Podem ser desligados no menu ☰, o que reduz os dados usados.',
      metro: 'O metro não divulga a posição dos comboios. Estimamo-la a partir dos tempos de espera que anuncia em cada estação. Quando faltam, os comboios aparecem onde o horário os põe, e a página diz qual dos dois está a usar.',
      data: 'horários, percursos e posições GPS',
      official: 'Este projeto não é um produto oficial da Carris, da Carris Metropolitana, do Metropolitano de Lisboa, da CP, da Fertagus nem da Transtejo Soflusa.',
    },
    en: {
      what: 'It shows Carris buses and trams moving on a 3D map of Lisbon, the metro, the urban trains of CP and Fertagus, and the Tagus ferries. The buses of Carris Metropolitana have red numbers. The ☰ menu can switch them off, which uses less data.',
      metro: 'The metro does not publish the positions of its trains. We estimate them from the waiting times it announces at each station. When these are missing, trains are shown where the timetable puts them, and the page says which of the two it is using.',
      data: 'timetables, routes and GPS positions',
      official: 'This is not an official Carris, Carris Metropolitana, Metropolitano de Lisboa, CP, Fertagus or Transtejo Soflusa product.',
    },
  },
  porto: {
    metro: [['Metro do Porto GTFS', 'https://www.metrodoporto.pt/pages/337']],
    tram: [['STCP: 1, 18, 22', 'https://stcp.pt/pt/linhas']],
    data: [
      ['STCP GTFS', 'https://dadosabertos.cm-porto.pt/dataset/horarios-paragens-e-rotas-stcp'],
      ['STCP GPS', 'https://dadosabertos.cm-porto.pt/dataset/urban-platform-bus-location'],
    ],
    pt: {
      what: 'Mostra os autocarros da STCP a circular num mapa 3D do Porto, o metro, os comboios urbanos da CP e os elétricos históricos.',
      metro: 'O metro é diferente: os comboios aparecem onde o horário os põe, porque o metro não divulga a posição deles.',
      data: 'dados abertos do Porto, licença CC0',
      official: 'Este projeto não é um produto oficial da STCP, da Metro do Porto nem da CP.',
    },
    en: {
      what: 'It shows STCP buses moving on a 3D map of Porto, the metro, CP\'s urban trains and the historic trams.',
      metro: 'The metro is different: trains are shown where the timetable puts them, because the metro does not publish their positions.',
      data: 'Porto open data, CC0 licence',
      official: 'This is not an official STCP, Metro do Porto or CP product.',
    },
  },
};

// The same for both cities.
const TRAINS = [['CP - Comboios de Portugal GTFS', 'https://www.cp.pt', 'train'], ['Mobility Database', 'https://mobilitydatabase.org/feeds/gtfs/mdb-2057', 'trainCopy']];

const TEXT = {
  pt: {
    button: 'Sobre este projeto', title: 'Sobre o',
    why: 'Porquê este projeto', reason: 'Sobretudo porque é um projeto divertido. E, com sorte, ajuda Portugal a avançar na qualidade da digitalização.', uses: 'O que usa', inspiration: 'Inspiração', source: 'o código desse projeto', honest: 'O que está a ver', code: 'Código',
    tiles: 'mapa de base', schema: 'esquema dos dados do mapa de base', tracks: 'dados do mapa, locais da pesquisa e linhas do metro, dos comboios e dos elétricos', metro: 'horários do metro', suburb: 'horários, percursos, posições GPS e avisos. Alterámo-los: percursos simplificados, títulos dos avisos encurtados, nomes de paragens arranjados e posições estimadas', suburbLicence: 'licença dos dados da Carris Metropolitana', suburbCopy: 'cópia do horário da Carris Metropolitana, usada se o site dela não responder', train: 'horário dos comboios', trainCopy: 'cópia do horário da CP, usada se o site dela não responder', fertagus: 'horário e percurso dos comboios', fertagusCopy: 'cópia do horário da Fertagus, usada se o site dela não responder', ferry: 'horários dos barcos', ferryCopy: 'cópia do horário dos barcos, usada se o site da Transtejo Soflusa não responder', copy: 'cópia do horário do metro, usada se o site do metro não responder', drawing: 'desenho do mapa 3D', weather: 'medições, previsão e avisos do tempo. As nuvens no mapa são uma ilustração', heights: 'altura dos edifícios no mapa mais real, calculada por nós a partir do levantamento LiDAR (CC BY 4.0). As janelas acesas são uma ilustração', lamps: 'árvores, de 2026, e candeeiros da rua e cruzamentos com semáforos, de 2020. Os semáforos não mostram a cor em que estão',
    inspired: 'A ideia vem do metropolitano.pt, o mapa 3D ao vivo do metro de Lisboa, de Jose Maria Martins. O código deste projeto é independente.',
    estimated: 'As posições são estimadas para agora, a partir do último GPS e do horário. O botão "Estimado agora" muda para posições reais, com 2 minutos de atraso. Quando a viagem está no horário publicado, a página diz se o veículo vai a horas (até 1 minuto adiantado ou 5 atrasado), e no mapa +8 quer dizer 8 minutos de atraso.', tram: 'horários e paragens dos elétricos, copiados à mão a 30/12/2026', trams: 'Os elétricos 1, 18 e 22 também aparecem pelo horário, copiado do site da STCP, porque não estão nos dados abertos.', trains: 'Os comboios urbanos aparecem pelo horário, sem atrasos nem supressões. Os comboios regionais e de longo curso da CP não são mostrados.', ferries: 'Os barcos também aparecem pelo horário: não encontrámos dados públicos com a posição deles.',
    visits: 'Visitas', counted: (day) => `${day ? `Total desde ${day}. ` : ''}"A ver agora" são os mapas abertos no ecrã nos últimos dois minutos, em Lisboa e no Porto. Uma visita é abrir o site num separador: recarregar a página não conta outra vez. Não usa cookies e não sabemos quem é: cada página inventa um número ao acaso, que o servidor esquece em cerca de dois minutos. Contamos também, por dia, as linhas e paragens abertas e o uso de quatro funções ("Ir para aqui", mudar de cidade, ligar o tempo e desligar o mapa mais real). São só totais: não guardamos quem abriu o quê, nem contamos pesquisas, destinos ou veículos. As linhas mais vistas estão no menu ☰.`,
    kept: 'O que fica guardado', keeps: 'As paragens guardadas e as suas escolhas do mapa ficam só neste navegador, sem conta. Para mostrar as partidas, a página pergunta ao nosso servidor por essas paragens, sem dizer que são as suas, e o servidor não guarda essas perguntas. Se limpar os dados do navegador, a lista perde-se.',
    licence: 'Feito por Sérgio Sá. Código aberto, com licença MIT.',
  },
  en: {
    button: 'About this project', title: 'About',
    why: 'Why this project', reason: 'Mostly because it is a fun project. And hopefully it helps Portugal move ahead in the quality of its digitalisation.', uses: 'What it uses', inspiration: 'Inspiration', source: 'the code of that project', honest: 'What you are seeing', code: 'Code',
    tiles: 'base map', schema: 'schema of the base map data', tracks: 'map data, searchable places, metro, railway and tram tracks', metro: 'metro timetables', suburb: 'timetables, routes, GPS positions and alerts. We changed them: simpler paths, shorter alert titles, tidied stop names and estimated positions', suburbLicence: 'licence of the Carris Metropolitana data', suburbCopy: 'copy of the Carris Metropolitana timetable, used if its site does not answer', train: 'train timetable', trainCopy: 'copy of the CP timetable, used if its site does not answer', fertagus: 'train timetable and path', fertagusCopy: 'copy of the Fertagus timetable, used if its site does not answer', ferry: 'ferry timetables', ferryCopy: 'copy of the ferry timetable, used if the Transtejo Soflusa site does not answer', copy: 'copy of the metro timetable, used if the metro site does not answer', drawing: 'drawing the 3D map', weather: 'weather measurements, forecast and warnings. The clouds on the map are an illustration', heights: 'building heights on the more realistic map, worked out by us from the LiDAR survey (CC BY 4.0). The lit windows are an illustration', lamps: 'trees, from 2026, and street lamps and junctions with traffic lights, from 2020. The lights do not show their present colour',
    inspired: 'The idea comes from metropolitano.pt, the live 3D map of the Lisbon metro by Jose Maria Martins. This project has its own separate code.',
    estimated: 'Positions are estimated for now, from the last GPS and the timetable. The "Estimated now" button switches to real positions, 2 minutes behind. When the trip is in the published timetable, the page says whether the vehicle is on time (up to 1 minute early or 5 late), and +8 on the map means 8 minutes late.', tram: 'tram times and stops, copied by hand on 30/12/2026', trams: 'Trams 1, 18 and 22 are shown by timetable too, copied from the STCP website, because they are not in its open data.', trains: 'The urban trains are shown by timetable, without delays or cancellations. CP\'s regional and long-distance trains are not shown.', ferries: 'The ferries are shown by timetable too: we found no public data on their positions.',
    visits: 'Visits', counted: (day) => `${day ? `Total since ${day}. ` : ''}"Here now" means maps open on a screen in the last two minutes, in Lisbon and Porto. A visit is opening the site in a tab: reloading the page does not count again. There are no cookies and we do not know who you are: each page makes up a random number, which the server forgets in about two minutes. We also count, by day, the lines and stops opened and the use of four features ("Go here", changing city, switching the weather on and the more realistic map off). These are totals only: we do not keep who opened what, and do not count searches, destinations or vehicles. The most viewed lines are in the ☰ menu.`,
    kept: 'What is stored', keeps: 'Your saved stops and map choices stay in this browser only, with no account. To show departures, the page asks our server about those stops, without saying they are yours, and the server does not store these questions. If you clear the data of the browser, the list is lost.',
    licence: 'Made by Sérgio Sá. Open source, under the MIT licence.',
  },
};

/** @returns {{button, title, sections: {title, text?, links?: [name, address, detail?][]}[]}} */
export function about(lang, city = 'lisbon', visits = null) {
  const s = TEXT[lang];
  const own = CITIES[city];
  return {
    button: s.button,
    title: `${s.title} Olá Bus`,
    sections: [
      { title: s.why, text: s.reason },
      { title: s.honest, text: `${own[lang].what} ${s.estimated} ${own[lang].metro} ${s.trains}${own.ferry ? ` ${s.ferries}` : ''}${own.tram ? ` ${s.trams}` : ''}` },
      { title: s.visits, text: s.counted(visits?.since?.split('-').reverse().join('/')) },
      { title: s.kept, text: s.keeps },
      { title: s.uses, links: [
        ...own.data.map(([name, address]) => [name, address, own[lang].data]),
        ...(own.suburb ?? []).map(([name, address, what]) => [name, address, s[what]]),
        ...own.metro.map(([name, address, licence]) => [name, address, licence === null ? s.copy : s.metro + (licence ? `, ${licence}` : '')]),
        ...[...TRAINS, ...(own.trains ?? [])].map(([name, address, what]) => [name, address, s[what]]),
        ...(own.ferry ?? []).map(([name, address, copy]) => [name, address, copy === null ? s.ferryCopy : s.ferry]),
        ...(own.tram ?? []).map(([name, address]) => [name, address, s.tram]),
        ['IPMA', 'https://www.ipma.pt', s.weather],
        ['DGT', 'https://cdd.dgterritorio.gov.pt', s.heights],
        ...(own.lamps ? [['Lisboa Aberta', 'https://dados.cm-lisboa.pt', s.lamps]] : []),
        ['OpenStreetMap', 'https://www.openstreetmap.org/copyright', s.tracks],
        ['OpenFreeMap', 'https://openfreemap.org', s.tiles],
        ['OpenMapTiles', 'https://openmaptiles.org', s.schema],
        ['MapLibre GL JS', 'https://maplibre.org', s.drawing],
      ] },
      { title: s.inspiration, text: s.inspired, links: [['metropolitano.pt', 'https://metropolitano.pt/'], ['metrolisboa', 'https://github.com/Jose-Maria-Martins/metrolisboa', s.source]] },
      { title: s.code, text: `${s.licence} ${own[lang].official}`, links: [['GitHub', 'https://github.com/ee02217/ola-bus']] },
    ],
  };
}

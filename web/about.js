// The words and links of the "about" panel. What differs by city is in CITIES,
// so another city only needs its own entry there.
const CITIES = {
  lisbon: {
    data: [['Carris GTFS', 'https://www.carris.pt']],
    metro: [['Metropolitano de Lisboa GTFS', 'https://www.metrolisboa.pt/dados-abertos/', 'CC BY-SA 4.0'], ['Mobility Database', 'https://mobilitydatabase.org/feeds/gtfs/tld-716', null]],
    pt: {
      what: 'Mostra os autocarros e elétricos da Carris a circular num mapa 3D de Lisboa, e o metro.',
      data: 'horários, percursos e posições GPS',
      official: 'Este projeto não é um produto oficial da Carris nem do Metropolitano de Lisboa.',
    },
    en: {
      what: 'It shows Carris buses and trams moving on a 3D map of Lisbon, and the metro.',
      data: 'timetables, routes and GPS positions',
      official: 'This is not an official Carris or Metropolitano de Lisboa product.',
    },
  },
  porto: {
    metro: [['Metro do Porto GTFS', 'https://www.metrodoporto.pt/pages/337']],
    data: [
      ['STCP GTFS', 'https://dadosabertos.cm-porto.pt/dataset/horarios-paragens-e-rotas-stcp'],
      ['STCP GPS', 'https://dadosabertos.cm-porto.pt/dataset/urban-platform-bus-location'],
    ],
    pt: {
      what: 'Mostra os autocarros da STCP a circular num mapa 3D do Porto, e o metro. Os elétricos não aparecem porque a STCP não os inclui nos dados.',
      data: 'dados abertos do Porto, licença CC0',
      official: 'Este projeto não é um produto oficial da STCP nem da Metro do Porto.',
    },
    en: {
      what: 'It shows STCP buses moving on a 3D map of Porto, and the metro. The trams are missing because STCP does not include them in its data.',
      data: 'Porto open data, CC0 licence',
      official: 'This is not an official STCP or Metro do Porto product.',
    },
  },
};

const TEXT = {
  pt: {
    button: 'Sobre este projeto', title: 'Sobre o',
    why: 'Porquê este projeto', reason: 'Sobretudo porque é um projeto divertido. E, com sorte, ajuda Portugal a avançar na qualidade da digitalização.', uses: 'O que usa', inspiration: 'Inspiração', source: 'o código desse projeto', honest: 'O que está a ver', code: 'Código',
    tiles: 'mapa de base', schema: 'esquema dos dados do mapa de base', tracks: 'dados do mapa, locais da pesquisa e linhas do metro', metro: 'horários do metro', copy: 'cópia do horário do metro, usada se o site do metro não responder', drawing: 'desenho do mapa 3D',
    inspired: 'A ideia vem do metropolitano.pt, o mapa 3D ao vivo do metro de Lisboa, de Jose Maria Martins. O código deste projeto é independente.',
    estimated: 'As posições são estimadas para agora, a partir do último GPS e do horário. O botão "Estimado agora" muda para posições reais, com 2 minutos de atraso. O metro é diferente: os comboios aparecem onde o horário os põe, porque o metro não divulga a posição deles.',
    licence: 'Feito por Sérgio Sá. Código aberto, com licença MIT.',
  },
  en: {
    button: 'About this project', title: 'About',
    why: 'Why this project', reason: 'Mostly because it is a fun project. And hopefully it helps Portugal move ahead in the quality of its digitalisation.', uses: 'What it uses', inspiration: 'Inspiration', source: 'the code of that project', honest: 'What you are seeing', code: 'Code',
    tiles: 'base map', schema: 'schema of the base map data', tracks: 'map data, searchable places and metro tracks', metro: 'metro timetables', copy: 'copy of the metro timetable, used if the metro site does not answer', drawing: 'drawing the 3D map',
    inspired: 'The idea comes from metropolitano.pt, the live 3D map of the Lisbon metro by Jose Maria Martins. This project has its own separate code.',
    estimated: 'Positions are estimated for now, from the last GPS and the timetable. The "Estimated now" button switches to real positions, 2 minutes behind. The metro is different: trains are shown where the timetable puts them, because the metro does not publish their positions.',
    licence: 'Made by Sérgio Sá. Open source, under the MIT licence.',
  },
};

/** @returns {{button, title, sections: {title, text?, links?: [name, address, detail?][]}[]}} */
export function about(lang, city = 'lisbon') {
  const s = TEXT[lang];
  const own = CITIES[city];
  return {
    button: s.button,
    title: `${s.title} Olá Bus`,
    sections: [
      { title: s.why, text: s.reason },
      { title: s.honest, text: `${own[lang].what} ${s.estimated}` },
      { title: s.uses, links: [
        ...own.data.map(([name, address]) => [name, address, own[lang].data]),
        ...own.metro.map(([name, address, licence]) => [name, address, licence === null ? s.copy : s.metro + (licence ? `, ${licence}` : '')]),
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

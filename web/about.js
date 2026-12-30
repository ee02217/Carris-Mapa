// The words and links of the "about" panel. What differs by city is in CITIES,
// so another city only needs its own entry there.
const CITIES = {
  lisbon: {
    data: [['Carris GTFS', 'https://www.carris.pt']],
    pt: {
      why: 'Para ver todos os autocarros e elétricos da Carris a circular num mapa 3D de Lisboa, primeiro no telemóvel. Toque numa paragem para saber o que vem a caminho e quando deve chegar.',
      data: 'horários, percursos e posições GPS',
      official: 'Este projeto não é um produto oficial da Carris.',
    },
    en: {
      why: 'To see every Carris bus and tram moving on a 3D map of Lisbon, on a phone first. Tap a stop to find out what is on its way and when it should arrive.',
      data: 'timetables, routes and GPS positions',
      official: 'This is not an official Carris product.',
    },
  },
};

const TEXT = {
  pt: {
    button: 'Sobre este projeto', title: 'Sobre o Carris Mapa',
    why: 'Porquê este projeto', uses: 'O que usa', inspiration: 'Inspiração', honest: 'O que está a ver', code: 'Código',
    map: 'dados do mapa', tiles: 'mapa de base, com o esquema OpenMapTiles', drawing: 'desenho do mapa 3D',
    inspired: 'A ideia vem do metropolitano.pt, o mapa 3D ao vivo do metro de Lisboa, de Jose Maria Martins. O código deste projeto é independente.',
    estimated: 'As posições são estimadas para agora, a partir do último GPS e do horário. O botão "Estimado agora" muda para posições reais, com 2 minutos de atraso.',
    licence: 'Feito por Sérgio Sá. Código aberto, com licença MIT.',
  },
  en: {
    button: 'About this project', title: 'About Carris Mapa',
    why: 'Why this project', uses: 'What it uses', inspiration: 'Inspiration', honest: 'What you are seeing', code: 'Code',
    map: 'map data', tiles: 'base map, using the OpenMapTiles schema', drawing: 'drawing the 3D map',
    inspired: 'The idea comes from metropolitano.pt, the live 3D map of the Lisbon metro by Jose Maria Martins. This project has its own separate code.',
    estimated: 'Positions are estimated for now, from the last GPS and the timetable. The "Estimated now" button switches to real positions, 2 minutes behind.',
    licence: 'Made by Sérgio Sá. Open source, under the MIT licence.',
  },
};

/** @returns {{button, title, sections: {title, text?, links?: [name, address, detail?][]}[]}} */
export function about(lang, city = 'lisbon') {
  const s = TEXT[lang];
  const own = CITIES[city];
  return {
    button: s.button,
    title: s.title,
    sections: [
      { title: s.why, text: own[lang].why },
      { title: s.honest, text: s.estimated },
      { title: s.uses, links: [
        ...own.data.map(([name, address]) => [name, address, own[lang].data]),
        ['OpenStreetMap', 'https://www.openstreetmap.org/copyright', s.map],
        ['OpenFreeMap', 'https://openfreemap.org', s.tiles],
        ['MapLibre GL JS', 'https://maplibre.org', s.drawing],
      ] },
      { title: s.inspiration, text: s.inspired, links: [['metropolitano.pt', 'https://metropolitano.pt/']] },
      { title: s.code, text: `${s.licence} ${own[lang].official}`, links: [['GitHub', 'https://github.com/ee02217/Carris-Mapa']] },
    ],
  };
}

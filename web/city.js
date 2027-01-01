// Which city this page shows, from its address: / is Lisbon, /porto is Porto.
const CITIES = {
  lisboa: {
    path: '/', key: 'lisboa', api: '/api', name: 'Lisboa', operator: 'Carris', about: 'lisbon', saved: 'stops', places: 'lisboa',
    centre: [-9.1385, 38.714], centrePhone: [-9.1375, 38.7165], bearing: -15,
    bounds: [[-9.6, 38.35], [-8.35, 39.15]],
    suburbMargins: [[45, 10], [30, 9], [20, 7], [15, 5], [10, 4], [5, 3]], // of Carris Metropolitana
    margins: [[45, 11], [30, 9], [20, 6], [15, 5], [10, 4], [5, 3]], // from so many minutes ahead: minutes that held 9 in 10 estimates
    lamps: 'lisboa', signals: 'lisboa', trees: 'lisboa', heights: 'lisboa', trams: true, ferries: true, fertagus: true, suburb: true, bus: 'bus', metro: 'metro', train: 'train', side: { Azambuja: 1, Fertagus: -1 }, // beside the CP lines whose tracks it shares
  },
  porto: {
    path: '/porto', key: 'porto', api: '/api/porto', name: 'Porto', operator: 'STCP', about: 'porto', saved: 'stops-porto', places: 'porto',
    centre: [-8.614, 41.1465], centrePhone: [-8.6115, 41.1485], bearing: 10,
    bounds: [[-9.25, 40.4], [-7.85, 41.75]], // from Aveiro to Braga and Marco de Canaveses, by train
    heights: 'porto', trams: false, tramsByTimetable: true, rough: ['tram:18'], // the live data does not have them
    margins: [[45, 12], [30, 9], [20, 7], [15, 5], [10, 4], [5, 3]],
    metro: 'metroPorto', train: 'trainPorto', side: { A: -2, B: -1, Bx: -1, C: 0, E: 1, F: 2, Leixões: -1, Braga: 1, Guimarães: 2, Marco: 3 }, // these share a track through the centre, so draw them side by side
    bus: 'busPorto', dot: 'dotPorto', // blue, like the buses
  },
};
export const city = /^\/porto\/?$/.test(location.pathname) ? CITIES.porto : CITIES.lisboa;
export const otherCity = city === CITIES.porto ? CITIES.lisboa : CITIES.porto;

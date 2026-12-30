// Which city this page shows, from its address: / is Lisbon, /porto is Porto.
const CITIES = {
  lisboa: {
    path: '/', api: '/api', name: 'Lisboa', operator: 'Carris', about: 'lisbon', saved: 'stops', places: 'lisboa',
    credit: '<a href="https://www.carris.pt">Carris GTFS</a>, <a href="https://www.metrolisboa.pt/dados-abertos/">Metropolitano de Lisboa</a>, <a href="https://ttsl.pt">Transtejo Soflusa</a>',
    centre: [-9.1385, 38.714], centrePhone: [-9.1375, 38.7165], bearing: -15,
    bounds: [[-9.42, 38.52], [-8.95, 38.88]],
    trams: true, ferries: true, bus: 'bus', metro: 'metro', side: {},
  },
  porto: {
    path: '/porto', api: '/api/porto', name: 'Porto', operator: 'STCP', about: 'porto', saved: 'stops-porto', places: 'porto',
    credit: '<a href="https://dadosabertos.cm-porto.pt">STCP, Porto Digital</a>, <a href="https://www.metrodoporto.pt/pages/337">Metro do Porto</a>',
    centre: [-8.614, 41.1465], centrePhone: [-8.6115, 41.1485], bearing: 10,
    bounds: [[-8.86, 41.0], [-8.38, 41.36]],
    trams: false, tramsByTimetable: true, rough: ['tram:18'], // the live data does not have them
    metro: 'metroPorto', side: { A: -2, B: -1, Bx: -1, C: 0, E: 1, F: 2 }, // these share a track through the centre, so draw them side by side
    bus: 'busPorto', dot: 'dotPorto', // blue, like the buses
  },
};
export const city = /^\/porto\/?$/.test(location.pathname) ? CITIES.porto : CITIES.lisboa;
export const otherCity = city === CITIES.porto ? CITIES.lisboa : CITIES.porto;

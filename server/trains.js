// The urban trains of CP around Lisbon and Porto. CP's timetable covers the whole country in one
// file, and leaves out three things the map needs: which line a train is on, the path between
// stations and the accents in names. See docs/cp-findings.md.

// CP calls every urban train "U". Its lines are told apart by where a train begins or ends: a train is
// of the first line here that has one of its two ends. The colours are ours.
export const LINES = {
  lisboa: [
    ['Cascais', '00838F', ['Cascais', 'Cais do Sodre']],
    ['Sado', '8A5A2B', ['Barreiro', 'Setubal', 'Praias do Sado-A']],
    ['Sintra', '7B3FA0', ['Sintra', 'Mira Sintra - Melecas', 'Lisboa Rossio']],
    ['Azambuja', 'C2571A', ['Azambuja', 'Castanheira do Ribatejo', 'Alcantara - Terra', 'Lisboa Santa Apolonia']],
  ],
  porto: [
    ['Leixões', '4A5A70', ['Leca do Balio']],
    ['Guimarães', '8A5A2B', ['Guimaraes']],
    ['Marco', '5B6B2E', ['Marco de Canaveses', 'Penafiel', 'Caide', 'Valongo']],
    ['Braga', 'B0366F', ['Braga', 'Famalicao']],
    ['Aveiro', '00838F', ['Aveiro', 'Ovar']],
  ],
};

/** [name, colour] of the line that a train between these two stations belongs to, or null when it is not ours to show. */
export function lineOf(city, category, from, to) {
  if (category !== 'U') return null; // regional and long-distance trains
  return LINES[city].find(([, , ends]) => ends.includes(from) || ends.includes(to)) ?? null;
}

/** The two ends of a route. CP writes them into its number: "21-94_2006-94_30007". */
export const endsOf = (route) => route.split('-').slice(1);

// CP writes names without accents. These are the words that have them, checked against OpenStreetMap.
const ACCENTS = Object.fromEntries(`Abraão Águas Alcântara Algés Algueirão Apolónia Belém Braço Cabêda Cacém Caíde Campanhã Caniços Cête Coimbrões Cortegaça
  Famalicão Guimarães João Leça Livração Massamá Mazagão Meã Meleças Mercês Paço Póvoa Praça Romão Sacavém São Setúbal Sodré Suzão Válega`
  .split(/\s+/).map((word) => [word.normalize('NFD').replace(/\p{M}/gu, ''), word]));
export const stationName = (name) => name.replace(/\s+/g, ' ').trim().replace(/[A-Za-z]+/g, (word) => ACCENTS[word] ?? word);

/**
 * Trains that skip stations still pass them. Gives a function that puts the skipped stations of a list
 * back in, as far as other trains call there.
 * @param {string[][]} routes the stations of every kind of train, in order
 */
export function withSkipped(routes) {
  const between = new Map(); // "from|to" -> the longest known list of stations between them
  for (const route of routes) {
    for (const way of [route, [...route].reverse()]) {
      way.forEach((a, i) => way.slice(i + 1).forEach((b, k) => {
        if (k > (between.get(`${a}|${b}`)?.length ?? 0)) between.set(`${a}|${b}`, way.slice(i + 1, i + 1 + k));
      }));
    }
  }
  const fill = (a, b) => {
    const via = between.get(`${a}|${b}`);
    if (!via) return [b];
    return [...via, b].flatMap((s, i) => fill(i ? via[i - 1] : a, s));
  };
  return (list) => list.flatMap((s, i) => (i ? fill(list[i - 1], s) : [s]));
}

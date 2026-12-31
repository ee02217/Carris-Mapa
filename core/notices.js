// Notices: a strike or a disruption that the timetable does not know about. The server and the
// page use the same rules, so the map, the stops and "Go here" always leave out the same things.
//
// A notice is { kind, lines, from, until, reason, warn }: kind is 'live' (Carris or STCP), 'cm' (Carris Metropolitana), 'metro',
// 'ferry', 'train' (CP), 'fertagus' or 'tram'; lines is a list, or null for all; from and until are Unix times; and warn is
// true when it only warns, and nothing is left out.

const covers = (n, kind, line) => n.kind === kind && (!n.lines || line == null || n.lines.includes(line));

/** Notices in force at some moment between two times. Without `line`, those about any line of this kind. */
export const noticesFor = (notices, kind, line, from, to = from) => notices.filter((n) => covers(n, kind, line) && n.from <= to && from < n.until);

/** True when what the timetable plans for this line between two times cannot be relied on. */
export const halted = (notices, kind, line, from, to = from) => notices.some((n) => !n.warn && covers(n, kind, line) && n.from <= to && from < n.until);

/** The timetable for planning trips (see server/plan.js) without the trips a notice covers, even in part. */
export function withoutHalted(data, kind, notices) {
  if (!notices.some((n) => n.kind === kind && !n.warn)) return data;
  const patterns = data.patterns.map(([line, dest, shape, stops, paces, trips]) => {
    const lengths = paces.map((steps) => steps.reduce((a, b) => a + b, 0));
    return [line, dest, shape, stops, paces, trips.filter(([first, pace]) => !halted(notices, kind, line, data.start + first, data.start + first + lengths[pace]))];
  });
  return { ...data, patterns: patterns.filter((p) => p[5].length) };
}

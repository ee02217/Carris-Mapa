// STCP writes stop and line names in capitals. This only changes capitals and
// missing spaces. Abbreviations stay as they are: spelling them out would be guessing.

const SMALL = new Set(['a', 'o', 'e', 'as', 'os', 'à', 'ao', 'da', 'de', 'do', 'das', 'dos', 'em', 'na', 'no', 'via']);
// Initials seen in the STCP data. Others would only look odd ("Isep"), not be wrong.
const INITIALS = new Set(['AKI', 'APDL', 'BCG', 'CMM', 'CPN', 'CTT', 'EB', 'EB2', 'EDP', 'GNR', 'IKEA', 'IMTT', 'IPO', 'ISCAP', 'ISCET', 'ISEP', 'PSP', 'RTP', 'TIC', 'II', 'III', 'IV']);

export function readableName(name) {
  const count = (re) => (name.match(re) ?? []).length;
  if (count(/\p{Ll}/gu) > count(/\p{Lu}/gu)) return name; // already written normally
  const spaced = name.replace(/\.(?=\p{L}{2})(?!(RA|TA|GO)\b)/gu, '. ').replace(/\)(?=\p{L})/gu, ') ').replace(/(?<=\p{L})\(/gu, ' (').replace(/\s*-\s*(?=\p{Lu}[\p{Lu}.])/gu, ' - ').replace(/\s+/g, ' ').trim();
  let start = true; // of the name, or of a part after a dash or bracket
  return spaced.replace(/[\p{L}\d]+|[^\p{L}\d]+/gu, (part, at) => {
    if (!/[\p{L}\d]/u.test(part)) { if (/[-(/]/.test(part)) start = true; return part; }
    const low = part.toLocaleLowerCase('pt');
    const abbreviation = spaced[at + part.length] === '.' || spaced[at + part.length] === "'";
    if (!start && (part === 'D' && spaced[at + 1] === "'" || spaced[at - 1] === '.')) return part.length > 1 || part === 'D' && spaced[at + 1] === "'" ? low : part; // Vila d'Este, S.ra
    const small = !start && !abbreviation && SMALL.has(low);
    start = false;
    if (INITIALS.has(part) || /^\d/.test(part)) return part;
    return small ? low : low[0].toLocaleUpperCase('pt') + low.slice(1);
  });
}

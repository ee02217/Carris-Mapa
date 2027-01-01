// The trees of a city, packed like the lamps with one more byte each: its kind, its height and whether it stands in a street.
// Kinds are shapes and greens, not species: there are more than three hundred of those.
export const KINDS = ['leafy', 'evergreen', 'column', 'pine', 'palm', 'jacaranda', 'small', 'plane'];
const OF = [
  ['palm', /^(phoenix|washingtonia|trachycarpus|chamaerops|syagrus|butia|livistona|howea|arecastrum|dracaena|yucca|cordyline)/i],
  ['column', /^(cupressus(?! macrocarpa)|x?\s?cupressocyparis|populus nigra var\. italica|thuja|chamaecyparis|calocedrus|taxus)/i],
  ['pine', /^(pinus|cedrus|araucaria|abies|picea|casuarina|cupressus macrocarpa)/i],
  ['jacaranda', /^jacaranda/i],
  ['plane', /^(platanus|celtis|tipuana|ulmus|populus|eucalyptus)/i],
  ['small', /^(olea|citrus|nerium|lagerstroemia|prunus|cercis|pyrus|malus|punica|hibiscus|callistemon|crataegus|eriobotrya)/i],
  ['evergreen', /^(ligustrum|magnolia grandiflora|ficus|quercus (suber|ilex|rotundifolia)|ceratonia|laurus|schinus|grevillea|brachychiton|metrosideros|arbutus|persea|pittosporum)/i],
];
export const kindOf = (species) => KINDS.indexOf(OF.find(([, name]) => name.test(species.trim()))?.[0] ?? 'leafy');

const STEP = 2; // metres
export const packTree = ({ kind, height, street }) => (kind << 5) | (Math.min(15, Math.max(1, Math.round(height / STEP))) << 1) | (street ? 1 : 0);
export const unpackTree = (byte) => ({ kind: byte >> 5, height: ((byte >> 1) & 15) * STEP, street: Boolean(byte & 1) });

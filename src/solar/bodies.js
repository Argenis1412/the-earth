import { equatorialToScene } from './kepler.js';
import { visualRadius, SUN_VISUAL_RADIUS, MOON_VISUAL_RADIUS } from './scale.js';
import { normalizeText } from '../geography/coordinates.js';
import { t } from '../i18n/index.js';

/**
 * Physical catalogue. Poles are IAU north-pole directions (RA/Dec, J2000);
 * rotation periods are sidereal, in hours; the sign is the IAU one (negative = turns
 * clockwise about the listed pole). Venus and Uranus are negative; Pluto's "retrograde"
 * spin comes from its 122.5° axial tilt, not from the sign.
 * The Moon is tidally locked: its period equals its orbital period, so it is
 * oriented every frame instead of spun.
 */
export const BODIES = [
  { id: 'sun', kind: 'star', radiusKm: 695700, pole: [286.13, 63.87], rotationHours: 609.12, axialTiltDeg: 7.25, orbitDays: null, color: '#ffb52e' },
  { id: 'mercury', kind: 'planet', radiusKm: 2439.7, pole: [281.01, 61.45], rotationHours: 1407.5, axialTiltDeg: 0.034, orbitDays: 87.969, color: '#a39c94' },
  { id: 'venus', kind: 'planet', radiusKm: 6051.8, pole: [272.76, 67.16], rotationHours: -5832.5, axialTiltDeg: 177.36, orbitDays: 224.701, color: '#e6c27a' },
  { id: 'earth', kind: 'planet', radiusKm: 6371, pole: [0, 90], rotationHours: 23.9345, axialTiltDeg: 23.44, orbitDays: 365.256, color: '#4c8fe0' },
  { id: 'mars', kind: 'planet', radiusKm: 3389.5, pole: [317.68, 52.89], rotationHours: 24.6229, axialTiltDeg: 25.19, orbitDays: 686.980, color: '#d2683f' },
  { id: 'jupiter', kind: 'planet', radiusKm: 69911, pole: [268.06, 64.5], rotationHours: 9.925, axialTiltDeg: 3.13, orbitDays: 4332.589, color: '#d9b48a' },
  { id: 'saturn', kind: 'planet', radiusKm: 58232, pole: [40.59, 83.54], rotationHours: 10.656, axialTiltDeg: 26.73, orbitDays: 10759.22, color: '#e3cf9c' },
  { id: 'uranus', kind: 'planet', radiusKm: 25362, pole: [257.31, -15.18], rotationHours: -17.24, axialTiltDeg: 97.77, orbitDays: 30685.4, color: '#8fd6dc' },
  { id: 'neptune', kind: 'planet', radiusKm: 24622, pole: [299.36, 43.46], rotationHours: 16.11, axialTiltDeg: 28.32, orbitDays: 60189.0, color: '#4a74e8' },
  { id: 'pluto', kind: 'dwarf', radiusKm: 1188.3, pole: [132.99, -6.16], rotationHours: 153.29, axialTiltDeg: 122.53, orbitDays: 90560.0, color: '#c7a98a' },
  { id: 'moon', kind: 'moon', radiusKm: 1737.4, pole: [269.99, 66.54], rotationHours: null, axialTiltDeg: 1.54, orbitDays: 27.322, color: '#b9b9bd' },
];

export const BODY_BY_ID = Object.fromEntries(BODIES.map((b) => [b.id, b]));

/** Planets (and Pluto) that have a Keplerian orbit around the Sun. */
export const ORBITING_IDS = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

/**
 * Unit vector of a body's north pole in the scene frame.
 * @param {string} id
 */
export function poleDirection(id) {
  const [ra, dec] = BODY_BY_ID[id].pole;
  return equatorialToScene(ra, dec);
}

/**
 * Drawn radius of a body in scene units.
 * @param {string} id
 */
export function bodyVisualRadius(id) {
  if (id === 'sun') return SUN_VISUAL_RADIUS;
  if (id === 'moon') return MOON_VISUAL_RADIUS;
  return visualRadius(BODY_BY_ID[id].radiusKm);
}

/**
 * Resolves a search string (e.g. "Mars", "Marte", "sun", "sol") to a celestial body record.
 * @param {string} query
 * @param {'en' | 'es'} [lang]
 */
export function resolveCelestialBody(query, lang = 'en') {
  if (!query) return null;
  const raw = query.trim();
  const normalized = normalizeText(raw);
  if (!normalized) return null;

  for (const body of BODIES) {
    const names = [
      normalizeText(body.id),
      normalizeText(t(`solar.${body.id}`, {}, 'en')),
      normalizeText(t(`solar.${body.id}`, {}, 'es')),
    ];
    if (names.includes(normalized)) {
      return {
        kind: 'body',
        id: body.id,
        label: t(`solar.${body.id}`, {}, lang),
        radiusKm: body.radiusKm,
        ref: { kind: 'body', id: body.id },
      };
    }
  }
  return null;
}

/**
 * Searches celestial bodies matching a query for autocomplete suggestions.
 * @param {string} query
 * @param {'en' | 'es'} [lang]
 */
export function searchCelestialBodies(query, lang = 'en') {
  if (!query) return [];
  const normalized = normalizeText(query.trim());
  if (!normalized) return [];

  const results = [];
  for (const body of BODIES) {
    const enName = normalizeText(t(`solar.${body.id}`, {}, 'en'));
    const esName = normalizeText(t(`solar.${body.id}`, {}, 'es'));
    const idName = normalizeText(body.id);

    const matches =
      enName.startsWith(normalized) ||
      esName.startsWith(normalized) ||
      idName.startsWith(normalized) ||
      (normalized.length >= 2 && (enName.includes(normalized) || esName.includes(normalized)));

    if (matches) {
      const label = t(`solar.${body.id}`, {}, lang);
      const sub = t(`solar.kind.${body.kind}`, {}, lang);
      results.push({
        label,
        sub,
        value: label,
        kind: 'body',
        bodyId: body.id,
      });
    }
  }
  return results;
}

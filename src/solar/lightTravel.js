import { BODY_BY_ID } from './bodies.js';
import {
  AU_KM,
  LIGHT_SPEED_KM_S,
  centuriesSinceJ2000,
  heliocentricPosition,
  moonGeocentricPosition,
} from './kepler.js';

/** Speed of Voyager 1 in km/s (approx 17 km/s ≈ 61,200 km/h). */
export const VOYAGER1_SPEED_KM_S = 17.0;
/** Jet airliner cruising speed in km/h. */
export const AIRLINER_SPEED_KM_H = 850.0;

/**
 * Returns the heliocentric coordinates (in km, ecliptic frame) of a body at a given date.
 * For the Sun, this is (0, 0, 0).
 * For the Moon, this combines Earth's heliocentric position with Moon's geocentric position.
 * @param {string} id
 * @param {Date} [date]
 * @returns {{x: number, y: number, z: number}}
 */
export function bodyPositionKm(id, date = new Date()) {
  if (id === 'sun') {
    return { x: 0, y: 0, z: 0 };
  }
  const T = centuriesSinceJ2000(date);
  if (id === 'moon') {
    const earthAu = heliocentricPosition('earth', T);
    const moonGeoKm = moonGeocentricPosition(T);
    return {
      x: earthAu.x * AU_KM + moonGeoKm.x,
      y: earthAu.y * AU_KM + moonGeoKm.y,
      z: earthAu.z * AU_KM + moonGeoKm.z,
    };
  }
  const au = heliocentricPosition(id, T);
  return {
    x: au.x * AU_KM,
    y: au.y * AU_KM,
    z: au.z * AU_KM,
  };
}

/**
 * Calculates straight-line Euclidean distance between two bodies in km and AU,
 * along with light travel time in seconds.
 * @param {string} idA
 * @param {string} idB
 * @param {Date} [date]
 * @returns {{
 *   centerKm: number,
 *   surfaceKm: number,
 *   au: number,
 *   lightSeconds: number,
 * }}
 */
export function bodyDistance(idA, idB, date = new Date()) {
  const posA = bodyPositionKm(idA, date);
  const posB = bodyPositionKm(idB, date);

  const dx = posA.x - posB.x;
  const dy = posA.y - posB.y;
  const dz = posA.z - posB.z;
  const centerKm = Math.hypot(dx, dy, dz);

  const radA = BODY_BY_ID[idA]?.radiusKm || 0;
  const radB = BODY_BY_ID[idB]?.radiusKm || 0;
  const surfaceKm = Math.max(0, centerKm - radA - radB);

  const au = centerKm / AU_KM;
  const lightSeconds = centerKm / LIGHT_SPEED_KM_S;

  return {
    centerKm,
    surfaceKm,
    au,
    lightSeconds,
  };
}

/**
 * Formats a duration in seconds as automatic human-readable light travel time.
 * e.g., "1.3 s", "8 min 19 s", "4 h 10 min".
 * @param {number} seconds
 * @param {string} [lang='en']
 * @returns {string}
 */
export function formatLightTime(seconds, lang = 'en') {
  if (seconds < 60) {
    const formattedSec = (lang === 'es' ? seconds.toFixed(1).replace('.', ',') : seconds.toFixed(1));
    return `${formattedSec} s`;
  }

  if (seconds < 3600) {
    let mins = Math.floor(seconds / 60);
    let secs = Math.round(seconds % 60);
    if (secs === 60) {
      mins += 1;
      secs = 0;
    }
    return `${mins} min ${secs} s`;
  }

  let hours = Math.floor(seconds / 3600);
  let mins = Math.round((seconds % 3600) / 60);
  if (mins === 60) {
    hours += 1;
    mins = 0;
  }
  return `${hours} h ${mins} min`;
}

/**
 * Formats an Astronomical Unit (AU) value with appropriate precision and localized decimal separator.
 * @param {number} au
 * @param {string} [lang='en']
 * @returns {string}
 */
export function formatAu(au, lang = 'en') {
  const decimals = au < 0.05 ? 4 : au < 10 ? 3 : 2;
  const str = au.toFixed(decimals);
  const localized = lang === 'es' ? str.replace('.', ',') : str;
  const unit = lang === 'es' ? 'UA' : 'AU';
  return `${localized} ${unit}`;
}

/**
 * Calculates human-readable travel time comparisons for light, Voyager 1, and airliner.
 * @param {number} distanceKm
 * @param {string} [lang='en']
 * @returns {{
 *   light: string,
 *   voyager1: string,
 *   airliner: string,
 * }}
 */
export function travelTimeComparisons(distanceKm, lang = 'en') {
  const lightSec = distanceKm / LIGHT_SPEED_KM_S;
  const voyagerSec = distanceKm / VOYAGER1_SPEED_KM_S;
  const airlinerHours = distanceKm / AIRLINER_SPEED_KM_H;

  const formatLongDuration = (hours) => {
    const days = hours / 24;
    const years = days / 365.25;
    const isEs = lang === 'es';
    if (years >= 100) {
      const y = Math.round(years);
      return `${y.toLocaleString(isEs ? 'es-ES' : 'en-US')} ${isEs ? 'años' : 'years'}`;
    }
    if (years >= 1) {
      const y = (isEs ? years.toFixed(1).replace('.', ',') : years.toFixed(1));
      return `${y} ${isEs ? (years < 1.05 ? 'año' : 'años') : (years < 1.05 ? 'year' : 'years')}`;
    }
    if (days >= 1) {
      const d = Math.round(days);
      return `${d} ${isEs ? (d === 1 ? 'día' : 'días') : (d === 1 ? 'day' : 'days')}`;
    }
    const h = Math.round(hours);
    return `${h} h`;
  };

  return {
    light: formatLightTime(lightSec, lang),
    voyager1: formatLongDuration(voyagerSec / 3600),
    airliner: formatLongDuration(airlinerHours),
  };
}

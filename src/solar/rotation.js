import { julianDate } from './kepler.js';

const EARTH_DAY_HOURS = 23.9345;

/** One Earth day lasts this many real seconds on screen; other bodies keep their true ratios. */
export const SPIN_SECONDS_PER_EARTH_DAY = 60;

/**
 * Greenwich Mean Sidereal Time in radians [0, 2π), matching J2000 +X = vernal equinox.
 * Formula: IAU 1982 / Meeus (accurate to < 0.1 s within 1800–2050).
 * @param {Date} date
 * @returns {number} Angle in radians
 */
export function greenwichMeanSiderealAngle(date) {
  const jd = julianDate(date);
  const T = (jd - 2451545.0) / 36525;
  const gmstDeg =
    280.46061837 +
    360.98564736629 * (jd - 2451545.0) +
    0.000387933 * T * T -
    (T * T * T) / 38710000;
  const wrapped = ((gmstDeg % 360) + 360) % 360;
  return (wrapped * Math.PI) / 180;
}

/**
 * Angular speed (rad/s of real time) for a body with the given sidereal period.
 * Negative periods (retrograde rotators) give negative speeds.
 * @param {number} rotationHours
 */
export function spinRate(rotationHours) {
  return ((2 * Math.PI) / SPIN_SECONDS_PER_EARTH_DAY) * (EARTH_DAY_HOURS / rotationHours);
}

/**
 * Seconds of real time a body needs for one full turn at the on-screen speed.
 * @param {number} rotationHours
 */
export function secondsPerTurn(rotationHours) {
  return Math.abs((2 * Math.PI) / spinRate(rotationHours));
}

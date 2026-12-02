/**
 * Catalog of simulation speeds and orbital period data.
 */

export const SPEED_PRESETS = [
  { id: 'hour', labelKey: 'sim.speed.hour', secondsPerSec: 3600 },
  { id: 'day', labelKey: 'sim.speed.day', secondsPerSec: 86400 },
  { id: 'week', labelKey: 'sim.speed.week', secondsPerSec: 7 * 86400 },
  { id: 'month', labelKey: 'sim.speed.month', secondsPerSec: 30 * 86400 },
  { id: 'year', labelKey: 'sim.speed.year', secondsPerSec: 365.25 * 86400 },
  { id: 'decade', labelKey: 'sim.speed.decade', secondsPerSec: 3652.5 * 86400 },
];

export const SPEED_PRESET_BY_ID = Object.fromEntries(
  SPEED_PRESETS.map((p) => [p.id, p]),
);

/**
 * Approximate orbital periods in days (used for trail length and aliasing checks).
 */
export const ORBITAL_PERIOD_DAYS = {
  mercury: 87.97,
  venus: 224.7,
  earth: 365.256,
  mars: 686.98,
  jupiter: 4332.59,
  saturn: 10759.22,
  uranus: 30685.4,
  neptune: 60189.0,
  pluto: 90560.0,
  moon: 27.3216,
};

/**
 * Calculates Moon orbital visibility to avoid fast flickering/aliasing at high speeds.
 * Fades smoothly from 1.0 at <= 30 d/s (month) down to 0 at >= 120 d/s.
 * @param {number} absSpeedSeconds
 * @returns {number} 0 to 1
 */
export function moonVisibilityFactor(absSpeedSeconds) {
  const daysPerSec = absSpeedSeconds / 86400;
  if (daysPerSec <= 30) return 1.0;
  if (daysPerSec >= 120) return 0.0;
  const k = (daysPerSec - 30) / (120 - 30);
  return 1.0 - k * k * (3 - 2 * k);
}

/**
 * Calculates trail duration in simulated milliseconds for each planet.
 * Covers roughly 25% - 35% of the orbit, capped appropriately.
 * @param {string} bodyId
 * @returns {number} duration in ms
 */
export function trailDurationMs(bodyId) {
  const days = ORBITAL_PERIOD_DAYS[bodyId] || 365.25;
  const fraction = bodyId === 'moon' ? 0.8 : 0.3;
  return days * fraction * 86400 * 1000;
}

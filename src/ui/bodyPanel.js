import { BODY_BY_ID } from '../solar/bodies.js';
import { bodyDistance, formatAu } from '../solar/lightTravel.js';
import { getLang, onLangChange, t } from '../i18n/index.js';

const $ = (selector, parent = document) => parent.querySelector(selector);

/**
 * Creates the celestial body details card component.
 * @param {{
 *   solar: ReturnType<import('../solar/createSolarSystem.js').createSolarSystem>,
 *   onSetAsStop?: (slotId: string, bodyPoint: { id: string, label: string, kind: string, ref: object }) => void,
 * }} options
 */
export function createBodyPanel({ solar, onSetAsStop } = {}) {
  const cardEl = $('#bodyCard');
  if (!cardEl) {
    throw new Error('Element #bodyCard not found in DOM.');
  }

  const swatchEl = $('#bodyColorSwatch', cardEl);
  const nameEl = $('#bodyName', cardEl);
  const subEl = $('#bodySub', cardEl);
  const closeBtn = $('#btnBodyClose', cardEl);
  const diameterEl = $('#bodyDiameter', cardEl);
  const distanceSunEl = $('#bodyDistanceSun', cardEl);
  const orbitPeriodEl = $('#bodyOrbitPeriod', cardEl);
  const dayLengthEl = $('#bodyDayLength', cardEl);
  const axialTiltEl = $('#bodyAxialTilt', cardEl);
  const btnAsA = $('#btnBodyAsA', cardEl);
  const btnAsB = $('#btnBodyAsB', cardEl);

  let currentBodyId = null;

  function formatDayLength(body, lang) {
    if (body.id === 'moon') {
      return lang === 'es' ? '27,3 días (acoplada)' : '27.3 days (tidally locked)';
    }
    if (body.rotationHours == null) return '—';
    const absH = Math.abs(body.rotationHours);
    const isEs = lang === 'es';
    if (absH < 48) {
      const hStr = isEs ? absH.toFixed(1).replace('.', ',') : absH.toFixed(1);
      return `${hStr} h`;
    }
    const days = absH / 24;
    const dStr = isEs ? days.toFixed(1).replace('.', ',') : days.toFixed(1);
    return `${dStr} ${isEs ? 'días' : 'days'}`;
  }

  function formatOrbitPeriod(body, lang) {
    if (body.orbitDays == null) return '—';
    const isEs = lang === 'es';
    if (body.orbitDays < 365) {
      const dStr = isEs ? body.orbitDays.toFixed(1).replace('.', ',') : body.orbitDays.toFixed(1);
      return `${dStr} ${isEs ? 'días' : 'days'}`;
    }
    const years = body.orbitDays / 365.25;
    const yStr = isEs ? years.toFixed(2).replace('.', ',') : years.toFixed(2);
    return `${yStr} ${isEs ? 'años' : 'years'}`;
  }

  function render() {
    if (!currentBodyId) return;
    const body = BODY_BY_ID[currentBodyId];
    if (!body) return;

    const lang = getLang();
    const isEs = lang === 'es';

    nameEl.textContent = t(`solar.${body.id}`, {}, lang);
    subEl.textContent = t(`solar.kind.${body.kind}`, {}, lang);

    swatchEl.style.backgroundColor = body.color;
    swatchEl.style.boxShadow = `0 0 12px ${body.color}`;

    const diameterKm = Math.round(body.radiusKm * 2);
    diameterEl.textContent = `${diameterKm.toLocaleString(isEs ? 'es-ES' : 'en-US')} km`;

    // Real-time distance to Sun
    if (body.id === 'sun') {
      distanceSunEl.textContent = '0 km (0 AU)';
    } else {
      const curDate = solar?.getSimTime?.() || new Date();
      const d = bodyDistance(body.id, 'sun', curDate);
      const millionKm = (d.centerKm / 1e6).toFixed(1);
      const mKmStr = isEs ? millionKm.replace('.', ',') : millionKm;
      distanceSunEl.textContent = `${formatAu(d.au, lang)} (${mKmStr}M km)`;
    }

    orbitPeriodEl.textContent = formatOrbitPeriod(body, lang);
    dayLengthEl.textContent = formatDayLength(body, lang);
    axialTiltEl.textContent = body.axialTiltDeg != null ? `${body.axialTiltDeg}°` : '—';
  }

  function show(bodyId) {
    const body = BODY_BY_ID[bodyId];
    if (!body) return false;

    currentBodyId = bodyId;
    render();
    cardEl.hidden = false;
    cardEl.classList.add('visible');
    return true;
  }

  function hide() {
    cardEl.hidden = true;
    cardEl.classList.remove('visible');
    currentBodyId = null;
  }

  closeBtn?.addEventListener('click', hide);

  btnAsA?.addEventListener('click', () => {
    if (!currentBodyId) return;
    const body = BODY_BY_ID[currentBodyId];
    onSetAsStop?.('A', {
      kind: 'body',
      id: body.id,
      label: t(`solar.${body.id}`, {}, getLang()),
      radiusKm: body.radiusKm,
      ref: { kind: 'body', id: body.id },
    });
  });

  btnAsB?.addEventListener('click', () => {
    if (!currentBodyId) return;
    const body = BODY_BY_ID[currentBodyId];
    onSetAsStop?.('B', {
      kind: 'body',
      id: body.id,
      label: t(`solar.${body.id}`, {}, getLang()),
      radiusKm: body.radiusKm,
      ref: { kind: 'body', id: body.id },
    });
  });

  onLangChange(() => render());

  // Update distance to Sun when simulation runs
  solar?.onSimulationChange?.(() => {
    if (currentBodyId && !cardEl.hidden && currentBodyId !== 'sun') {
      const curDate = solar.getSimTime();
      const d = bodyDistance(currentBodyId, 'sun', curDate);
      const lang = getLang();
      const isEs = lang === 'es';
      const millionKm = (d.centerKm / 1e6).toFixed(1);
      const mKmStr = isEs ? millionKm.replace('.', ',') : millionKm;
      distanceSunEl.textContent = `${formatAu(d.au, lang)} (${mKmStr}M km)`;
    }
  });

  return {
    show,
    hide,
    render,
    getCurrentBodyId: () => currentBodyId,
  };
}

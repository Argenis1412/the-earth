import { SPEED_PRESETS } from '../solar/simulation.js';
import { getLang, onLangChange, t } from '../i18n/index.js';

const $ = (selector, parent = document) => parent.querySelector(selector);

/**
 * Formats a Date object into a readable UTC date string.
 * @param {Date} date
 * @param {'en' | 'es'} lang
 */
function formatSimDate(date, lang = 'en') {
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Creates and manages the simulation timeline bar.
 *
 * @param {{
 *   solar: ReturnType<import('../solar/createSolarSystem.js').createSolarSystem>,
 *   simulateBtn: HTMLButtonElement,
 * }} options
 */
export function createTimeBar({ solar, simulateBtn }) {
  const timeBarEl = $('#timeBar');
  if (!timeBarEl) {
    throw new Error('Element #timeBar not found in DOM.');
  }

  const dateTextEl = $('#simDateText', timeBarEl);
  const btnPlay = $('#btnSimPlay', timeBarEl);
  const btnDirection = $('#btnSimDirection', timeBarEl);
  const btnToday = $('#btnSimToday', timeBarEl);
  const speedButtons = timeBarEl.querySelectorAll('.sim-speed-btn');

  let visible = false;
  let updateUrlTimer = 0;

  function syncUrlParam(simDate) {
    clearTimeout(updateUrlTimer);
    updateUrlTimer = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      if (visible) {
        params.set('t', simDate.toISOString().slice(0, 10));
      } else {
        params.delete('t');
      }
      const query = params.toString();
      const newUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
      window.history.replaceState({}, '', newUrl);
    }, 400);
  }

  function render(simDate, isPlaying, speedId, direction) {
    const lang = getLang();
    if (dateTextEl) {
      dateTextEl.textContent = formatSimDate(simDate, lang);
    }

    if (btnPlay) {
      btnPlay.setAttribute('aria-label', t(isPlaying ? 'sim.pause' : 'sim.play'));
      btnPlay.setAttribute('title', t(isPlaying ? 'sim.pause' : 'sim.play'));
      btnPlay.innerHTML = isPlaying
        ? '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>'
        : '<svg viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20"/></svg>';
    }

    if (btnDirection) {
      const isReverse = direction === -1;
      btnDirection.setAttribute('aria-pressed', String(isReverse));
      btnDirection.setAttribute('aria-label', t(isReverse ? 'sim.forward' : 'sim.reverse'));
      btnDirection.setAttribute('title', t(isReverse ? 'sim.forward' : 'sim.reverse'));
      btnDirection.innerHTML = isReverse
        ? '<svg viewBox="0 0 24 24"><polygon points="19,20 9,12 19,4"/><line x1="5" y1="4" x2="5" y2="20"/></svg>'
        : '<svg viewBox="0 0 24 24"><polygon points="5,4 15,12 5,20"/><line x1="19" y1="4" x2="19" y2="20"/></svg>';
    }

    speedButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.speed === speedId);
    });

    syncUrlParam(simDate);
  }

  function setVisible(show) {
    visible = show;
    timeBarEl.hidden = !show;
    simulateBtn?.setAttribute('aria-pressed', String(show));
    if (show) {
      solar.setPlaying(true);
    } else {
      solar.setPlaying(false);
    }
    syncUrlParam(solar.getSimTime());
  }

  simulateBtn?.addEventListener('click', () => {
    setVisible(!visible);
  });

  btnPlay?.addEventListener('click', () => {
    solar.setPlaying(!solar.isPlaying());
  });

  btnDirection?.addEventListener('click', () => {
    solar.setDirection(solar.getDirection() === 1 ? -1 : 1);
  });

  btnToday?.addEventListener('click', () => {
    solar.resetToToday();
  });

  speedButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      solar.setSpeedPresetId(btn.dataset.speed);
    });
  });

  solar.onSimulationChange((curDate, isPlaying, speedId, direction) => {
    render(curDate, isPlaying, speedId, direction);
  });

  onLangChange(() => {
    render(solar.getSimTime(), solar.isPlaying(), solar.getSpeedPresetId(), solar.getDirection());
  });

  render(solar.getSimTime(), solar.isPlaying(), solar.getSpeedPresetId(), solar.getDirection());

  return {
    setVisible,
    isVisible: () => visible,
  };
}

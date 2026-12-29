const BASE_URL = 'https://livescore-sadit2730.up.railway.app/api';

let currentLeague = 'PL';
let currentSection = 'matches';
let cooldownUntil = 0;

const cache = new Map();
const CACHE_TTL_MS = 60_000;

const content = document.getElementById('content');

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

function setInfo(html, isError = false) {
  content.innerHTML = `<p class="${isError ? 'error-msg' : 'loading'}">${html}</p>`;
}

function getThrottleDelayMs(headers, status) {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const sec = Number(retryAfter);
    if (!Number.isNaN(sec)) return sec * 1000;
    const dateMs = Date.parse(retryAfter);
    if (!Number.isNaN(dateMs)) return dateMs - Date.now();
  }

  const remainingRaw = headers.get('x-requests-available-remaining') ?? headers.get('x-ratelimit-remaining');
  const resetRaw = headers.get('x-request-counter-reset') ?? headers.get('x-ratelimit-reset');
  const remaining = remainingRaw !== null ? Number(remainingRaw) : null;

  if (remaining === 0 && resetRaw) {
    const sec = Number(resetRaw);
    if (!Number.isNaN(sec)) return Math.min(sec * 1000, 65_000);
  }

  return status === 429 ? 10_000 : 0;
}

async function fetchData(endpoint, maxRetries = 3) {
  const cached = cache.get(endpoint);
  if (cached && Date.now() - cached.time < CACHE_TTL_MS) return cached.data;

  const now = Date.now();
  if (cooldownUntil > now) {
    const waitSec = Math.ceil((cooldownUntil - now) / 1000);
    setInfo(`Rate limit aktif. Menunggu ${waitSec} detik...`);
    await sleep(cooldownUntil - now);
  }

  let attempt = 0;
  while (attempt <= maxRetries) {
    const res = await fetch(`${BASE_URL}${endpoint}`, { headers: { 'X-Auth-Token': API_KEY } });
    const delayMs = getThrottleDelayMs(res.headers, res.status);
    const remainingRaw = res.headers.get('x-requests-available-remaining') ?? res.headers.get('x-ratelimit-remaining');

    if (res.status === 429) {
      attempt++;
      const waitMs = delayMs || 10_000;
      cooldownUntil = Date.now() + waitMs;
      setInfo(`Rate limit. Retry ${attempt}/${maxRetries} dalam ${Math.ceil(waitMs / 1000)}s...`);
      await sleep(waitMs);
      continue;
    }

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
    }

    if (remainingRaw !== null && Number(remainingRaw) <= 1 && delayMs > 0) {
      cooldownUntil = Date.now() + delayMs;
    }

    const data = await res.json();
    cache.set(endpoint, { time: Date.now(), data });
    return data;
  }

  throw new Error('Gagal mengambil data setelah beberapa percobaan');
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatTime(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

async function loadMatches() {
  setInfo('memuat data...');
  try {
    const data = await fetchData(`/competitions/${currentLeague}/matches?status=TIMED,IN_PLAY,PAUSED,FINISHED`);
    const matches = (data.matches || []).slice(-20).reverse();

    if (!matches.length) { setInfo('tidak ada pertandingan.'); return; }

    content.innerHTML = matches.map((m) => {
      const isLive = m.status === 'IN_PLAY' || m.status === 'PAUSED';
      const isFinished = m.status === 'FINISHED';
      const scoreHome = m.score?.fullTime?.home ?? '-';
      const scoreAway = m.score?.fullTime?.away ?? '-';
      const statusText = isLive ? 'LIVE' : isFinished ? 'Selesai' : formatTime(m.utcDate);
      const homeName = m.homeTeam?.shortName || m.homeTeam?.name || 'Home';
      const awayName = m.awayTeam?.shortName || m.awayTeam?.name || 'Away';

      return `
        <div class="match-card">
          <div class="match-date">${formatDate(m.utcDate)}</div>
          <div class="match-teams">
            <div class="teams">${homeName} vs ${awayName}</div>
            ${isFinished || isLive ? `<div class="score">${scoreHome} - ${scoreAway}</div>` : ''}
            <div class="status ${isLive ? 'live' : ''}">${statusText}</div>
          </div>
        </div>
      `;
    }).join('');
  } catch (e) {
    setInfo(`Gagal memuat data.<br><small>${e.message}</small>`, true);
  }
}

async function loadStandings() {
  setInfo('memuat data...');
  try {
    const data = await fetchData(`/competitions/${currentLeague}/standings`);
    const table = data.standings?.[0]?.table || [];

    content.innerHTML = `
      <table class="standings-table">
        <thead>
          <tr>
            <th>#</th><th>Tim</th><th>Main</th><th>M</th><th>S</th><th>K</th><th class="pts">Pts</th>
          </tr>
        </thead>
        <tbody>
          ${table.map((t) => `
            <tr>
              <td class="pos">${t.position}</td>
              <td class="team-name">${t.team?.shortName || t.team?.name || '-'}</td>
              <td>${t.playedGames}</td>
              <td>${t.won}</td>
              <td>${t.draw}</td>
              <td>${t.lost}</td>
              <td class="pts">${t.points}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  } catch (e) {
    setInfo(`Gagal memuat data.<br><small>${e.message}</small>`, true);
  }
}

function loadContent() {
  if (currentSection === 'matches') loadMatches();
  else loadStandings();
}

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    btn.classList.add('active');
    currentLeague = btn.dataset.league;
    loadContent();
  });
});

document.querySelectorAll('.sec-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.sec-tab').forEach((t) => t.classList.remove('active'));
    btn.classList.add('active');
    currentSection = btn.dataset.section;
    loadContent();
  });
});

loadContent();

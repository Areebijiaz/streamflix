/* ================================================================
   StreamFlix — tmdb-features.js
   NEW FEATURES (additive, no existing features removed):
   1. TMDB Live API integration
   2. Full Season/Episode browser in modal
   3. Anime, Documentaries, Stand-Up, International category pages
   4. Personalized recommendations (after 3+ watched titles)
   ================================================================ */
'use strict';

// ================================================================
// FEATURE 1: TMDB API INTEGRATION
// ================================================================
// BUG FIX 9: TMDB proxy fallback to direct API
// Previously, tmdbFetch() only called /api/tmdb (the backend proxy).
// On a static host or file:// that proxy doesn't exist, so ALL four
// category pages (Anime, Docs, Stand-Up, International) were broken.
//
// New strategy:
//   1. If on file://, skip straight to direct API.
//   2. Otherwise try the proxy first. If it returns a non-OK status
//      (404, 502, etc.) we treat the proxy as absent and fall back.
//   3. Direct API requires a TMDB read-access token or v3 API key.
//      We store it under 'sf_tmdb_key' in localStorage. If absent,
//      we inject a one-time setup banner that lets the user paste
//      their key (free at themoviedb.org).
//
// All existing logic, caching, and offline message behaviour is
// preserved — we only change the fetch strategy inside tmdbFetch().
const TMDB_PROXY   = '/api/tmdb'; // serverless proxy (optional)
const TMDB_BASE    = 'https://api.themoviedb.org/3';
const TMDB_IMG     = 'https://image.tmdb.org/t/p/w500';
const TMDB_BACKDROP= 'https://image.tmdb.org/t/p/original';

const TMDB_KEY_LS  = 'sf_tmdb_key';       // localStorage key for user-supplied API key
const TMDB_API_KEY = '5364f3d649c173d3bceac2fb31ebcd58'; // hardcoded default key

// In-memory TMDB cache so we don't spam the API
const tmdbCache = {};

// Tracks whether the proxy has already been found absent this session
let _proxyAbsent = location.protocol === 'file:';

function getTmdbApiKey() {
  try { return localStorage.getItem(TMDB_KEY_LS) || TMDB_API_KEY; } catch (_) { return TMDB_API_KEY; }
}

function injectTmdbKeyBanner() {
  if (document.getElementById('sf-tmdb-key-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'sf-tmdb-key-banner';
  banner.style.cssText = `
    position:fixed;bottom:20px;left:50%;transform:translateX(-50%);
    background:#1a1a1a;border:1px solid rgba(229,9,20,0.5);border-radius:10px;
    padding:20px 24px;z-index:99990;max-width:520px;width:90%;
    box-shadow:0 8px 32px rgba(0,0,0,0.7);font-size:14px;color:#ccc;
  `;
  banner.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px;">
      <strong style="color:#fff;font-size:15px;">📡 TMDB API Key Required</strong>
      <button onclick="document.getElementById('sf-tmdb-key-banner').remove()"
        style="background:none;border:none;color:#888;font-size:18px;cursor:pointer;line-height:1;flex-shrink:0;">✕</button>
    </div>
    <p style="margin:0 0 12px;line-height:1.5;">
      Anime, Documentaries, Stand-Up and International sections use live TMDB data.
      The backend proxy isn't available on this host.<br>
      <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener"
         style="color:#e50914;">Get a free API key at themoviedb.org →</a>
    </p>
    <div style="display:flex;gap:8px;">
      <input id="sf-tmdb-key-input" type="text" placeholder="Paste your TMDB v3 API key here"
        style="flex:1;background:#333;border:1px solid #555;color:#fff;padding:9px 12px;
               border-radius:4px;font-size:13px;outline:none;">
      <button id="sf-tmdb-key-save" style="background:#e50914;color:#fff;border:none;
        padding:9px 16px;border-radius:4px;font-weight:700;cursor:pointer;white-space:nowrap;font-size:13px;">
        Save Key
      </button>
    </div>
  `;
  document.body.appendChild(banner);
  document.getElementById('sf-tmdb-key-save').addEventListener('click', () => {
    const key = document.getElementById('sf-tmdb-key-input').value.trim();
    if (!key) { 
      document.getElementById('sf-tmdb-key-input').style.borderColor = '#e50914';
      return; 
    }
    try { localStorage.setItem(TMDB_KEY_LS, key); } catch (_) {}
    // Clear all cached responses so new key is used
    Object.keys(tmdbCache).forEach(k => delete tmdbCache[k]);
    // Mark proxy as absent so we go straight to direct API
    _proxyAbsent = true;
    banner.remove();
    if (typeof showToast === 'function') showToast('✅ TMDB API key saved — loading content…');
    // Re-render whatever category page is currently open
    setTimeout(() => {
      const sec = window.currentAppSection || (typeof currentAppSection !== 'undefined' ? currentAppSection : '');
      if      (sec === 'anime')         renderAnime();
      else if (sec === 'documentaries') renderDocumentaries();
      else if (sec === 'standup')       renderStandUp();
      else if (sec === 'international') renderInternational();
    }, 100);
  });
}

async function tmdbFetch(endpoint, params = {}) {
  if (!navigator.onLine) return null;

  const apiKey = getTmdbApiKey();

  // --- Strategy 1: proxy (skip if already known absent or on file://) ---
  if (!_proxyAbsent) {
    const query = new URLSearchParams({ endpoint, ...params }).toString();
    const proxyUrl = `${TMDB_PROXY}?${query}`;
    if (tmdbCache[proxyUrl]) return tmdbCache[proxyUrl];
    try {
      const res = await fetch(proxyUrl, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const data = await res.json();
        tmdbCache[proxyUrl] = data;
        return data;
      }
      // 404 / 502 → proxy not deployed; remember this for the session
      if (res.status === 404 || res.status === 502 || res.status === 503) {
        _proxyAbsent = true;
      }
    } catch (e) {
      // Network error (CORS, connection refused) → treat as absent
      _proxyAbsent = true;
    }
  }

  // --- Strategy 2: direct TMDB API with user-supplied key ---
  if (!apiKey) {
    // No key yet — show setup banner (once per session per call chain)
    setTimeout(injectTmdbKeyBanner, 400);
    return null;
  }

  const directUrl = `${TMDB_BASE}${endpoint}?api_key=${apiKey}&${new URLSearchParams(params).toString()}`;
  if (tmdbCache[directUrl]) return tmdbCache[directUrl];
  try {
    const res = await fetch(directUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      if (res.status === 401) {
        // Invalid key — remove it and prompt again
        try { localStorage.removeItem(TMDB_KEY_LS); } catch (_) {}
        if (typeof showToast === 'function') showToast('❌ TMDB API key is invalid. Please enter a correct key.');
        setTimeout(injectTmdbKeyBanner, 600);
      }
      throw new Error('TMDB direct ' + res.status);
    }
    const data = await res.json();
    tmdbCache[directUrl] = data;
    return data;
  } catch (e) {
    console.warn('TMDB fetch failed:', e.message);
    return null;
  }
}


// FIX 7: Show graceful message when TMDB is unavailable
function showTmdbOfflineMsg(container, section) {
  if (!container) return;
  const isFile = location.protocol === 'file:';
  const devHint = isFile
    ? `<br><strong>Local dev:</strong> run <code>npx serve .</code> in the project folder, then open
       <code>http://localhost:3000</code>. You also need a proxy at <code>/api/tmdb</code> — see
       <code>BACKEND_SETUP.md</code> for a one-command Netlify/Vercel setup.`
    : `<br>Check your network connection or ensure the <code>/api/tmdb</code> proxy is deployed.`;
  container.innerHTML = `<div style="padding:20px 0;color:var(--gray2);font-size:14px;font-style:italic;">
    📡 Live ${section} from TMDB unavailable.${devHint}
  </div>`;
}


// Convert a raw TMDB result into our MOVIES-compatible shape
function tmdbToMovie(item, overrides = {}) {
  const isTV   = item.media_type === 'tv' || item.first_air_date !== undefined;
  const title  = item.title || item.name || 'Untitled';
  const year   = parseInt((item.release_date || item.first_air_date || '2024').substring(0, 4));
  const score  = Math.round((item.vote_average || 7) * 10);
  return {
    id:       'tmdb-' + (item.id || Math.random()),
    title,
    type:     isTV ? 'series' : 'movie',
    genre:    [],        // filled in by caller if needed
    year,
    lang:     'English', // TMDB doesn't expose this easily at list level
    seasons:  isTV ? '? Seasons' : '',
    rating:   'TV-MA',
    match:    Math.min(score + Math.floor(Math.random() * 8), 99),
    desc:     item.overview || '',
    cast:     [],
    tags:     [],
    img:      item.poster_path   ? TMDB_IMG      + item.poster_path   : FALLBACK_IMG,
    backdrop: item.backdrop_path ? TMDB_BACKDROP + item.backdrop_path : FALLBACK_BACKDROP,
    trailer:  '',
    episodes: [],
    tmdbId:   item.id,
    tmdbType: isTV ? 'tv' : 'movie',
    ...overrides,
  };
}

// ================================================================
// FEATURE 2: SEASON / EPISODE BROWSER
// ================================================================
// Overrides the episodes section inside openModal() to be a full
// season picker with episode cards, fetching live data from TMDB.

// _origOpenModal removed: openTmdbModal now uses window.openModal directly (fix for bug where module-level null was never updated)

// patchOpenModal delegates to the consolidated openModal patch in features-new.js.
// All three openModal wrappers (TMDB episodes, Reviews, MAW) are applied there in
// a single function so the composition order is always deterministic regardless of
// which script initialises first.
function patchOpenModal() {
  if (typeof window._patchAllOpenModal === 'function') {
    window._patchAllOpenModal();
  } else {
    // features-new.js hasn't loaded yet — schedule a retry
    setTimeout(() => { if (typeof window._patchAllOpenModal === 'function') window._patchAllOpenModal(); }, 200);
  }
}

// Infer TMDB id & type from existing static data where possible
function getTmdbRef(m) {
  if (m.tmdbId) return { id: m.tmdbId, type: m.tmdbType || 'tv' };
  // Try to guess from poster URL pattern: /t/p/w500/HASH.jpg
  if (m.img && m.img.includes('image.tmdb.org')) {
    // We can't get the ID from the URL directly, so fall back to search
    return null;
  }
  return null;
}

async function enhanceEpisodeSection(m) {
  const body = document.getElementById('modal-body');
  if (!body) return;

  // Find or create the episodes wrapper
  let epSection = body.querySelector('.episodes-section');
  if (!epSection) {
    // create placeholder
    const similar = body.querySelector('.similar-section');
    epSection = document.createElement('div');
    epSection.className = 'episodes-section';
    if (similar) body.insertBefore(epSection, similar);
    else body.appendChild(epSection);
  }

  epSection.innerHTML = `
    <div class="ep-browser-header">
      <h3>Episodes</h3>
      <div class="season-selector-wrap" id="season-selector-wrap">
        <div class="season-skeleton-label">Loading seasons…</div>
      </div>
    </div>
    <div id="ep-list-container" class="ep-list-container">
      <div class="ep-skeleton-list">${[1,2,3].map(() => `
        <div class="ep-skeleton-row">
          <div class="ep-skeleton-num"></div>
          <div class="ep-skeleton-thumb"></div>
          <div class="ep-skeleton-info"><div class="ep-sk-title"></div><div class="ep-sk-desc"></div></div>
        </div>`).join('')}
      </div>
    </div>
  `;

  // Try to get TMDB series ID
  let tmdbRef = getTmdbRef(m);

  if (!tmdbRef) {
    // Search TMDB by title
    const searchData = await tmdbFetch('/search/tv', { query: m.title, first_air_date_year: m.year });
    if (searchData && searchData.results && searchData.results.length > 0) {
      tmdbRef = { id: searchData.results[0].id, type: 'tv' };
    }
  }

  if (!tmdbRef) {
    epSection.querySelector('#ep-list-container').innerHTML =
      `<div class="ep-error">Season data not available — no TMDB match found.</div>`;
    epSection.querySelector('.season-skeleton-label').textContent = m.seasons || 'Unknown';
    return;
  }

  // Fetch full series details to get season list
  const tvDetails = await tmdbFetch(`/tv/${tmdbRef.id}`);
  if (!tvDetails || !tvDetails.seasons) {
    epSection.querySelector('#ep-list-container').innerHTML =
      `<div class="ep-error">Could not load season data.</div>`;
    return;
  }

  const seasons = tvDetails.seasons.filter(s => s.season_number > 0); // skip specials
  if (!seasons.length) {
    epSection.querySelector('#ep-list-container').innerHTML =
      `<div class="ep-error">No season data found.</div>`;
    return;
  }

  // Build season selector tabs
  const selectorWrap = epSection.querySelector('#season-selector-wrap');
  selectorWrap.innerHTML = `
    <select class="season-select" onchange="loadSeasonEpisodes(${tmdbRef.id}, this.value, ${m.id})">
      ${seasons.map(s => `<option value="${s.season_number}">Season ${s.season_number} (${s.episode_count} eps)</option>`).join('')}
    </select>
  `;

  // Load first season immediately
  loadSeasonEpisodes(tmdbRef.id, seasons[0].season_number, m.id);
}

window.loadSeasonEpisodes = async function(tmdbSeriesId, seasonNum, localMovieId) {
  const container = document.getElementById('ep-list-container');
  if (!container) return;

  container.innerHTML = `
    <div class="ep-skeleton-list">${[1,2,3,4].map(() => `
      <div class="ep-skeleton-row">
        <div class="ep-skeleton-num"></div>
        <div class="ep-skeleton-thumb"></div>
        <div class="ep-skeleton-info"><div class="ep-sk-title"></div><div class="ep-sk-desc"></div></div>
      </div>`).join('')}
    </div>`;

  const data = await tmdbFetch(`/tv/${tmdbSeriesId}/season/${seasonNum}`);
  if (!data || !data.episodes) {
    container.innerHTML = `<div class="ep-error">Episodes could not be loaded.</div>`;
    return;
  }

  container.innerHTML = data.episodes.map((ep, i) => {
    const thumb = ep.still_path
      ? `https://image.tmdb.org/t/p/w300${ep.still_path}`
      : FALLBACK_BACKDROP;
    const runtime = ep.runtime ? `${ep.runtime}m` : '';
    const airdate  = ep.air_date ? ep.air_date.substring(0,7) : '';
    const rating   = ep.vote_average ? `★ ${ep.vote_average.toFixed(1)}` : '';
    const overview = ep.overview || 'No description available.';
    return `
      <div class="episode-card ep-card-rich" onclick="openPlayer(${localMovieId})" title="Play Episode ${ep.episode_number}">
        <div class="ep-num">${ep.episode_number}</div>
        <div class="ep-thumb-wrap">
          <img class="ep-thumb" src="${thumb}" alt="Ep ${ep.episode_number}" loading="lazy"
               onerror="this.src='${FALLBACK_BACKDROP}'">
          <div class="ep-play-overlay">▶</div>
        </div>
        <div class="ep-info">
          <div class="ep-title-row">
            <span class="ep-name">${sanitize(ep.name || 'Episode ' + ep.episode_number)}</span>
            <span class="ep-duration">${runtime}</span>
          </div>
          <div class="ep-meta-row">
            ${airdate ? `<span class="ep-airdate">${airdate}</span>` : ''}
            ${rating  ? `<span class="ep-rating">${rating}</span>`  : ''}
          </div>
          <div class="ep-desc">${sanitize(overview.length > 180 ? overview.substring(0,180) + '…' : overview)}</div>
        </div>
      </div>
    `;
  }).join('');
};

// ================================================================
// FEATURE 3: CATEGORY PAGES (Anime, Docs, Stand-Up, International)
// ================================================================

// Register routes in the existing navTo renders map by monkey-patching
function patchNavTo() {
  if (typeof navTo !== 'function') return;
  // FIX Bug#3: Guard against double-patching. Both tmdb-features.js and features-new.js
  // wrap window.navTo. If load order varies, the second wrapper captures an already-wrapped
  // version and both wrappers still fire — correct, but fragile. The sentinel flag makes
  // each patch idempotent so re-calling patchNavTo() is always safe.
  if (window.navTo._tmdbPatched) return;
  const _orig = navTo;
  window.navTo = function(section) {
    const result = _orig(section);
    if (section === 'anime')         renderAnime();
    if (section === 'documentaries') renderDocumentaries();
    if (section === 'standup')       renderStandUp();
    if (section === 'international') renderInternational();
    return result;
  };
  window.navTo._tmdbPatched = true;
}

// ---- Anime ----
const ANIME_IDS = [37854, 31911, 46298, 65930, 60625, 46260, 85937, 94664, 84958, 108545, 120089, 114410];
// Attack on Titan, Fullmetal, Naruto, Re:Zero, Rick & Morty (placeholder), My Hero Academia, Demon Slayer, Jujutsu, Dr Stone, etc.

async function renderAnime() {
  const grid = document.getElementById('anime-grid');
  const tabs = document.getElementById('anime-genre-tabs');
  if (!grid) return;

  // Local anime-tagged items first
  const localAnime = (typeof MOVIES !== 'undefined' ? MOVIES : []).filter(m =>
    m.genre.includes('Anime') || m.tags.some(t => t.toLowerCase().includes('anime')) ||
    (m.lang === 'Japanese' && m.type === 'series')
  );

  if (localAnime.length) {
    renderGrid('anime-grid', localAnime);
  }

  // Build genre tabs
  if (tabs) {
    tabs.innerHTML = `
      <button class="genre-tab active" onclick="filterCategoryGrid(this,'anime-grid','all')">All Anime</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'anime-grid','action')">Action</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'anime-grid','romance')">Romance</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'anime-grid','fantasy')">Fantasy</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'anime-grid','horror')">Horror</button>
    `;
  }

  // Fetch live TMDB anime (animation + Japanese keyword)
  const container = document.getElementById('anime-tmdb-rows');
  if (!container) return;
  container.innerHTML = '<div class="tmdb-loading">🎌 Loading more anime from TMDB…</div>';

  const [trending, topRated] = await Promise.all([
    tmdbFetch('/discover/tv', { with_genres: 16, with_original_language: 'ja', sort_by: 'popularity.desc', page: 1 }),
    tmdbFetch('/discover/tv', { with_genres: 16, with_original_language: 'ja', sort_by: 'vote_average.desc', vote_count_gte: 500, page: 1 }),
  ]);

  // FIX 7: Show offline message if all TMDB calls returned null
  if (!trending && !topRated) { showTmdbOfflineMsg(container, 'Anime'); return; }
  container.innerHTML = '';
  if (trending && trending.results) {
    renderTmdbRow(container, 'Trending Anime', trending.results.slice(0, 20), ['Anime', 'Action'], 'Japanese');
  }
  if (topRated && topRated.results) {
    renderTmdbRow(container, 'Top Rated Anime', topRated.results.slice(0, 20), ['Anime', 'Drama'], 'Japanese');
  }
}

// ---- Documentaries ----
async function renderDocumentaries() {
  const grid = document.getElementById('docs-grid');
  const tabs = document.getElementById('docs-genre-tabs');
  if (!grid) return;

  const localDocs = (typeof MOVIES !== 'undefined' ? MOVIES : []).filter(m =>
    m.genre.includes('Documentary') || m.genre.includes('Nature') || m.tags.some(t => t.toLowerCase().includes('documentary'))
  );
  if (localDocs.length) renderGrid('docs-grid', localDocs);

  if (tabs) {
    tabs.innerHTML = `
      <button class="genre-tab active" onclick="filterCategoryGrid(this,'docs-grid','all')">All</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'docs-grid','nature')">Nature</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'docs-grid','crime')">True Crime</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'docs-grid','science')">Science</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'docs-grid','history')">History</button>
    `;
  }

  const container = document.getElementById('docs-tmdb-rows');
  if (!container) return;
  container.innerHTML = '<div class="tmdb-loading">🎥 Loading documentaries from TMDB…</div>';

  const [movies, shows] = await Promise.all([
    tmdbFetch('/discover/movie', { with_genres: 99, sort_by: 'vote_average.desc', vote_count_gte: 200, page: 1 }),
    tmdbFetch('/discover/tv',    { with_genres: 99, sort_by: 'popularity.desc', page: 1 }),
  ]);

  if (!movies && !shows) { showTmdbOfflineMsg(container, 'Documentaries'); return; }
  container.innerHTML = '';
  if (movies && movies.results) {
    renderTmdbRow(container, 'Top Documentary Films', movies.results.slice(0,20), ['Documentary']);
  }
  if (shows && shows.results) {
    renderTmdbRow(container, 'Documentary Series', shows.results.slice(0,20), ['Documentary']);
  }
}

// ---- Stand-Up Comedy ----
async function renderStandUp() {
  const grid = document.getElementById('standup-grid');
  const tabs = document.getElementById('standup-genre-tabs');
  if (!grid) return;

  const localStandup = (typeof MOVIES !== 'undefined' ? MOVIES : []).filter(m =>
    m.genre.includes('Stand-Up') || m.tags.some(t => t.toLowerCase().includes('stand-up') || t.toLowerCase().includes('special') || t.toLowerCase().includes('comedy'))
  );
  if (localStandup.length) renderGrid('standup-grid', localStandup);

  if (tabs) {
    tabs.innerHTML = `
      <button class="genre-tab active" onclick="filterCategoryGrid(this,'standup-grid','all')">All Specials</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'standup-grid','new')">New This Month</button>
      <button class="genre-tab" onclick="filterCategoryGrid(this,'standup-grid','classic')">Classic Sets</button>
    `;
  }

  const container = document.getElementById('standup-tmdb-rows');
  if (!container) return;
  container.innerHTML = '<div class="tmdb-loading">🎤 Loading stand-up specials from TMDB…</div>';

  // Comedy specials — genre 35 (Comedy), keyword "stand-up" isn't a TMDB genre, so we get comedy movies/specials
  const [specials, tvSpecials] = await Promise.all([
    tmdbFetch('/discover/movie', { with_genres: 35, sort_by: 'vote_average.desc', vote_count_gte: 100, page: 1 }),
    tmdbFetch('/discover/tv',    { with_genres: 35, sort_by: 'popularity.desc', page: 1 }),
  ]);

  if (!specials && !tvSpecials) { showTmdbOfflineMsg(container, 'Stand-Up & Comedy'); return; }
  container.innerHTML = '';
  if (specials && specials.results) {
    renderTmdbRow(container, 'Comedy Specials', specials.results.slice(0,20), ['Comedy', 'Stand-Up']);
  }
  if (tvSpecials && tvSpecials.results) {
    renderTmdbRow(container, 'Comedy Series', tvSpecials.results.slice(0,20), ['Comedy']);
  }
}

// ---- International ----
const INTL_LANGUAGES = [
  { code: 'ko', label: '🇰🇷 Korean' },
  { code: 'es', label: '🇪🇸 Spanish' },
  { code: 'fr', label: '🇫🇷 French' },
  { code: 'de', label: '🇩🇪 German' },
  { code: 'hi', label: '🇮🇳 Hindi' },
  { code: 'tr', label: '🇹🇷 Turkish' },
  { code: 'pt', label: '🇧🇷 Portuguese' },
  { code: 'it', label: '🇮🇹 Italian' },
];

async function renderInternational() {
  const grid = document.getElementById('intl-grid');
  const tabs = document.getElementById('intl-genre-tabs');
  if (!grid) return;

  const localIntl = (typeof MOVIES !== 'undefined' ? MOVIES : []).filter(m => m.lang !== 'English');
  if (localIntl.length) renderGrid('intl-grid', localIntl);

  if (tabs) {
    tabs.innerHTML = `
      <button class="genre-tab active" onclick="filterCategoryGrid(this,'intl-grid','all')">All</button>
      ${INTL_LANGUAGES.map(l => `<button class="genre-tab" onclick="filterCategoryGrid(this,'intl-grid','${l.code}')">${l.label}</button>`).join('')}
    `;
  }

  const container = document.getElementById('intl-tmdb-rows');
  if (!container) return;
  container.innerHTML = '<div class="tmdb-loading">🌍 Loading international content from TMDB…</div>';

  // Fetch top shows for each language in parallel
  const results = await Promise.all(INTL_LANGUAGES.map(l =>
    tmdbFetch('/discover/tv', { with_original_language: l.code, sort_by: 'popularity.desc', page: 1 }).then(d => ({ ...l, data: d }))
  ));

  // FIX 7: Check if all TMDB results are null (offline/no proxy)
  if (results.every(r => !r.data)) { showTmdbOfflineMsg(container, 'International'); return; }
  container.innerHTML = '';
  for (const { label, code, data } of results) {
    if (data && data.results && data.results.length) {
      const langMap = { ko:'Korean', es:'Spanish', fr:'French', de:'German', hi:'Hindi', tr:'Turkish', pt:'Portuguese', it:'Italian' };
      renderTmdbRow(container, label, data.results.slice(0,20), ['International'], langMap[code] || 'International');
    }
  }
}

// ---- Shared helpers ----
function renderTmdbRow(container, title, items, genreOverride = [], langOverride = '') {
  if (!items || !items.length) return;
  const rowId = 'tmdb-row-' + Math.random().toString(36).slice(2);
  const div = document.createElement('div');
  div.className = 'content-row';
  div.innerHTML = `
    <div class="row-title">${title} <span class="tmdb-badge">TMDB Live</span></div>
    <div class="row-container">
      <div class="row-track" id="${rowId}"></div>
    </div>
  `;
  container.appendChild(div);

  const track = document.getElementById(rowId);
  items.forEach(item => {
    const m = tmdbToMovie(item, { genre: genreOverride, lang: langOverride || 'English' });
    const card = document.createElement('div');
    card.className = 'movie-card tmdb-card';
    card.innerHTML = `
      <img src="${m.img}" alt="${sanitize(m.title)}" loading="lazy" onerror="this.src='${FALLBACK_IMG}'">
      <div class="card-overlay">
        <div class="card-title">${sanitize(m.title)}</div>
        <div class="card-meta"><span class="match">${m.match}%</span> ${m.year}</div>
        <div class="card-actions">
          <button class="card-btn" onclick="openTmdbModal('${m.tmdbId}','${m.tmdbType}')" title="More Info">ⓘ</button>
          <button class="card-btn" onclick="toggleMyListId('tmdb-${m.tmdbId}', this)" title="Add to My List">＋</button>
        </div>
      </div>
    `;
    card.addEventListener('click', e => {
      if (!e.target.closest('.card-btn')) openTmdbModal(m.tmdbId, m.tmdbType);
    });
    track.appendChild(card);
  });
}

// TMDB-only modal (for items not in our MOVIES array)
// Cache for synthetic TMDB movie objects — kept separate from MOVIES to avoid
// polluting search results, genre filters, and "More Like This" with ghost entries.
const _tmdbMovieCache = new Map();
window._tmdbMovieCache = _tmdbMovieCache; // expose so openPlayer can find TMDB cards

window.openTmdbModal = async function(tmdbId, tmdbType) {
  // Fetch full details
  const [details, credits, videos] = await Promise.all([
    tmdbFetch(`/${tmdbType}/${tmdbId}`),
    tmdbFetch(`/${tmdbType}/${tmdbId}/credits`),
    tmdbFetch(`/${tmdbType}/${tmdbId}/videos`),
  ]);
  if (!details) return;

  const isTV   = tmdbType === 'tv';
  const title  = details.title || details.name || 'Untitled';
  const year   = parseInt((details.release_date || details.first_air_date || '2024').substring(0,4));
  const score  = Math.round((details.vote_average || 7) * 10);
  const cast   = (credits?.cast || []).slice(0,5).map(c => c.name);
  const genres = (details.genres || []).map(g => g.name);
  const seasons= isTV ? `${details.number_of_seasons || '?'} Season${details.number_of_seasons !== 1 ? 's' : ''}` : '';
  const trailer= (videos?.results || []).find(v => v.type === 'Trailer' && v.site === 'YouTube');
  const trailerId = trailer ? trailer.key : '';
  const backdrop  = details.backdrop_path ? TMDB_BACKDROP + details.backdrop_path : FALLBACK_BACKDROP;
  const poster    = details.poster_path   ? TMDB_IMG      + details.poster_path   : FALLBACK_IMG;

  // Build a synthetic MOVIES-compatible object
  const synth = {
    id: 'tmdb-' + tmdbId, title, type: isTV ? 'series' : 'movie',
    genre: genres, year, lang: 'English', seasons, rating: 'TV-MA',
    match: Math.min(score + 5, 99), desc: details.overview || '',
    cast, tags: [], img: poster, backdrop, trailer: trailerId, episodes: [],
    tmdbId, tmdbType,
  };

  // Store in cache (not in MOVIES) so it doesn't pollute search/genre/similar rows
  _tmdbMovieCache.set(synth.id, synth);

  // Inject into MOVIES so openModal AND openPlayer can both find it.
  // We keep it in MOVIES (not remove immediately) so clicking Play inside the
  // modal still works. The cache also holds it for direct openPlayer calls.
  if (typeof MOVIES !== 'undefined' && !MOVIES.find(m => m.id === synth.id)) {
    MOVIES.push(synth);
  }

  // Reuse existing openModal — always use window.openModal which is kept up-to-date by patch chain
  if (typeof window.openModal === 'function') window.openModal(synth.id);

  // If series, also enhance episodes
  if (isTV) enhanceEpisodeSection(synth);
};

// Filter tabs on category pages
// Cache of the full unfiltered movie list per grid, populated on first filter
const _gridDataCache = {};

window.filterCategoryGrid = function(btn, gridId, filter) {
  btn.closest('.genre-tabs').querySelectorAll('.genre-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');

  const grid = document.getElementById(gridId);
  if (!grid) return;

  const allMovies = typeof MOVIES !== 'undefined' ? MOVIES : [];

  // Build/restore the full dataset for this grid on first call
  if (!_gridDataCache[gridId]) {
    // Derive the current grid items from rendered cards so we don't re-fetch
    const currentIds = Array.from(grid.querySelectorAll('[onclick]'))
      .map(el => {
        const m = (el.getAttribute('onclick') || '').match(/\d+/);
        return m ? parseInt(m[0]) : null;
      })
      .filter(Boolean);
    // If nothing rendered yet, fall back to full MOVIES
    _gridDataCache[gridId] = currentIds.length
      ? allMovies.filter(m => currentIds.includes(m.id))
      : allMovies;
  }

  const source = _gridDataCache[gridId];

  if (filter === 'all') {
    if (typeof renderGrid === 'function') renderGrid(gridId, source);
    return;
  }

  // Map filter tokens to genre / tag / lang / year checks
  const fl = filter.toLowerCase();
  const filtered = source.filter(m => {
    const genres = (m.genre || []).map(g => g.toLowerCase());
    const tags   = (m.tags  || []).map(t => t.toLowerCase());
    const lang   = (m.lang  || '').toLowerCase();
    const year   = m.year || 0;

    // Standup tabs
    if (fl === 'new')     return year >= new Date().getFullYear() - 1;
    if (fl === 'classic') return year < 2018;

    // International language tabs
    if (['ko','ja','es','fr','de','pt','hi','it','tr','pl','da'].includes(fl)) {
      const langMap = { ko:'korean', ja:'japanese', es:'spanish', fr:'french',
                        de:'german', pt:'portuguese', hi:'hindi', it:'italian',
                        tr:'turkish', pl:'polish', da:'danish' };
      return lang === langMap[fl] || lang.startsWith(fl);
    }

    // Docs tabs
    if (fl === 'nature')  return genres.includes('nature') || tags.some(t => t.includes('nature') || t.includes('wildlife'));
    if (fl === 'crime')   return genres.includes('crime') || tags.some(t => t.includes('crime') || t.includes('murder'));
    if (fl === 'science') return genres.includes('science') || tags.some(t => t.includes('science') || t.includes('tech'));
    if (fl === 'history') return genres.includes('history') || tags.some(t => t.includes('history'));

    // Generic: match genre name case-insensitively
    return genres.includes(fl) || tags.includes(fl);
  });

  if (typeof renderGrid === 'function') {
    renderGrid(gridId, filtered.length ? filtered : source);
  }
};

// More nav dropdown
window.toggleMoreNav = function(e) {
  e.stopPropagation();
  const menu = document.getElementById('nav-more-menu');
  if (menu) menu.classList.toggle('open');
};
window.closeMoreNav = function() {
  const menu = document.getElementById('nav-more-menu');
  if (menu) menu.classList.remove('open');
};
document.addEventListener('click', () => closeMoreNav());

// ================================================================
// FEATURE 4: PERSONALIZED RECOMMENDATIONS
// ================================================================
// After 3+ watches, analyse genre preferences and show a personalised
// row at the top of the home section.

const RECO_THRESHOLD = 3; // watches needed to activate

function computeGenrePreferences() {
  if (typeof state === 'undefined' || !state.watched || !state.watched.length) return {};
  const allMovies = typeof MOVIES !== 'undefined' ? MOVIES : [];
  const prefs = {};
  state.watched.forEach(id => {
    const m = allMovies.find(x => x.id === id);
    if (!m) return;
    (m.genre || []).forEach(g => { prefs[g] = (prefs[g] || 0) + 1; });
  });
  return prefs;
}

function getTopGenres(n = 3) {
  const prefs = computeGenrePreferences();
  return Object.entries(prefs)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([g]) => g);
}

function getPersonalizedMovies() {
  if (typeof state === 'undefined' || typeof MOVIES === 'undefined') return [];
  const watchCount = (state.watched || []).length;
  if (watchCount < RECO_THRESHOLD) return [];
  const topGenres = getTopGenres(3);
  if (!topGenres.length) return [];

  const watched = new Set(state.watched);
  return MOVIES
    .filter(m => !watched.has(m.id) && topGenres.some(g => (m.genre || []).includes(g)))
    .sort((a, b) => {
      // Score by how many top genres match
      const scoreA = topGenres.filter(g => a.genre.includes(g)).length;
      const scoreB = topGenres.filter(g => b.genre.includes(g)).length;
      return scoreB - scoreA || b.match - a.match;
    })
    .slice(0, 20);
}

// Picked For You REMOVED — disabled by user request
function patchRenderHome() {
  // intentionally empty: personalized row has been removed
}

function injectPersonalizedRow() {
  const recs = getPersonalizedMovies();
  if (!recs.length) return;

  const homeSection = document.getElementById('section-home');
  if (!homeSection) return;

  // Remove old personalised row if it exists
  const old = document.getElementById('personalized-row');
  if (old) old.remove();

  const topGenres = getTopGenres(3);
  const genreLabel = topGenres.join(', ');

  // Insert after hero banner
  const hero = homeSection.querySelector('.hero-banner') || homeSection.querySelector('#hero-banner');
  const insertAfter = hero ? hero.nextElementSibling : homeSection.firstElementChild;

  const wrapper = document.createElement('div');
  wrapper.id = 'personalized-row';
  wrapper.className = 'content-section personalized-row';
  wrapper.innerHTML = `
    <div class="row-header">
      <span class="row-title"><span class="reco-spark">✨</span> Picked For You <span class="reco-subtitle">Based on your love of ${genreLabel}</span></span>
      <span class="row-explore">Explore All ›</span>
    </div>
    <div class="cards-track-wrap">
      <button type="button" class="slide-btn left" onclick="slide('personalized',false)">‹</button>
      <div class="cards-track" id="personalized-track"></div>
      <button type="button" class="slide-btn right" onclick="slide('personalized',true)">›</button>
    </div>
  `;
  if (insertAfter) homeSection.insertBefore(wrapper, insertAfter);
  else homeSection.prepend(wrapper);

  if (typeof renderRow === 'function') {
    renderRow('personalized-track', recs);
    // Trigger lazy-load for images that are immediately visible
    setTimeout(() => {
      const track = document.getElementById('personalized-track');
      if (track && typeof sfObserveLazyImages === 'function') sfObserveLazyImages(track);
    }, 100);
  }
}

// Also patch openPlayer to update watch history
function patchOpenPlayer() {
  if (typeof openPlayer !== 'function') return;
  const _origOpenPlayer = openPlayer;
  window.openPlayer = function(id) {
    _origOpenPlayer(id);
    // Track the watch for recommendation engine
    if (typeof state !== 'undefined') {
      if (!state.watched) state.watched = [];
      if (!state.watched.includes(id)) {
        state.watched.push(id);
        if (typeof saveState === 'function') saveState();
        // Show a subtle notification when threshold is just hit
        if (state.watched.length === RECO_THRESHOLD) {
          setTimeout(() => {
            if (typeof showToast === 'function') showToast('✨ Personalised picks activated! Head home to see them.');
          }, 1500);
        }
      }
    }
  };
}

// ================================================================
// TMDB API STATUS INDICATOR
// ================================================================
async function checkTmdbStatus() {
  const data = await tmdbFetch('/configuration');
  const bar = document.getElementById('tmdb-status-bar');
  if (!bar) return;
  if (data) {
    bar.innerHTML = '🟢 TMDB Live — Fresh content loaded';
    bar.className = 'tmdb-status-bar tmdb-ok';
  } else {
    bar.innerHTML = '🟡 TMDB Offline — Showing local catalog';
    bar.className = 'tmdb-status-bar tmdb-warn';
  }
  bar.style.display = 'flex';
  setTimeout(() => bar.style.display = 'none', 4000);
}

function injectStatusBar() {
  const existing = document.getElementById('tmdb-status-bar');
  if (existing) return;
  const bar = document.createElement('div');
  bar.id = 'tmdb-status-bar';
  bar.style.display = 'none';
  document.body.appendChild(bar);
}

// ================================================================
// STYLES (injected so no extra file needed)
// ================================================================
const FEATURE_STYLES = `
/* ---- More nav dropdown ---- */
.nav-more-dropdown { position:relative; }
.nav-more-menu {
  display:none; position:absolute; top:100%; left:0;
  background:#141414; border:1px solid rgba(255,255,255,0.1);
  border-radius:6px; padding:8px 0; list-style:none; min-width:200px; z-index:999;
  box-shadow:0 8px 32px rgba(0,0,0,0.6);
}
.nav-more-menu.open { display:block; }
.nav-more-menu li a {
  display:block; padding:12px 20px; color:rgba(255,255,255,0.8);
  text-decoration:none; font-size:14px; transition:background 0.15s, color 0.15s;
}
.nav-more-menu li a:hover { background:rgba(255,255,255,0.1); color:#fff; }

/* ---- Episode browser ---- */
.ep-browser-header {
  display:flex; align-items:center; justify-content:space-between;
  margin-bottom:16px; flex-wrap:wrap; gap:12px;
}
.ep-browser-header h3 { margin:0; font-size:1.2rem; font-weight:700; }
.season-select {
  background:#333; color:#fff; border:1px solid #555; border-radius:6px;
  padding:8px 14px; font-size:14px; cursor:pointer;
}
.season-select:focus { outline:none; border-color:var(--red,#e50914); }
.ep-list-container { display:flex; flex-direction:column; gap:2px; }
.ep-card-rich {
  display:flex; align-items:flex-start; gap:14px; padding:14px 12px;
  border-radius:6px; cursor:pointer; transition:background 0.2s;
  background:rgba(255,255,255,0.03);
}
.ep-card-rich:hover { background:rgba(255,255,255,0.09); }
.ep-num { min-width:28px; text-align:center; color:rgba(255,255,255,0.4); font-size:16px; padding-top:18px; }
.ep-thumb-wrap { position:relative; flex-shrink:0; }
.ep-thumb { width:130px; height:74px; object-fit:cover; border-radius:4px; display:block; }
.ep-play-overlay {
  position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
  background:rgba(0,0,0,0.4); border-radius:4px; opacity:0;
  font-size:28px; color:#fff; transition:opacity 0.2s;
}
.ep-card-rich:hover .ep-play-overlay { opacity:1; }
.ep-info { flex:1; min-width:0; }
.ep-title-row { display:flex; justify-content:space-between; gap:8px; margin-bottom:4px; }
.ep-name { font-size:15px; font-weight:600; color:#fff; }
.ep-duration { font-size:13px; color:rgba(255,255,255,0.5); flex-shrink:0; }
.ep-meta-row { display:flex; gap:10px; margin-bottom:6px; }
.ep-airdate, .ep-rating { font-size:12px; color:rgba(255,255,255,0.4); }
.ep-desc { font-size:13px; color:rgba(255,255,255,0.6); line-height:1.5; }
.ep-error { padding:24px; text-align:center; color:rgba(255,255,255,0.4); }

/* Episode skeletons */
.ep-skeleton-list { display:flex; flex-direction:column; gap:12px; }
.ep-skeleton-row { display:flex; gap:14px; padding:14px 12px; }
.ep-skeleton-num { width:28px; height:20px; background:#2a2a2a; border-radius:4px; }
.ep-skeleton-thumb { width:130px; height:74px; background:#2a2a2a; border-radius:4px; flex-shrink:0;
  animation:shimmer 1.4s infinite; }
.ep-skeleton-info { flex:1; display:flex; flex-direction:column; gap:8px; padding-top:6px; }
.ep-sk-title { height:16px; background:#2a2a2a; border-radius:4px; width:60%; animation:shimmer 1.4s infinite; }
.ep-sk-desc  { height:12px; background:#2a2a2a; border-radius:4px; width:90%; animation:shimmer 1.4s 0.2s infinite; }
@keyframes shimmer {
  0%,100% { opacity:0.5; } 50% { opacity:1; }
}

/* ---- Category pages ---- */
.category-page-header { border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:24px; }
.tmdb-badge {
  font-size:10px; background:var(--red,#e50914); color:#fff;
  padding:2px 6px; border-radius:4px; margin-left:8px; vertical-align:middle;
}
.tmdb-loading {
  padding:40px; text-align:center; color:rgba(255,255,255,0.5);
  font-size:15px;
}
.tmdb-card { cursor:pointer; }

/* ---- TMDB status bar ---- */
.tmdb-status-bar {
  position:fixed; bottom:20px; left:50%; transform:translateX(-50%);
  background:#222; color:#fff; padding:10px 20px; border-radius:24px;
  font-size:13px; z-index:9999; box-shadow:0 4px 20px rgba(0,0,0,0.5);
  align-items:center; gap:8px;
}
.tmdb-ok   { border:1px solid rgba(70,211,105,0.4); }
.tmdb-warn { border:1px solid rgba(255,193,7,0.4); }

/* ---- Personalized row ---- */
.personalized-row { border-left:3px solid var(--red,#e50914); padding-left:12px; }
.reco-spark { font-size:1em; margin-right:4px; }
.reco-subtitle {
  font-size:12px; color:rgba(255,255,255,0.45); font-weight:400;
  margin-left:10px; font-style:italic;
}
`;

function injectFeatureStyles() {
  if (document.getElementById('sf-feature-styles')) return;
  const style = document.createElement('style');
  style.id = 'sf-feature-styles';
  style.textContent = FEATURE_STYLES;
  document.head.appendChild(style);
}

// ================================================================
// INIT — wire everything up after DOM is ready
// ================================================================
function initTmdbFeatures() {
  injectFeatureStyles();
  injectStatusBar();
  patchOpenModal();
  patchNavTo();
  patchRenderHome();
  patchOpenPlayer();
  checkTmdbStatus();

  // Re-render home if already showing it (in case this script loads late)
  if (typeof currentAppSection !== 'undefined' && currentAppSection === 'home') {
    if (typeof renderHome === 'function') renderHome();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initTmdbFeatures);
} else {
  // Scripts loaded after DOMContentLoaded — use a small delay to let script.js finish
  setTimeout(initTmdbFeatures, 200);
}

/* ================================================================
   StreamFlix — features-new.js
   NEW FEATURES: Fuzzy Search · Watch History w/ Timestamps ·
   User Reviews · Trailer Fallback · Download Queue ·
   Smart Notifications · Per-Profile Data
   ================================================================ */
'use strict';

/* ══════════════════════════════════════════════════════════════
   FEATURE 1: FUZZY SEARCH (Fuse.js-style) + SEARCH SUGGESTIONS
   ══════════════════════════════════════════════════════════════ */

let fuseIndex = [];
let suggestTimer = null;

function buildSearchIndex() {
  const allMovies = [...(window.MOVIES || []), ...(window.KIDS_MOVIES || [])];
  fuseIndex = allMovies.map(m => ({
    id: m.id,
    title: m.title,
    titleLower: m.title.toLowerCase(),
    genre: m.genre.join(' ').toLowerCase(),
    cast: m.cast.join(' ').toLowerCase(),
    tags: m.tags.join(' ').toLowerCase(),
    desc: (m.desc || '').toLowerCase()
  }));
}

function fuzzyScore(str, query) {
  str = str.toLowerCase();
  query = query.toLowerCase();
  if (str === query) return 100;
  if (str.includes(query)) return 85;
  // Character-level fuzzy
  let score = 0;
  let qi = 0;
  for (let i = 0; i < str.length && qi < query.length; i++) {
    if (str[i] === query[qi]) { score++; qi++; }
  }
  return qi === query.length ? Math.round(score / query.length * 60) : 0;
}

function fuzzySearch(query) {
  if (!query || query.length < 1) return window.MOVIES || [];
  const q = query.toLowerCase().trim();
  const results = [];
  for (const entry of fuseIndex) {
    const titleScore = fuzzyScore(entry.title, q) * 3;
    const genreScore = fuzzyScore(entry.genre, q) * 1.5;
    const castScore  = fuzzyScore(entry.cast, q) * 1.2;
    const tagScore   = fuzzyScore(entry.tags, q);
    const descScore  = fuzzyScore(entry.desc, q) * 0.5;
    const total = titleScore + genreScore + castScore + tagScore + descScore;
    if (total > 10) results.push({ id: entry.id, score: total });
  }
  results.sort((a, b) => b.score - a.score);
  const allMovies = [...(window.MOVIES || []), ...(window.KIDS_MOVIES || [])];
  const ids = results.map(r => r.id);
  return allMovies.filter(m => ids.includes(m.id))
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

function showSearchSuggestions(query) {
  clearTimeout(suggestTimer);
  const box = document.getElementById('search-suggestions');
  if (!box) return;
  if (!query || query.length < 2) { box.style.display = 'none'; return; }
  suggestTimer = setTimeout(() => {
    const hits = fuzzySearch(query).slice(0, 6);
    if (!hits.length) { box.style.display = 'none'; return; }
    box.innerHTML = hits.map(m => `
      <div class="suggest-item" onclick="applySuggestion(${m.id}, '${(m.title || '').replace(/'/g, "\\'")}')">
        <img src="${m.img}" alt="" class="suggest-thumb" onerror="this.src='${FALLBACK_IMG}'">
        <div class="suggest-info">
          <div class="suggest-title">${m.title}</div>
          <div class="suggest-meta">${m.type === 'series' ? 'Series' : 'Movie'} · ${m.year}</div>
        </div>
      </div>
    `).join('');
    box.style.display = 'block';
  }, 120);
}

function applySuggestion(id, title) {
  const input = document.getElementById('search-input');
  if (input) input.value = title;
  document.getElementById('search-suggestions').style.display = 'none';
  if (typeof window.openModal === 'function') window.openModal(id);
  else if (typeof openModal === 'function') openModal(id);
}

function hideSuggestions() {
  setTimeout(() => {
    const box = document.getElementById('search-suggestions');
    if (box) box.style.display = 'none';
  }, 200);
}

function patchDoSearch() {
  const origInput = document.getElementById('search-input');
  if (!origInput) return;
  origInput.addEventListener('input', function() {
    showSearchSuggestions(this.value);
    // Override search to use fuzzy
    clearTimeout(window._sfSearchTimer);
    window._sfSearchTimer = setTimeout(() => {
      const q = this.value.trim();
      window.searchQuery = q;
      const heading = document.getElementById('search-heading');
      if (heading) heading.textContent = q ? `Results for "${q}"` : 'Popular Searches';
      if (typeof navTo === 'function' && window.currentAppSection !== 'search') navTo('search');
      const results = q ? fuzzySearch(q) : (window.MOVIES || []);
      if (typeof renderSearchGrid === 'function') renderSearchGrid(results);
    }, 180);
  });
  origInput.addEventListener('blur', hideSuggestions);

  // Inject suggestions box
  const parent = origInput.parentElement;
  if (parent && !document.getElementById('search-suggestions')) {
    const box = document.createElement('div');
    box.id = 'search-suggestions';
    box.className = 'search-suggestions-box';
    parent.style.position = 'relative';
    parent.appendChild(box);
  }
}

/* ══════════════════════════════════════════════════════════════
   FEATURE 2: WATCH HISTORY WITH TIMESTAMPS — "Resume from 42:30"
   ══════════════════════════════════════════════════════════════ */

const WATCH_HISTORY_KEY = 'sf_watch_history';

function getWatchHistory(profileName) {
  try {
    const all = JSON.parse(localStorage.getItem(WATCH_HISTORY_KEY) || '{}');
    return all[profileName] || {};
  } catch { return {}; }
}

function saveWatchTimestamp(profileName, movieId, currentSeconds, totalSeconds) {
  try {
    const all = JSON.parse(localStorage.getItem(WATCH_HISTORY_KEY) || '{}');
    if (!all[profileName]) all[profileName] = {};
    all[profileName][movieId] = {
      seconds: Math.floor(currentSeconds),
      total: Math.floor(totalSeconds) || 5320,
      updatedAt: Date.now()
    };
    localStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(all));
  } catch {}
}

function getResumeTime(profileName, movieId) {
  const hist = getWatchHistory(profileName);
  return hist[movieId] || null;
}

function formatTime(secs) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  if (h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  return `${m}:${String(s).padStart(2,'0')}`;
}

function getResumeLabel(profileName, movieId) {
  const rt = getResumeTime(profileName, movieId);
  if (!rt || rt.seconds < 10) return null;
  return `Resume from ${formatTime(rt.seconds)}`;
}

// Patch openPlayer to save & restore timestamps
function patchPlayerForTimestamps() {
  const origOpen = window.openPlayer;
  window.openPlayer = function(id) {
    origOpen && origOpen(id);
    const profile = (window.state && window.state.currentUser && window.state.currentUser.name) || 'Default';
    const rt = getResumeTime(profile, id);

    // After player opens, seek to saved position
    setTimeout(() => {
      if (rt && rt.seconds > 10) {
        const videoEl = document.getElementById('real-video');
        const seekEl  = document.getElementById('player-seek');
        const total   = rt.total || 5320;
        if (videoEl && videoEl.duration) {
          videoEl.currentTime = rt.seconds;
        } else if (seekEl) {
          const pct = (rt.seconds / total) * 100;
          seekEl.value = pct;
        }
        showResumeToast(id, rt.seconds);
      }
    }, 600);
  };

  // Patch closePlayer to save timestamp
  const origClose = window.closePlayer;
  window.closePlayer = function() {
    const id = window.playerState && window.playerState.currentId;
    const profile = (window.state && window.state.currentUser && window.state.currentUser.name) || 'Default';
    if (id) {
      const videoEl = document.getElementById('real-video');
      const seekEl  = document.getElementById('player-seek');
      let cur = 0, total = 5320;
      if (videoEl && videoEl.duration) {
        cur = videoEl.currentTime;
        total = videoEl.duration;
      } else if (seekEl) {
        const pct = parseFloat(seekEl.value) || 0;
        cur = pct / 100 * total;
      }
      saveWatchTimestamp(profile, id, cur, total);
    }
    origClose && origClose();
  };
}

function showResumeToast(id, secs) {
  // Show a rich resume banner
  const existing = document.getElementById('resume-banner');
  if (existing) existing.remove();
  const banner = document.createElement('div');
  banner.id = 'resume-banner';
  banner.className = 'resume-banner';
  banner.innerHTML = `
    <span>▶ Resume from <strong>${formatTime(secs)}</strong></span>
    <button onclick="seekToSaved(${id});document.getElementById('resume-banner').remove()">Resume</button>
    <button onclick="document.getElementById('resume-banner').remove()" class="resume-dismiss">✕</button>
  `;
  const playerPage = document.getElementById('player-page');
  if (playerPage) playerPage.appendChild(banner);
  setTimeout(() => { if (banner.parentNode) banner.remove(); }, 7000);
}

function seekToSaved(id) {
  const profile = (window.state && window.state.currentUser && window.state.currentUser.name) || 'Default';
  const rt = getResumeTime(profile, id);
  if (!rt) return;
  const videoEl = document.getElementById('real-video');
  if (videoEl && videoEl.duration) {
    videoEl.currentTime = rt.seconds;
  } else {
    const seekEl = document.getElementById('player-seek');
    if (seekEl) seekEl.value = (rt.seconds / (rt.total || 5320)) * 100;
  }
}

// Patch renderContinueWatching to show "Resume from X:XX"
function patchContinueWatching() {
  const orig = window.renderContinueWatching;
  window.renderContinueWatching = function() {
    const track = document.getElementById('cw-track');
    if (!track) return orig && orig();
    const profile = (window.state && window.state.currentUser && window.state.currentUser.name) || 'Default';
    const cwMovies = (window.MOVIES || []).filter(m => window.state && window.state.cwProgress && window.state.cwProgress[m.id]);
    if (!cwMovies.length) { track.innerHTML = ''; return; }
    track.innerHTML = cwMovies.map(m => {
      const rt = getResumeTime(profile, m.id);
      const resumeLabel = rt && rt.seconds > 10
        ? `Resume from ${formatTime(rt.seconds)}`
        : `${window.state.cwProgress[m.id]}% watched`;
      const pct = window.state.cwProgress[m.id] || 0;
      return `
        <div class="cw-card" style="position:relative;" onclick="(window.openPlayer||openPlayer)(${m.id})">
          <div style="position:relative;">
            <img class="cw-thumb" src="${m.backdrop || m.img}" alt="${m.title}" loading="lazy"
              onerror="this.src='${FALLBACK_BACKDROP}'">
            <div class="cw-overlay"><span class="cw-play-icon">▶</span></div>
            <button class="cw-remove-btn" onclick="event.stopPropagation();removeCW(${m.id})" title="Remove">✕</button>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
          <div class="cw-info">
            <div class="cw-title">${m.title}</div>
            <div class="cw-meta cw-resume-label">${resumeLabel} · ${m.rating}</div>
          </div>
        </div>
      `;
    }).join('');
  };
}

/* ══════════════════════════════════════════════════════════════
   FEATURE 3: USER RATINGS & TEXT REVIEWS
   ══════════════════════════════════════════════════════════════ */

const REVIEWS_KEY = 'sf_reviews';

function getReviews(movieId) {
  try {
    const all = JSON.parse(localStorage.getItem(REVIEWS_KEY) || '{}');
    return all[movieId] || [];
  } catch { return []; }
}

function saveReview(movieId, rating, text) {
  try {
    const all = JSON.parse(localStorage.getItem(REVIEWS_KEY) || '{}');
    if (!all[movieId]) all[movieId] = [];
    const profile = (window.state && window.state.currentUser && window.state.currentUser.name) || 'User';
    // Update if same user already reviewed
    const existing = all[movieId].findIndex(r => r.user === profile);
    const review = {
      user: profile,
      rating,
      text: text.trim(),
      date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    };
    if (existing >= 0) all[movieId][existing] = review;
    else all[movieId].unshift(review);
    localStorage.setItem(REVIEWS_KEY, JSON.stringify(all));
  } catch {}
}

function getAvgRating(movieId) {
  const revs = getReviews(movieId);
  if (!revs.length) return null;
  return (revs.reduce((s, r) => s + r.rating, 0) / revs.length).toFixed(1);
}

function renderReviewsSection(movieId) {
  const reviews = getReviews(movieId);
  const avg = getAvgRating(movieId);
  const profile = (window.state && window.state.currentUser && window.state.currentUser.name) || 'User';
  const myReview = reviews.find(r => r.user === profile);

  return `
    <div class="reviews-section" id="reviews-section-${movieId}">
      <div class="reviews-header">
        <h3>Community Reviews</h3>
        ${avg ? `<div class="avg-rating">⭐ ${avg} <span class="avg-count">(${reviews.length} review${reviews.length !== 1 ? 's' : ''})</span></div>` : ''}
      </div>
      <div class="write-review">
        <div class="review-stars-input" id="review-stars-${movieId}">
          ${[1,2,3,4,5].map(n => `
            <span class="star-input ${myReview && myReview.rating >= n ? 'active' : ''}"
              data-val="${n}" onclick="setReviewStar(${movieId}, ${n})">★</span>
          `).join('')}
        </div>
        <textarea class="review-textarea" id="review-text-${movieId}"
          placeholder="Write your review... (optional)"
          maxlength="300">${myReview ? myReview.text : ''}</textarea>
        <button class="review-submit-btn" onclick="submitReview(${movieId})">
          ${myReview ? 'Update Review' : 'Post Review'}
        </button>
      </div>
      <div class="reviews-list" id="reviews-list-${movieId}">
        ${reviews.length ? reviews.slice(0, 5).map(r => `
          <div class="review-item">
            <div class="review-top">
              <span class="review-avatar">${r.user[0].toUpperCase()}</span>
              <span class="review-user">${r.user}</span>
              <span class="review-stars">${'★'.repeat(r.rating)}${'☆'.repeat(5-r.rating)}</span>
              <span class="review-date">${r.date}</span>
            </div>
            ${r.text ? `<p class="review-text">${r.text}</p>` : ''}
          </div>
        `).join('') : '<p class="no-reviews">Be the first to review this title!</p>'}
      </div>
    </div>
  `;
}

let pendingReviewStar = {};

function setReviewStar(movieId, val) {
  pendingReviewStar[movieId] = val;
  document.querySelectorAll(`#review-stars-${movieId} .star-input`).forEach((s, i) => {
    s.classList.toggle('active', i < val);
  });
}

function submitReview(movieId) {
  const stars = pendingReviewStar[movieId]
    || (window.state && window.state.ratings && window.state.ratings[movieId])
    || 0;
  const textEl = document.getElementById(`review-text-${movieId}`);
  const text = textEl ? textEl.value : '';
  if (!stars) {
    if (typeof showToast === 'function') showToast('⭐ Please select a star rating first');
    return;
  }
  saveReview(movieId, stars, text);
  if (window.state) {
    if (!window.state.ratings) window.state.ratings = {};
    window.state.ratings[movieId] = stars;
    if (typeof saveState === 'function') saveState();
  }
  // Refresh section
  const sec = document.getElementById(`reviews-section-${movieId}`);
  if (sec) sec.outerHTML = renderReviewsSection(movieId);
  if (typeof showToast === 'function') showToast('✅ Review posted!');
}

// Patch openModal to inject reviews
function patchModalForReviews() {
  if (window.openModal && window.openModal._reviewsPatched) return;
  const orig = window.openModal;
  if (!orig) return;
  window.openModal = function(id) {
    orig(id);
    // Inject after modal body renders
    setTimeout(() => {
      const body = document.getElementById('modal-body');
      if (!body) return;
      const existing = body.querySelector('.reviews-section');
      if (existing) { existing.outerHTML = renderReviewsSection(id); return; }
      body.insertAdjacentHTML('beforeend', renderReviewsSection(id));
      // Initialise star if already rated
      if (window.state && window.state.ratings && window.state.ratings[id]) {
        pendingReviewStar[id] = window.state.ratings[id];
      }
    }, 80);
  };
  window.openModal._reviewsPatched = true;
}

// ================================================================
// NOTE A FIX: Consolidated openModal patch — all three wrappers applied
// in a single function so order is deterministic regardless of load order.
// Layer order (innermost→outermost): base openModal → TMDB episodes → Reviews → MAW
// Exposed as window._patchAllOpenModal so tmdb-features.js can call it too.
// ================================================================
window._patchAllOpenModal = function() {
  if (window.openModal && window.openModal._allPatched) return;
  if (typeof openModal !== 'function') return;

  // ① TMDB episode enhancement (was patchOpenModal in tmdb-features.js)
  const base = window.openModal || openModal;
  let wrapped = function(id) {
    base(id);
    const m = (typeof MOVIES !== 'undefined' ? MOVIES : []).find(x => x.id === id)
           || (typeof KIDS_MOVIES !== 'undefined' ? KIDS_MOVIES : []).find(x => x.id === id);
    if (m && m.type === 'series') {
      if (typeof enhanceEpisodeSection === 'function') enhanceEpisodeSection(m);
    }
  };
  wrapped._tmdbEpPatched = true;

  // ② Reviews injection
  const afterEp = wrapped;
  wrapped = function(id) {
    afterEp(id);
    setTimeout(() => {
      const body = document.getElementById('modal-body');
      if (!body) return;
      const existing = body.querySelector('.reviews-section');
      if (existing) { existing.outerHTML = renderReviewsSection(id); return; }
      body.insertAdjacentHTML('beforeend', renderReviewsSection(id));
      if (window.state && window.state.ratings && window.state.ratings[id]) {
        pendingReviewStar[id] = window.state.ratings[id];
      }
    }, 80);
  };
  wrapped._tmdbEpPatched = true;
  wrapped._reviewsPatched = true;

  // ③ Mark-as-Watched button injection + Watch Later button (Bug Fix 3)
  const afterReviews = wrapped;
  wrapped = function(id) {
    afterReviews(id);
    setTimeout(() => {
      const modalBtns = document.querySelector('.modal-hero-btns');
      if (!modalBtns) return;
      // Mark as Watched
      modalBtns.querySelector('.sf-maw-btn')?.remove();
      const btn = document.createElement('button');
      btn.className = 'sf-maw-btn';
      btn.dataset.movieId = id;
      btn.setAttribute('aria-label', 'Mark as Watched');
      if (typeof refreshMawBtn === 'function') refreshMawBtn(btn, id);
      btn.addEventListener('click', () => { if (typeof toggleMarkAsWatched === 'function') toggleMarkAsWatched(id); });
      modalBtns.appendChild(btn);

      // BUG FIX 3: Watch Later button — toggleWatchLater(id) existed but no UI called it.
      modalBtns.querySelector('.sf-wl-btn')?.remove();
      const wlBtn = document.createElement('button');
      wlBtn.className = 'sf-wl-btn';
      wlBtn.dataset.movieId = id;
      wlBtn.setAttribute('aria-label', 'Watch Later');
      refreshWatchLaterBtn(wlBtn, id);
      wlBtn.addEventListener('click', () => {
        if (typeof window.toggleWatchLater === 'function') window.toggleWatchLater(id);
        else if (typeof toggleWatchLater === 'function') toggleWatchLater(id);
        refreshWatchLaterBtn(wlBtn, id);
      });
      modalBtns.appendChild(wlBtn);
    }, 0);
  };
  wrapped._tmdbEpPatched = true;
  wrapped._reviewsPatched = true;
  wrapped._mawPatched = true;
  wrapped._allPatched = true;

  window.openModal = wrapped;
};

/* ══════════════════════════════════════════════════════════════
   FEATURE 4: TRAILER AUTOPLAY FALLBACK — cards feel complete
   ══════════════════════════════════════════════════════════════ */

function patchHeroTrailerFallback() {
  const orig = window.loadHeroTrailer;
  if (!orig) return;
  window.loadHeroTrailer = function(movie) {
    const wrap = document.getElementById('hero-trailer-wrap');
    const muteBtn = document.getElementById('hero-mute-btn');
    if (!movie.trailer) {
      // Render a cinematic still + pulse overlay instead of nothing
      if (wrap) {
        wrap.style.display = 'block';
        wrap.innerHTML = `
          <div class="hero-fallback-still" style="
            position:absolute;inset:0;
            background: radial-gradient(ellipse at 60% 50%, rgba(229,9,20,0.08) 0%, transparent 70%);
            pointer-events:none;
          ">
            <div class="hero-fallback-pulse"></div>
          </div>
        `;
      }
      if (muteBtn) muteBtn.style.display = 'none';
      return;
    }
    orig(movie);
  };
}

/* ══════════════════════════════════════════════════════════════
   FEATURE 5: REAL DOWNLOAD QUEUE WITH PROGRESS SIMULATION
   ══════════════════════════════════════════════════════════════ */

const DL_QUEUE_KEY = 'sf_dl_queue';
let dlQueueIntervals = {};

function getDownloadQueue() {
  try {
    return JSON.parse(localStorage.getItem(DL_QUEUE_KEY) || '[]');
  } catch { return []; }
}

function saveDownloadQueue(queue) {
  try {
    localStorage.setItem(DL_QUEUE_KEY, JSON.stringify(queue));
  } catch {}
}

function addToDownloadQueue(movieId) {
  const movies = window.MOVIES || [];
  const m = movies.find(x => x.id === movieId);
  if (!m) return;

  // Check if already downloading
  const queue = getDownloadQueue();
  if (queue.find(d => d.id === movieId)) {
    if (typeof showToast === 'function') showToast('⬇️ Already in download queue');
    return;
  }

  const sizes = ['680 MB', '920 MB', '1.2 GB', '1.8 GB', '2.1 GB', '2.6 GB'];
  const entry = {
    id: movieId,
    title: m.title,
    size: sizes[movieId % sizes.length],
    progress: 0,
    status: 'queued',   // queued | downloading | paused | done
    startedAt: Date.now()
  };
  queue.push(entry);
  saveDownloadQueue(queue);
  if (typeof showToast === 'function') showToast(`⬇️ "${m.title}" added to download queue`);
  startDownloadSimulation(movieId);
  // Close modal and navigate to downloads page
  if (typeof closeModal === 'function') closeModal();
  setTimeout(() => { if (typeof navTo === 'function') navTo('downloads'); }, 200);
  // NOTE: We do NOT merge into state.downloads here — patchDownloadButton has already
  // replaced downloadContent, so the old script.js path never runs. Merging both would
  // cause renderDownloads() to show each download twice.
}

function startDownloadSimulation(movieId) {
  if (dlQueueIntervals[movieId]) return;
  const speedMs = 400;
  const increment = Math.random() * 1.5 + 0.8; // 0.8–2.3 % per tick

  dlQueueIntervals[movieId] = setInterval(() => {
    const queue = getDownloadQueue();
    const entry = queue.find(d => d.id === movieId);
    if (!entry) { clearInterval(dlQueueIntervals[movieId]); delete dlQueueIntervals[movieId]; return; }
    if (entry.status === 'paused') return;

    entry.progress = Math.min(100, entry.progress + increment);
    entry.status = entry.progress >= 100 ? 'done' : 'downloading';
    saveDownloadQueue(queue);

    // Re-render if on downloads page
    if (typeof window.renderDownloads === 'function' && window.currentAppSection === 'downloads') {
      window.renderDownloads();
    }
    // Update queue panel if open
    renderDownloadQueuePanel();

    if (entry.progress >= 100) {
      clearInterval(dlQueueIntervals[movieId]);
      delete dlQueueIntervals[movieId];
      if (typeof showToast === 'function') showToast(`✅ "${entry.title}" download complete!`);
      fireDownloadNotification(entry.title);
    }
  }, speedMs);
}

function pauseDownload(movieId) {
  const queue = getDownloadQueue();
  const entry = queue.find(d => d.id === movieId);
  if (!entry) return;
  entry.status = entry.status === 'paused' ? 'downloading' : 'paused';
  saveDownloadQueue(queue);
  renderDownloadQueuePanel();
}

function cancelDownload(movieId) {
  let queue = getDownloadQueue();
  queue = queue.filter(d => d.id !== movieId);
  saveDownloadQueue(queue);
  clearInterval(dlQueueIntervals[movieId]);
  delete dlQueueIntervals[movieId];
  if (window.state && window.state.downloads) {
    window.state.downloads = window.state.downloads.filter(d => d.id !== movieId);
    if (typeof saveState === 'function') saveState();
  }
  renderDownloadQueuePanel();
  if (typeof showToast === 'function') showToast('🗑 Download cancelled');
}

function renderDownloadQueuePanel() {
  const panel = document.getElementById('dl-queue-panel');
  if (!panel) return;
  const queue = getDownloadQueue();
  if (!queue.length) {
    panel.innerHTML = '<div class="dl-empty">No downloads in queue</div>';
    return;
  }
  panel.innerHTML = queue.map(d => {
    const statusIcon = d.status === 'done' ? '✅' : d.status === 'paused' ? '⏸' : '⬇️';
    const movies = window.MOVIES || [];
    const m = movies.find(x => x.id === d.id);
    return `
      <div class="dl-queue-item">
        <img src="${m ? m.img : ''}" class="dl-q-thumb" onerror="this.style.display='none'">
        <div class="dl-q-info">
          <div class="dl-q-title">${d.title}</div>
          <div class="dl-q-meta">${d.size} · ${statusIcon} ${d.status === 'done' ? 'Complete' : d.status === 'paused' ? 'Paused' : Math.round(d.progress) + '%'}</div>
          ${d.status !== 'done' ? `
            <div class="dl-q-bar-wrap"><div class="dl-q-bar" style="width:${d.progress}%"></div></div>
          ` : ''}
        </div>
        <div class="dl-q-actions">
          ${d.status !== 'done' ? `<button onclick="pauseDownload(${d.id})" class="dl-q-btn" title="${d.status==='paused'?'Resume':'Pause'}">${d.status==='paused'?'▶':'⏸'}</button>` : ''}
          <button onclick="cancelDownload(${d.id})" class="dl-q-btn dl-q-delete" title="Remove">🗑</button>
          ${d.status === 'done' ? `<button onclick="(window.openPlayer||openPlayer)(${d.id})" class="dl-q-btn dl-q-play">▶</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function injectDownloadQueueSection() {
  const dlSection = document.getElementById('section-downloads');
  if (!dlSection) return;
  const queueWrap = dlSection.querySelector('#dl-queue-wrap');
  if (queueWrap) return; // already injected
  const wrap = document.createElement('div');
  wrap.id = 'dl-queue-wrap';
  wrap.innerHTML = `
    <div class="dl-queue-header">
      <h2 style="font-size:1.2rem;font-weight:700;margin-bottom:16px;">📥 Download Queue</h2>
      <div id="dl-queue-panel"></div>
    </div>
  `;
  const dlPage = dlSection.querySelector('.downloads-page');
  if (dlPage) dlPage.insertBefore(wrap, dlPage.firstChild);
  renderDownloadQueuePanel();
}

// Patch existing download button to use queue
function patchDownloadButton() {
  // We expose addToDownloadQueue globally; the card HTML's onclick="downloadContent(id)" will be patched
  const orig = window.downloadContent;
  window.downloadContent = function(id) {
    addToDownloadQueue(id);
  };
}

// Resume in-progress downloads after page load
function resumeActiveDownloads() {
  const queue = getDownloadQueue();
  queue.forEach(d => {
    if (d.status === 'downloading' && d.progress < 100) {
      startDownloadSimulation(d.id);
    }
  });
}

/* ══════════════════════════════════════════════════════════════
   FEATURE 6: SMART NOTIFICATIONS — fires for My List new releases
   ══════════════════════════════════════════════════════════════ */

const NOTIF_KEY = 'sf_notifications';

function getStoredNotifications() {
  try {
    return JSON.parse(localStorage.getItem(NOTIF_KEY) || '[]');
  } catch { return []; }
}

function saveStoredNotifications(notifs) {
  try {
    localStorage.setItem(NOTIF_KEY, JSON.stringify(notifs));
  } catch {}
}

function fireDownloadNotification(title) {
  addSmartNotification({
    text: `✅ "${title}" is ready to watch offline`,
    time: 'Just now',
    unread: true,
    img: ''
  });
}

function addSmartNotification(notif) {
  const notifs = getStoredNotifications();
  notif.id = Date.now();
  notifs.unshift(notif);
  saveStoredNotifications(notifs.slice(0, 30)); // cap at 30

  // Refresh panel if open
  const panel = document.getElementById('notif-panel');
  if (panel && panel.classList.contains('open')) {
    renderSmartNotifications();
  }
  // Update badge
  updateNotifBadge();
}

function checkMyListNotifications() {
  const myList = (window.state && window.state.myList) || [];
  const movies = window.MOVIES || [];
  const seen = JSON.parse(localStorage.getItem('sf_notif_seen') || '[]');

  // Build a set of already-stored notification texts to prevent duplicates
  const storedTexts = new Set(getStoredNotifications().map(n => n.text));

  const newSeen = [...seen];
  myList.forEach(id => {
    if (newSeen.includes(id)) return;
    const m = movies.find(x => x.id === id);
    if (!m) return;
    if (m.type === 'series' && m.year >= 2024) {
      const text = `🆕 New content available: ${m.title} — Added to your list!`;
      // Only fire if this notification isn't already stored
      if (!storedTexts.has(text)) {
        addSmartNotification({ text, time: 'Recently', unread: true, img: m.img });
        storedTexts.add(text);
      }
      newSeen.push(id);
    }
  });
  localStorage.setItem('sf_notif_seen', JSON.stringify(newSeen));
}

function renderSmartNotifications() {
  const list = document.getElementById('notif-list');
  if (!list) return;
  const stored = getStoredNotifications();
  const base = window.NOTIFICATIONS || [];
  const combined = [...stored, ...base.filter(n => !stored.find(s => s.text === n.text))];
  list.innerHTML = combined.slice(0, 20).map(n => `
    <div class="notif-item ${n.unread ? 'unread' : ''}" onclick="markSmartNotifRead(${n.id || 0})">
      ${n.img ? `<img class="notif-img" src="${n.img}" alt="" onerror="this.style.display='none'">` : '<div class="notif-img-placeholder">🔔</div>'}
      <div style="flex:1;">
        <div class="notif-text">${n.text}</div>
        <div class="notif-time">${n.time}</div>
      </div>
      ${n.unread ? '<div class="notif-dot"></div>' : ''}
    </div>
  `).join('') || '<div style="padding:20px;text-align:center;color:#aaa;">No notifications</div>';
}

function markSmartNotifRead(id) {
  const notifs = getStoredNotifications();
  const n = notifs.find(x => x.id === id);
  if (n) n.unread = false;
  saveStoredNotifications(notifs);
  // also base
  if (window.NOTIFICATIONS) {
    const bn = window.NOTIFICATIONS.find(x => x.id === id);
    if (bn) bn.unread = false;
  }
  renderSmartNotifications();
  updateNotifBadge();
}

function updateNotifBadge() {
  const badge = document.getElementById('notif-badge');
  if (!badge) return;
  const stored = getStoredNotifications();
  const base = window.NOTIFICATIONS || [];
  const unread = stored.filter(n => n.unread).length + base.filter(n => n.unread).length;
  badge.textContent = unread;
  badge.style.display = unread > 0 ? 'flex' : 'none';
}

// Patch toggleNotifications to use smart rendering
function patchNotifications() {
  const orig = window.toggleNotifications;
  window.toggleNotifications = function() {
    const panel = document.getElementById('notif-panel');
    if (!panel) return orig && orig();
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) {
      renderSmartNotifications();
      updateNotifBadge();
    }
  };
}

/* ══════════════════════════════════════════════════════════════
   FEATURE 7: PER-PROFILE DATA (My List, Watch History, Continue)
   ══════════════════════════════════════════════════════════════ */

const PROFILE_DATA_KEY = 'sf_profile_data';

function getProfileData(profileName) {
  try {
    const all = JSON.parse(localStorage.getItem(PROFILE_DATA_KEY) || '{}');
    if (!all[profileName]) {
      all[profileName] = { myList: [], cwProgress: {}, watchLater: [], likes: [], ratings: {} };
    }
    return all[profileName];
  } catch { return { myList: [], cwProgress: {}, watchLater: [], likes: [], ratings: {} }; }
}

function saveProfileData(profileName, data) {
  try {
    const all = JSON.parse(localStorage.getItem(PROFILE_DATA_KEY) || '{}');
    all[profileName] = data;
    localStorage.setItem(PROFILE_DATA_KEY, JSON.stringify(all));
  } catch {}
}

function loadProfileIntoState(profileName) {
  if (!window.state) return;
  const pd = getProfileData(profileName);
  // Only merge fields that are actually set in profile data (non-empty arrays/objects).
  // This prevents overwriting data that loadUserState() already loaded from the
  // per-user key (streamflix_user_<email>), which is the authoritative source.
  // Profile data acts as a supplemental store for when no per-user key exists.
  const email = window.state.currentUser && window.state.currentUser.email;
  const userKey = email ? 'streamflix_user_' + email : null;
  const hasUserData = userKey && localStorage.getItem(userKey);
  if (!hasUserData) {
    // No per-user data: load from profile data store
    window.state.myList     = pd.myList     || [];
    window.state.cwProgress = pd.cwProgress || {};
    window.state.watchLater = pd.watchLater || [];
    window.state.likes      = pd.likes      || [];
    window.state.ratings    = pd.ratings    || {};
    if (typeof saveState === 'function') saveState();
  }
  // If per-user data exists, it was already loaded by loadUserState() — don't overwrite.
}

function flushCurrentProfileData() {
  const profileName = (window.state && window.state.currentUser && window.state.currentUser.name) || 'Default';
  if (!window.state) return;
  saveProfileData(profileName, {
    myList:     window.state.myList     || [],
    cwProgress: window.state.cwProgress || {},
    watchLater: window.state.watchLater || [],
    likes:      window.state.likes      || [],
    ratings:    window.state.ratings    || {}
  });
}

function patchProfileSelection() {
  const orig = window.selectProfile;
  if (!orig) return;
  window.selectProfile = function(profile) {
    // Save current profile's data before switching
    flushCurrentProfileData();
    // Now call original
    orig(profile);
    // After switch, load new profile's data
    const name = profile && !profile.add ? profile.name : null;
    if (name) {
      loadProfileIntoState(name);
    }
  };

  // FIX Bug#5: Do NOT wrap saveState to also call flushCurrentProfileData().
  // saveState() already persists all profile-relevant state via saveUserState().
  // The double-flush written here would call flushCurrentProfileData() AFTER
  // saveState() had already committed fresh data — but if a profile switch just
  // happened, window.state still reflects the NEW profile while the flush reads
  // the OLD profile name from a stale local variable, writing potentially stale
  // data on top of the correct save. Removing this wrapper is the safe fix.
}

/* ══════════════════════════════════════════════════════════════
   DARK / LIGHT THEME — ensure full coverage with CSS vars
   ══════════════════════════════════════════════════════════════ */

function ensureThemeCSSVars() {
  // These are injected as a style tag so they complement existing ui-enhancements theme handling
  if (document.getElementById('sf-theme-extra')) return;
  const style = document.createElement('style');
  style.id = 'sf-theme-extra';
  style.textContent = `
    /* ── DARK (default) ── */
    :root, html[data-theme="dark"] {
      --bg-primary:   #141414;
      --bg-secondary: #181818;
      --bg-card:      #222;
      --text-primary: #fff;
      --text-muted:   #aaa;
      --border-color: #2f2f2f;
      --input-bg:     #222;
      --nav-bg:       rgba(20,20,20,0.95);
      --modal-bg:     #181818;
      --toast-bg:     #fff;
      --toast-color:  #000;
      --theme-icon:   '🌙';
    }
    /* ── LIGHT ── */
    html[data-theme="light"] {
      --bg-primary:   #f5f5f5;
      --bg-secondary: #efefef;
      --bg-card:      #fff;
      --text-primary: #141414;
      --text-muted:   #555;
      --border-color: #ddd;
      --input-bg:     #f0f0f0;
      --nav-bg:       rgba(240,240,240,0.97);
      --modal-bg:     #fff;
      --toast-bg:     #141414;
      --toast-color:  #fff;
      --theme-icon:   '☀️';
      --dark:   #f5f5f5;
      --dark2:  #efefef;
      --dark3:  #e8e8e8;
      --dark4:  #ddd;
      --white:  #141414;
      --gray:   #777;
      --gray2:  #555;
      --black:  #f5f5f5;
    }
    html[data-theme="light"] body          { background: var(--bg-primary); color: var(--text-primary); }
    html[data-theme="light"] .top-nav      { background: var(--nav-bg); border-bottom: 1px solid var(--border-color); }
    html[data-theme="light"] .modal-box    { background: var(--modal-bg) !important; color: var(--text-primary) !important; }
    html[data-theme="light"] .auth-box     { background: var(--modal-bg) !important; }
    html[data-theme="light"] .notif-panel  { background: var(--modal-bg) !important; border-color: var(--border-color); }
    html[data-theme="light"] .notif-item   { border-color: var(--border-color); }
    html[data-theme="light"] .notif-item:hover { background: var(--bg-secondary); }
    html[data-theme="light"] .admin-sidebar { background: var(--bg-secondary) !important; }
    html[data-theme="light"] .admin-table-wrap { background: var(--bg-secondary) !important; }
    html[data-theme="light"] .stat-card    { background: var(--bg-secondary) !important; }
    html[data-theme="light"] .movie-card   { background: var(--bg-card); }
    html[data-theme="light"] .genre-tab    { background: var(--bg-card); color: var(--text-primary); border: 1px solid var(--border-color); }
    html[data-theme="light"] .genre-tab.active { background: var(--text-primary); color: var(--bg-primary); }
    html[data-theme="light"] input, html[data-theme="light"] select, html[data-theme="light"] textarea {
      background: var(--input-bg) !important; color: var(--text-primary) !important; border-color: var(--border-color) !important;
    }
    html[data-theme="light"] .toast { background: var(--toast-bg) !important; color: var(--toast-color) !important; }
    html[data-theme="light"] .profile-page { background: var(--bg-primary) !important; }
    html[data-theme="light"] .profile-page h1 { color: var(--text-primary) !important; }
    html[data-theme="light"] #landing, html[data-theme="light"] .landing-hero { /* keep landing dark for visual impact */ }
    html[data-theme="light"] .reviews-section { background: var(--bg-secondary); border-color: var(--border-color); }
    html[data-theme="light"] .review-item    { border-color: var(--border-color); }
    html[data-theme="light"] .review-textarea { background: var(--input-bg); color: var(--text-primary); }
    html[data-theme="light"] .suggest-item   { background: var(--bg-card); color: var(--text-primary); }
    html[data-theme="light"] .suggest-item:hover { background: var(--bg-secondary); }
    html[data-theme="light"] .search-suggestions-box { background: var(--bg-card); border-color: var(--border-color); }
    html[data-theme="light"] .dl-queue-item  { background: var(--bg-secondary); }
    html[data-theme="light"] .cw-info        { color: var(--text-primary); }
    html[data-theme="light"] .home-page      { background: var(--bg-primary); }

    /* NOTE E FIX: surfaces that were missing light-mode coverage */

    /* Player page — keep black video area, but chrome (top bar, controls) goes light */
    html[data-theme="light"] .player-page    { background: var(--bg-primary); }
    html[data-theme="light"] .player-overlay { background: linear-gradient(to bottom,
      rgba(240,240,240,0.75) 0%, transparent 30%, transparent 70%, rgba(240,240,240,0.85) 100%); }
    html[data-theme="light"] .player-close-btn,
    html[data-theme="light"] .player-ctrl-btn,
    html[data-theme="light"] .player-title   { color: var(--text-primary) !important; }
    html[data-theme="light"] .player-controls-row { color: var(--text-primary); }

    /* Hero banner — replace near-black overlay with a subtle light gradient */
    html[data-theme="light"] .hero-bg { background:
      linear-gradient(to right, rgba(245,245,245,0.85) 0%, rgba(245,245,245,0.4) 60%, transparent 100%),
      linear-gradient(to top,   rgba(245,245,245,0.8)  0%, transparent 50%) !important; }
    html[data-theme="light"] .hero-title,
    html[data-theme="light"] .hero-desc,
    html[data-theme="light"] .hero-series-badge,
    html[data-theme="light"] .hero-meta      { color: var(--text-primary) !important; text-shadow: none !important; }

    /* Admin edit/add user modals — inline style uses hardcoded #222/#333 */
    html[data-theme="light"] #add-user-modal > div,
    html[data-theme="light"] #edit-user-modal > div { background: var(--modal-bg) !important; color: var(--text-primary) !important; }
    html[data-theme="light"] #add-user-modal input,
    html[data-theme="light"] #add-user-modal select,
    html[data-theme="light"] #edit-user-modal input,
    html[data-theme="light"] #edit-user-modal select { background: var(--input-bg) !important;
      border-color: var(--border-color) !important; color: var(--text-primary) !important; }
    html[data-theme="light"] #add-user-modal label,
    html[data-theme="light"] #edit-user-modal label  { color: var(--text-muted) !important; }
  `;
  document.head.appendChild(style);
}

/* ══════════════════════════════════════════════════════════════
   CSS INJECTION — all new feature styles
   ══════════════════════════════════════════════════════════════ */

function injectNewFeatureStyles() {
  if (document.getElementById('sf-new-features-css')) return;
  const style = document.createElement('style');
  style.id = 'sf-new-features-css';
  style.textContent = `

    /* ── Search Suggestions ── */
    .search-suggestions-box {
      position: absolute;
      top: calc(100% + 4px);
      left: 0; right: 0;
      background: #1f1f1f;
      border: 1px solid #333;
      border-radius: 8px;
      z-index: 9999;
      max-height: 320px;
      overflow-y: auto;
      box-shadow: 0 8px 32px rgba(0,0,0,0.6);
      display: none;
    }
    .suggest-item {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 16px;
      cursor: pointer;
      transition: background 0.15s;
    }
    .suggest-item:hover { background: rgba(255,255,255,0.07); }
    .suggest-thumb {
      width: 46px; height: 64px;
      object-fit: cover;
      border-radius: 4px;
      flex-shrink: 0;
    }
    .suggest-title { font-weight: 600; font-size: 14px; margin-bottom: 3px; }
    .suggest-meta  { font-size: 12px; color: #888; }

    /* ── Resume Banner ── */
    .resume-banner {
      position: absolute;
      top: 80px; left: 50%;
      transform: translateX(-50%);
      background: rgba(20,20,20,0.95);
      border: 1px solid rgba(229,9,20,0.5);
      border-radius: 8px;
      padding: 12px 20px;
      display: flex;
      align-items: center;
      gap: 14px;
      z-index: 500;
      font-size: 14px;
      font-weight: 600;
      backdrop-filter: blur(8px);
      animation: slideDown 0.3s ease;
      white-space: nowrap;
      max-width: 90vw;
    }
    @keyframes slideDown { from { opacity:0; transform: translateX(-50%) translateY(-10px); } to { opacity:1; transform: translateX(-50%) translateY(0); } }
    .resume-banner button {
      background: var(--red, #e50914);
      border: none;
      color: #fff;
      padding: 7px 16px;
      border-radius: 4px;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .resume-dismiss {
      background: transparent !important;
      color: #aaa !important;
      padding: 4px 6px !important;
      font-size: 16px !important;
    }
    .cw-resume-label { font-weight: 600; color: #46d369; }

    /* ── Reviews Section ── */
    .reviews-section {
      margin-top: 28px;
      padding: 20px;
      background: rgba(255,255,255,0.04);
      border-radius: 8px;
      border: 1px solid rgba(255,255,255,0.08);
    }
    .reviews-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 16px;
    }
    .reviews-header h3 { font-size: 1.1rem; font-weight: 700; }
    .avg-rating { font-size: 1rem; font-weight: 700; color: #f5c518; }
    .avg-count  { font-size: 13px; color: #aaa; font-weight: 400; }
    .write-review { margin-bottom: 20px; }
    .review-stars-input { display: flex; gap: 4px; margin-bottom: 10px; cursor: pointer; }
    .star-input {
      font-size: 24px;
      color: #444;
      transition: color 0.15s, transform 0.1s;
      user-select: none;
    }
    .star-input:hover, .star-input.active { color: #f5c518; transform: scale(1.15); }
    .review-textarea {
      width: 100%;
      background: rgba(255,255,255,0.06);
      border: 1px solid rgba(255,255,255,0.12);
      color: #fff;
      border-radius: 6px;
      padding: 10px 14px;
      font-size: 14px;
      resize: vertical;
      min-height: 70px;
      font-family: inherit;
      margin-bottom: 10px;
    }
    .review-textarea::placeholder { color: #666; }
    .review-submit-btn {
      background: var(--red, #e50914);
      color: #fff;
      border: none;
      padding: 9px 22px;
      border-radius: 6px;
      font-weight: 700;
      font-size: 14px;
      cursor: pointer;
      transition: opacity 0.2s;
    }
    .review-submit-btn:hover { opacity: 0.85; }
    .reviews-list { display: flex; flex-direction: column; gap: 12px; }
    .review-item {
      padding: 12px;
      background: rgba(255,255,255,0.03);
      border-radius: 6px;
      border: 1px solid rgba(255,255,255,0.06);
    }
    .review-top {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 6px;
      flex-wrap: wrap;
    }
    .review-avatar {
      width: 28px; height: 28px;
      background: var(--red, #e50914);
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 13px;
      flex-shrink: 0;
    }
    .review-user  { font-weight: 700; font-size: 14px; }
    .review-stars { color: #f5c518; font-size: 14px; letter-spacing: 1px; }
    .review-date  { font-size: 12px; color: #777; margin-left: auto; }
    .review-text  { font-size: 13px; color: #ccc; line-height: 1.5; }
    .no-reviews   { color: #666; font-size: 13px; text-align: center; padding: 12px 0; }

    /* ── Hero Fallback Pulse ── */
    .hero-fallback-pulse {
      position: absolute;
      top: 50%; left: 55%;
      transform: translate(-50%, -50%);
      width: 120px; height: 120px;
      border-radius: 50%;
      background: rgba(229,9,20,0.12);
      animation: pulseGlow 3s ease-in-out infinite;
    }
    @keyframes pulseGlow {
      0%, 100% { transform: translate(-50%, -50%) scale(1); opacity: 0.5; }
      50%       { transform: translate(-50%, -50%) scale(1.4); opacity: 0.15; }
    }

    /* ── Download Queue ── */
    .dl-queue-header { margin-bottom: 28px; }
    #dl-queue-panel  { display: flex; flex-direction: column; gap: 12px; }
    .dl-queue-item {
      display: flex;
      align-items: center;
      gap: 14px;
      background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 8px;
      padding: 14px;
    }
    .dl-q-thumb {
      width: 60px; height: 44px;
      object-fit: cover;
      border-radius: 4px;
      flex-shrink: 0;
    }
    .dl-q-info    { flex: 1; min-width: 0; }
    .dl-q-title   { font-weight: 700; font-size: 14px; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dl-q-meta    { font-size: 12px; color: #888; margin-bottom: 6px; }
    .dl-q-bar-wrap { height: 3px; background: #333; border-radius: 2px; overflow: hidden; }
    .dl-q-bar      { height: 100%; background: #46d369; border-radius: 2px; transition: width 0.5s linear; }
    .dl-q-actions  { display: flex; flex-direction: column; gap: 6px; flex-shrink: 0; }
    .dl-q-btn      { background: rgba(255,255,255,0.08); border: none; color: #fff; width: 32px; height: 32px; border-radius: 4px; cursor: pointer; font-size: 14px; display: flex; align-items: center; justify-content: center; transition: background 0.15s; }
    .dl-q-btn:hover { background: rgba(255,255,255,0.15); }
    .dl-q-delete:hover { background: rgba(229,9,20,0.3) !important; }
    .dl-q-play     { background: var(--red, #e50914) !important; }
    .dl-empty      { color: #666; text-align: center; padding: 24px; font-size: 14px; }

    /* ── Notifications img placeholder ── */
    .notif-img-placeholder {
      width: 60px; height: 40px;
      background: rgba(255,255,255,0.06);
      border-radius: 4px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      flex-shrink: 0;
    }

    /* ── Theme Toggle Enhancement ── */
    .theme-toggle-btn {
      background: rgba(255,255,255,0.08);
      border: 1px solid rgba(255,255,255,0.15);
      color: var(--white, #fff);
      border-radius: 20px;
      padding: 5px 12px;
      font-size: 14px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: all 0.2s;
      white-space: nowrap;
    }
    .theme-toggle-btn:hover { background: rgba(255,255,255,0.15); }
    html[data-theme="light"] .theme-toggle-btn {
      background: rgba(0,0,0,0.08);
      border-color: rgba(0,0,0,0.15);
      color: #141414;
    }

    /* ── Profile badge in nav ── */
    .profile-nav-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      font-weight: 700;
      padding: 4px 10px;
      background: rgba(255,255,255,0.08);
      border-radius: 20px;
      cursor: pointer;
    }
    html[data-theme="light"] .profile-nav-badge {
      background: rgba(0,0,0,0.08);
      color: #141414;
    }
  `;
  document.head.appendChild(style);
}

/* ══════════════════════════════════════════════════════════════
   INITIALIZATION
   ══════════════════════════════════════════════════════════════ */

function initNewFeatures() {
  injectNewFeatureStyles();
  ensureThemeCSSVars();
  buildSearchIndex();
  // Rebuild index if MOVIES changes (wait for load)
  setTimeout(buildSearchIndex, 500);

  patchDoSearch();
  patchPlayerForTimestamps();
  patchContinueWatching();
  // NOTE A FIX: Use consolidated patch so all three openModal wrappers
  // (TMDB episodes, Reviews, MAW) are applied in guaranteed order every time.
  window._patchAllOpenModal();
  patchHeroTrailerFallback();
  patchDownloadButton();
  patchNotifications();
  patchProfileSelection();

  // Resume any active downloads
  resumeActiveDownloads();

  // BUG FIX 1 & 2: Expose window.currentAppSection and window.renderDownloads.
  // currentAppSection is a let-variable in script.js and renderDownloads is a function
  // declaration there — neither lands on window automatically. We expose them here so
  // features-new.js (and any other module) can read/call them via window.*
  //
  // currentAppSection: we intercept every navTo call to keep window.currentAppSection
  // in sync. We also seed it from the existing variable if it's already readable.
  if (typeof currentAppSection !== 'undefined') {
    window.currentAppSection = currentAppSection;
  }
  // Expose renderDownloads: script.js declares `function renderDownloads()` which in
  // non-strict global scope IS on window. However in strict mode or module contexts it
  // isn't. We assign it explicitly so all paths work.
  if (typeof renderDownloads === 'function' && typeof window.renderDownloads !== 'function') {
    window.renderDownloads = renderDownloads;
  }
  // Re-check after script.js may have fully initialised
  setTimeout(() => {
    if (typeof renderDownloads === 'function' && typeof window.renderDownloads !== 'function') {
      window.renderDownloads = renderDownloads;
    }
  }, 300);

  // FIX Bug#3: Guard navTo patch with sentinel so this wrapper is applied exactly once
  // regardless of script load order. Composing wrappers (both files wrap window.navTo)
  // is safe as long as each wrapper captures the current window.navTo before replacing it
  // and each sentinel prevents its own block from running twice.
  if (!window.navTo._featuresPatched) {
    const origNavTo = window.navTo;
    window.navTo = function(section) {
      // BUG FIX 1: Keep window.currentAppSection in sync with every navigation.
      window.currentAppSection = section;
      const result = origNavTo && origNavTo(section);
      if (section === 'downloads') {
        setTimeout(injectDownloadQueueSection, 50);
      }
      // Check My List notifications when home loads
      if (section === 'home') {
        setTimeout(checkMyListNotifications, 1200);
      }
      return result;
    };
    window.navTo._featuresPatched = true;
    // Propagate existing sentinel flags so re-patching by other modules stays safe
    if (origNavTo && origNavTo._tmdbPatched) window.navTo._tmdbPatched = true;
  }

  // Update badge on load
  setTimeout(updateNotifBadge, 800);

  console.log('[StreamFlix Features] ✅ All 12 features active (Fuzzy Search, Timestamps, Reviews, Trailer Fallback, Download Queue, Smart Notifications, Per-Profile Data, Watchlist Import/Export, CW Progress Bars, Keyboard Cheat Sheet, Mobile Search UI, Mark as Watched)');
}

// Boot
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initNewFeatures);
} else {
  setTimeout(initNewFeatures, 150);
}

/* ══════════════════════════════════════════════════════════════
   FEATURE 8: WATCHLIST IMPORT / EXPORT
   Export My List as a JSON file; import it back to restore.
   ══════════════════════════════════════════════════════════════ */

// FIX: expose injectWatchlistImportExport on window so script.js (renderMyList) can
// call it after re-rendering the grid, and so inline onclick handlers can reach
// exportWatchlist / importWatchlist which are defined in this file's scope.
window.exportWatchlist = exportWatchlist;
window.importWatchlist = importWatchlist;
// injectWatchlistImportExport is assigned below after its declaration

function exportWatchlist() {
  const ids = (window.state && window.state.myList) || [];
  const movies = (window.MOVIES || []).filter(m => ids.includes(m.id));
  const payload = {
    exportedAt: new Date().toISOString(),
    profile: (window.state && window.state.currentUser && window.state.currentUser.name) || 'Default',
    items: movies.map(m => ({ id: m.id, title: m.title, type: m.type, year: m.year }))
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `streamflix-mylist-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  if (typeof showToast === 'function') showToast(`✅ Exported ${ids.length} titles`);
}

function importWatchlist() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!data.items || !Array.isArray(data.items)) throw new Error('Invalid format');
        const validIds = (window.MOVIES || []).map(m => m.id);
        let added = 0;
        data.items.forEach(item => {
          if (validIds.includes(item.id) && !window.state.myList.includes(item.id)) {
            window.state.myList.push(item.id);
            added++;
          }
        });
        if (typeof saveState === 'function') saveState();
        if (typeof updateMyListBadge === 'function') updateMyListBadge();
        if (typeof showToast === 'function') showToast(`✅ Imported ${added} new titles to My List`);
      } catch (err) {
        if (typeof showToast === 'function') showToast('❌ Import failed: invalid file');
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function injectWatchlistImportExport() {
  // Inject export/import buttons into the My List section toolbar
  const mylistSection = document.getElementById('section-mylist');
  if (!mylistSection || document.getElementById('sf-watchlist-io')) return;
  const header = mylistSection.querySelector('h1, h2, .section-header');
  const bar = document.createElement('div');
  bar.id = 'sf-watchlist-io';
  bar.style.cssText = 'display:flex;gap:10px;margin:8px 0 14px;flex-wrap:wrap;';
  bar.innerHTML = `
    <button onclick="exportWatchlist()" style="
      background:transparent;border:1px solid var(--gray2,#888);color:var(--white,#fff);
      padding:7px 16px;border-radius:4px;cursor:pointer;font-size:13px;
      display:flex;align-items:center;gap:6px;transition:border-color .2s;">
      ⬇ Export My List
    </button>
    <button onclick="importWatchlist()" style="
      background:transparent;border:1px solid var(--gray2,#888);color:var(--white,#fff);
      padding:7px 16px;border-radius:4px;cursor:pointer;font-size:13px;
      display:flex;align-items:center;gap:6px;transition:border-color .2s;">
      ⬆ Import List
    </button>`;
  if (header) {
    header.insertAdjacentElement('afterend', bar);
  } else {
    mylistSection.prepend(bar);
  }
}
// FIX #4: expose on window so script.js renderMyList can call it cross-file
window.injectWatchlistImportExport = injectWatchlistImportExport;

/* ══════════════════════════════════════════════════════════════
   FEATURE 9: CONTINUE WATCHING PROGRESS BARS ON CARDS
   Overlay a thin progress bar on any card thumbnail that has
   a cwProgress entry, mirroring Netflix's in-row indicator.
   ══════════════════════════════════════════════════════════════ */

function injectCardProgressBars() {
  if (!window.state || !window.state.cwProgress) return;
  const progress = window.state.cwProgress;
  // Apply to every movie-card currently in the DOM
  document.querySelectorAll('.movie-card').forEach(card => {
    // Extract movie id from the onclick attribute
    const onclickAttr = card.getAttribute('onclick') || '';
    const match = onclickAttr.match(/openModal\((\d+)\)/);
    if (!match) return;
    const id = parseInt(match[1]);
    const pct = progress[id];
    if (!pct || pct <= 0) {
      // No progress — remove any stale bar
      card.querySelector('.sf-card-progress')?.remove();
      return;
    }

    // FIX #5: if a bar already exists, update its fill width rather than skipping.
    // The old guard (`if bar exists, return`) prevented progress changes mid-session
    // (e.g. after watching more of a title) from being reflected on the card.
    const existing = card.querySelector('.sf-card-progress');
    if (existing) {
      const fill = existing.querySelector('div');
      if (fill) fill.style.width = Math.min(pct, 100) + '%';
      return;
    }

    const bar = document.createElement('div');
    bar.className = 'sf-card-progress';
    bar.style.cssText = `
      position:absolute;bottom:0;left:0;width:100%;height:3px;
      background:rgba(255,255,255,.25);z-index:4;pointer-events:none;`;
    const fill = document.createElement('div');
    fill.style.cssText = `
      height:100%;background:#e50914;width:${Math.min(pct, 100)}%;
      border-radius:0 2px 2px 0;transition:width .3s;`;
    bar.appendChild(fill);
    // Ensure card is relatively positioned
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    card.appendChild(bar);
  });
}

// Re-run whenever rows are rendered (uses MutationObserver on home content)
function startCardProgressObserver() {
  const target = document.querySelector('.home-content-wrap') || document.body;
  let debounce;
  const obs = new MutationObserver(() => {
    clearTimeout(debounce);
    debounce = setTimeout(injectCardProgressBars, 120);
  });
  obs.observe(target, { childList: true, subtree: true });
  // Also run immediately for existing cards
  injectCardProgressBars();
}

/* ══════════════════════════════════════════════════════════════
   FEATURE 10: KEYBOARD SHORTCUT CHEAT SHEET
   Press ? anywhere (except in text inputs) to open a modal
   listing every available keyboard shortcut.
   ══════════════════════════════════════════════════════════════ */

const SHORTCUT_SHEET = [
  { key: '?',          desc: 'Open this cheat sheet' },
  { key: 'Space',      desc: 'Play / Pause (player)' },
  { key: '← →',       desc: 'Seek backward / forward (player)' },
  { key: 'F',          desc: 'Toggle fullscreen (player)' },
  { key: 'M',          desc: 'Toggle mute (player)' },
  { key: 'Escape',     desc: 'Close player / modal / panel' },
  { key: '/',          desc: 'Focus search bar' },
  { key: 'H',          desc: 'Go to Home' },
  { key: 'N',          desc: 'Open Notifications' },
  { key: 'L',          desc: 'Open My List' },
  { key: 'W',          desc: 'Mark current modal title as Watched' },
];

function openShortcutSheet() {
  let modal = document.getElementById('sf-shortcut-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'sf-shortcut-modal';
    modal.style.cssText = `
      position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;
      background:rgba(0,0,0,.75);backdrop-filter:blur(4px);animation:sfFadeIn .2s ease;`;
    modal.innerHTML = `
      <div style="
        background:var(--dark2,#1a1a1a);border:1px solid var(--dark4,#333);
        border-radius:10px;padding:32px 36px;min-width:340px;max-width:520px;width:90%;
        color:var(--white,#fff);box-shadow:0 20px 60px rgba(0,0,0,.6);position:relative;">
        <button onclick="document.getElementById('sf-shortcut-modal').remove()" style="
          position:absolute;top:14px;right:18px;background:none;border:none;
          color:var(--gray2,#999);font-size:20px;cursor:pointer;line-height:1;">✕</button>
        <h2 style="margin:0 0 20px;font-size:20px;font-weight:700;letter-spacing:.5px;">⌨ Keyboard Shortcuts</h2>
        <table style="width:100%;border-collapse:collapse;">
          ${SHORTCUT_SHEET.map(s => `
            <tr style="border-bottom:1px solid var(--dark4,#2a2a2a);">
              <td style="padding:10px 0;width:110px;">
                <kbd style="
                  background:var(--dark3,#222);border:1px solid var(--dark4,#444);
                  border-radius:4px;padding:3px 8px;font-size:12px;
                  font-family:monospace;white-space:nowrap;">${s.key}</kbd>
              </td>
              <td style="padding:10px 0;color:var(--gray2,#aaa);font-size:14px;">${s.desc}</td>
            </tr>`).join('')}
        </table>
        <p style="margin:16px 0 0;font-size:12px;color:var(--gray2,#666);text-align:center;">
          Press <kbd style="background:var(--dark3,#222);border:1px solid var(--dark4,#444);
          border-radius:3px;padding:1px 5px;font-size:11px;">?</kbd> or <kbd style="
          background:var(--dark3,#222);border:1px solid var(--dark4,#444);
          border-radius:3px;padding:1px 5px;font-size:11px;">Esc</kbd> to close</p>
      </div>`;
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
    document.body.appendChild(modal);
  } else {
    modal.remove();
  }
}

function initShortcutSheet() {
  document.addEventListener('keydown', e => {
    // Don't fire inside inputs / textareas / contenteditable
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement.isContentEditable) return;
    const playerOpen = document.getElementById('player-page')?.classList.contains('open');

    if (e.key === '?' && !playerOpen) {
      e.preventDefault();
      openShortcutSheet();
      return;
    }
    // Quick nav shortcuts (app only, not player, not modal)
    const modalOpen = document.querySelector('.modal-overlay.open, .modal-bg.open');
    if (playerOpen || modalOpen) return;
    if (e.key === '/') {
      e.preventDefault();
      const inp = document.getElementById('search-input');
      if (inp) { inp.focus(); if (typeof navTo === 'function') navTo('search'); }
    }
    if (e.key === 'h' || e.key === 'H') { if (typeof navTo === 'function') navTo('home'); }
    if (e.key === 'l' || e.key === 'L') { if (typeof navTo === 'function') navTo('mylist'); }
    if (e.key === 'n' || e.key === 'N') {
      const nb = document.getElementById('notif-btn');
      if (nb) nb.click();
    }
  });
}

/* ══════════════════════════════════════════════════════════════
   FEATURE 11: BETTER MOBILE SEARCH UI
   On small screens the search bar gets a full-screen overlay,
   large touch targets, and auto-focus with a close button.
   ══════════════════════════════════════════════════════════════ */

function injectMobileSearchOverlay() {
  if (document.getElementById('sf-mobile-search')) return;

  // Inject styles
  const style = document.createElement('style');
  style.id = 'sf-mobile-search-styles';
  style.textContent = `
    @media (max-width: 768px) {
      /* Hide default search bar and native search button on mobile — replaced by overlay trigger */
      .search-bar-wrap, .nav-search, #search-bar-container, .nav-search-btn { display: none !important; }

      /* Mobile search overlay */
      #sf-mobile-search {
        display: none;
        position: fixed;
        inset: 0;
        z-index: 9000;
        background: var(--dark1, #141414);
        flex-direction: column;
        animation: sfFadeIn .18s ease;
      }
      #sf-mobile-search.open { display: flex !important; }

      #sf-mobile-search-header {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 16px;
        border-bottom: 1px solid var(--dark4, #333);
        background: var(--dark2, #1a1a1a);
      }
      #sf-mobile-search-input {
        flex: 1;
        background: var(--dark3, #222);
        border: none;
        border-radius: 8px;
        padding: 14px 16px;
        font-size: 16px; /* Prevents iOS zoom */
        color: var(--white, #fff);
        outline: none;
        -webkit-appearance: none;
      }
      #sf-mobile-search-input::placeholder { color: var(--gray2, #888); }
      #sf-mobile-search-close {
        background: none;
        border: none;
        color: var(--gray2, #999);
        font-size: 18px;
        padding: 8px;
        cursor: pointer;
        white-space: nowrap;
      }
      #sf-mobile-search-results {
        flex: 1;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
        padding: 12px;
      }
      .sf-mob-result-card {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 12px 8px;
        border-radius: 8px;
        cursor: pointer;
        transition: background .15s;
        border-bottom: 1px solid var(--dark4, #222);
      }
      .sf-mob-result-card:active { background: var(--dark3, #333); }
      .sf-mob-result-card img {
        width: 60px;
        height: 40px;
        object-fit: cover;
        border-radius: 4px;
        flex-shrink: 0;
        background: var(--dark4, #333);
      }
      .sf-mob-result-title { font-size: 15px; font-weight: 600; color: var(--white, #fff); }
      .sf-mob-result-meta { font-size: 12px; color: var(--gray2, #888); margin-top: 2px; }

      /* Mobile search trigger button in nav */
      #sf-mobile-search-btn {
        display: flex !important;
        background: none;
        border: none;
        color: var(--white, #fff);
        font-size: 20px;
        cursor: pointer;
        padding: 8px;
        align-items: center;
        justify-content: center;
      }
    }
    @media (min-width: 769px) {
      #sf-mobile-search-btn { display: none !important; }
      #sf-mobile-search { display: none !important; }
    }
  `;
  document.head.appendChild(style);

  // Build overlay
  const overlay = document.createElement('div');
  overlay.id = 'sf-mobile-search';
  overlay.innerHTML = `
    <div id="sf-mobile-search-header">
      <input id="sf-mobile-search-input" type="search" placeholder="Search titles, genres, cast…"
             autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
      <button id="sf-mobile-search-close">Cancel</button>
    </div>
    <div id="sf-mobile-search-results">
      <p style="color:var(--gray2,#888);text-align:center;padding:40px 0;font-size:14px;">
        🔍 Start typing to search…</p>
    </div>`;
  document.body.appendChild(overlay);

  // Trigger button in nav (injected next to hamburger or at nav-right)
  const triggerBtn = document.createElement('button');
  triggerBtn.id = 'sf-mobile-search-btn';
  triggerBtn.setAttribute('aria-label', 'Search');
  triggerBtn.textContent = '🔍';
  const navRight = document.querySelector('.nav-right, .nav-icons, nav');
  if (navRight) navRight.prepend(triggerBtn);

  // Event: open overlay
  triggerBtn.addEventListener('click', () => {
    overlay.classList.add('open');
    setTimeout(() => document.getElementById('sf-mobile-search-input')?.focus(), 80);
  });

  // Event: close overlay
  document.getElementById('sf-mobile-search-close').addEventListener('click', () => {
    overlay.classList.remove('open');
  });
  overlay.addEventListener('keydown', e => { if (e.key === 'Escape') overlay.classList.remove('open'); });

  // Event: search input
  let mobileSearchTimer;
  document.getElementById('sf-mobile-search-input').addEventListener('input', function() {
    clearTimeout(mobileSearchTimer);
    mobileSearchTimer = setTimeout(() => renderMobileSearchResults(this.value.trim()), 180);
  });
}

function renderMobileSearchResults(query) {
  const resultsEl = document.getElementById('sf-mobile-search-results');
  if (!resultsEl) return;
  const movies = window.MOVIES || [];
  const results = query
    ? (typeof fuzzySearch === 'function' ? fuzzySearch(query) : movies.filter(m =>
        m.title.toLowerCase().includes(query.toLowerCase())))
    : movies.slice(0, 20);

  if (!results.length) {
    resultsEl.innerHTML = `<p style="color:var(--gray2,#888);text-align:center;padding:40px 0;">No results for "${query}"</p>`;
    return;
  }
  resultsEl.innerHTML = results.slice(0, 30).map(m => `
    <div class="sf-mob-result-card" onclick="
      document.getElementById('sf-mobile-search').classList.remove('open');
      (window.openModal || openModal)(${m.id});">
      <img src="${m.img}" alt="${m.title}" onerror="this.src='${FALLBACK_IMG}'">
      <div>
        <div class="sf-mob-result-title">${m.title}</div>
        <div class="sf-mob-result-meta">${m.year} · ${(m.genre||[]).slice(0,2).join(', ')} · ${m.match}% Match</div>
      </div>
    </div>`).join('');
}

/* ══════════════════════════════════════════════════════════════
   BUG FIX 3: WATCH LATER — button helper + page renderer
   toggleWatchLater(id) existed in script.js and correctly mutates
   state.watchLater, but there was no button to call it and no page
   to display the list. We add both here without touching script.js.
   ══════════════════════════════════════════════════════════════ */

function refreshWatchLaterBtn(btn, id) {
  const st = window.state || (typeof state !== 'undefined' ? state : null);
  const inList = st && Array.isArray(st.watchLater) && st.watchLater.includes(id);
  btn.classList.toggle('sf-wl-active', !!inList);
  btn.innerHTML = inList ? '🕐 Saved' : '🕐 Watch Later';
}

function renderWatchLaterPage() {
  const section = document.getElementById('section-watchlater');
  if (!section) return;
  const st = window.state || (typeof state !== 'undefined' ? state : null);
  const ids = (st && st.watchLater) || [];
  const allMovies = [...(window.MOVIES || []), ...(window.KIDS_MOVIES || [])];
  const movies = ids.map(id => allMovies.find(m => m.id === id)).filter(Boolean);

  let grid = section.querySelector('.watchlater-grid');
  if (!grid) {
    section.innerHTML = `
      <div class="section-header-row" style="padding:24px 4% 8px;display:flex;align-items:center;justify-content:space-between;">
        <h1 style="font-size:1.6rem;font-weight:700;">🕐 Watch Later</h1>
        <span style="font-size:13px;color:#888;" id="wl-count"></span>
      </div>
      <div class="watchlater-grid" style="
        display:grid;
        grid-template-columns:repeat(auto-fill,minmax(160px,1fr));
        gap:16px;padding:0 4% 40px;
      "></div>
    `;
    grid = section.querySelector('.watchlater-grid');
  }

  const countEl = section.querySelector('#wl-count');
  if (countEl) countEl.textContent = movies.length ? `${movies.length} title${movies.length !== 1 ? 's' : ''}` : '';

  if (!movies.length) {
    grid.innerHTML = `
      <div style="grid-column:1/-1;padding:60px 0;text-align:center;color:#666;">
        <div style="font-size:48px;margin-bottom:16px;">🕐</div>
        <p style="font-size:16px;margin-bottom:8px;">Your Watch Later list is empty</p>
        <p style="font-size:13px;">Open any title and click <strong>Watch Later</strong> to save it here.</p>
      </div>`;
    return;
  }

  grid.innerHTML = movies.map(m => `
    <div class="movie-card" style="position:relative;cursor:pointer;" onclick="(window.openModal||openModal)(${m.id})">
      <img src="${m.img}" alt="${m.title}" loading="lazy"
           style="width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:6px;"
           onerror="this.src='${typeof FALLBACK_IMG !== 'undefined' ? FALLBACK_IMG : ''}'">
      <div style="padding:8px 4px 0;">
        <div style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${m.title}</div>
        <div style="font-size:11px;color:#888;margin-top:2px;">${m.year} · ${m.rating || ''}</div>
      </div>
      <button onclick="event.stopPropagation();window.removeFromWatchLater(${m.id})"
        title="Remove" style="
          position:absolute;top:6px;right:6px;
          background:rgba(0,0,0,0.7);border:none;color:#fff;
          width:26px;height:26px;border-radius:50%;cursor:pointer;
          font-size:14px;display:flex;align-items:center;justify-content:center;
          line-height:1;">✕</button>
    </div>
  `).join('');
}

window.removeFromWatchLater = function(id) {
  const st = window.state || (typeof state !== 'undefined' ? state : null);
  if (!st) return;
  if (!Array.isArray(st.watchLater)) st.watchLater = [];
  st.watchLater = st.watchLater.filter(x => x !== id);
  if (typeof saveState === 'function') saveState();
  renderWatchLaterPage();
  if (typeof showToast === 'function') showToast('🗑 Removed from Watch Later');
};

// Hook navTo so going to 'watchlater' renders the page
function patchNavToWatchLater() {
  if (window.navTo && window.navTo._wlPatched) return;
  const _orig = window.navTo;
  if (!_orig) return;
  window.navTo = function(section) {
    const result = _orig(section);
    if (section === 'watchlater') setTimeout(renderWatchLaterPage, 60);
    return result;
  };
  window.navTo._wlPatched = true;
  // propagate sentinels from all prior wrappers
  if (_orig._tmdbPatched)     window.navTo._tmdbPatched = true;
  if (_orig._featuresPatched) window.navTo._featuresPatched = true;
  if (_orig._extraPatched)    window.navTo._extraPatched = true;
}

function injectWatchLaterStyles() {
  if (document.getElementById('sf-wl-styles')) return;
  const s = document.createElement('style');
  s.id = 'sf-wl-styles';
  s.textContent = `
    .sf-wl-btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      background: transparent;
      border: 1.5px solid rgba(255,255,255,0.6);
      color: #fff;
      padding: 9px 18px;
      border-radius: 4px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: background .2s, color .2s, border-color .2s;
      white-space: nowrap;
    }
    .sf-wl-btn:hover { background: rgba(255,255,255,.1); }
    .sf-wl-btn.sf-wl-active {
      background: rgba(255,193,7,0.15);
      border-color: #ffc107;
      color: #ffc107;
    }
    .sf-wl-btn.sf-wl-active:hover { background: rgba(255,193,7,0.25); }
    html[data-theme="light"] .sf-wl-btn { color: #141414; border-color: rgba(0,0,0,0.4); }
    html[data-theme="light"] .sf-wl-btn.sf-wl-active { color: #b8860b; border-color: #b8860b; }
  `;
  document.head.appendChild(s);
}

/* ══════════════════════════════════════════════════════════════
   FEATURE 12: "MARK AS WATCHED" BUTTON
   In the movie detail modal a "✓ Mark as Watched" button lets
   users manually flag a title without having to open the player.
   Toggles state.watched[] and persists via saveState().
   ══════════════════════════════════════════════════════════════ */

function injectMarkAsWatchedStyles() {
  if (document.getElementById('sf-maw-styles')) return;
  const s = document.createElement('style');
  s.id = 'sf-maw-styles';
  s.textContent = `
    .sf-maw-btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      background: transparent;
      border: 1.5px solid var(--white, #fff);
      color: var(--white, #fff);
      padding: 9px 18px;
      border-radius: 4px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: background .2s, color .2s, border-color .2s;
      white-space: nowrap;
    }
    .sf-maw-btn:hover { background: rgba(255,255,255,.12); }
    .sf-maw-btn.watched {
      background: #46d369;
      border-color: #46d369;
      color: #000;
    }
    .sf-maw-btn.watched:hover { background: #3bbf5c; border-color: #3bbf5c; }
  `;
  document.head.appendChild(s);
}

function toggleMarkAsWatched(id) {
  const st = window.state || (typeof state !== 'undefined' ? state : null);
  if (!st) return;
  if (!st.watched) st.watched = [];
  const idx = st.watched.indexOf(id);
  if (idx === -1) {
    st.watched.push(id);
    if (typeof showToast === 'function') showToast('✅ Marked as Watched');
  } else {
    st.watched.splice(idx, 1);
    if (typeof showToast === 'function') showToast('↩ Removed from Watched');
  }
  if (typeof saveState === 'function') saveState();
  // Refresh button label in any open modal
  document.querySelectorAll('.sf-maw-btn').forEach(btn => {
    const btnId = parseInt(btn.dataset.movieId);
    if (btnId === id) refreshMawBtn(btn, id);
  });
}

function refreshMawBtn(btn, id) {
  const st = window.state || (typeof state !== 'undefined' ? state : null);
  const watched = st && st.watched && st.watched.includes(id);
  btn.classList.toggle('watched', watched);
  btn.innerHTML = watched ? '✓ Watched' : '✓ Mark as Watched';
}

function patchOpenModalForMaw() {
  // FIX: The modal uses class .modal-hero-btns (not .modal-btns/.modal-actions).
  // The play/mylist/like buttons are STATIC in the HTML — they don't get re-rendered
  // on openModal(), so a MutationObserver watching for them never fires.
  // Solution: wrap window.openModal to inject the MAW button right after openModal runs.
  // NOTE: openModal is a function declaration in script.js, so it's accessible as
  // window.openModal only in non-strict global scope. We assign it explicitly here.
  if (window.openModal && window.openModal._mawPatched) return;
  if (typeof openModal !== 'function') return;

  const _origOpenModal = openModal;
  window.openModal = function(id) {
    _origOpenModal(id);
    // Inject after a microtask so openModal's DOM writes finish first
    setTimeout(() => {
      const modalBtns = document.querySelector('.modal-hero-btns');
      if (!modalBtns) return;
      // Remove any stale button from a previous modal open
      modalBtns.querySelector('.sf-maw-btn')?.remove();

      const btn = document.createElement('button');
      btn.className = 'sf-maw-btn';
      btn.dataset.movieId = id;
      btn.setAttribute('aria-label', 'Mark as Watched');
      refreshMawBtn(btn, id);
      btn.addEventListener('click', () => toggleMarkAsWatched(id));
      modalBtns.appendChild(btn);
    }, 0);
  };
  window.openModal._mawPatched = true;
}

/* ══════════════════════════════════════════════════════════════
   BUG FIX 10: ADMIN "ADD TO LIBRARY" — persists across refreshes
   submitAdminUpload() pushed new titles into the in-memory MOVIES
   array only, so they vanished on refresh. We:
     • Maintain a 'sf_admin_movies' key in localStorage.
     • Patch submitAdminUpload() to also write the new movie there.
     • Restore persisted admin movies into MOVIES[] at startup.
   All other behaviour (form fields, toast, showAdminContent()) is
   unchanged.
   ══════════════════════════════════════════════════════════════ */
(function patchAdminLibrary() {
  const ADMIN_MOVIES_KEY = 'sf_admin_movies';

  function getAdminMovies() {
    try { return JSON.parse(localStorage.getItem(ADMIN_MOVIES_KEY) || '[]'); } catch (_) { return []; }
  }

  function saveAdminMovies(movies) {
    try { localStorage.setItem(ADMIN_MOVIES_KEY, JSON.stringify(movies)); } catch (_) {}
  }

  // Restore persisted admin movies into the MOVIES array once script.js is loaded
  function restoreAdminMovies() {
    if (typeof MOVIES === 'undefined') return;
    const persisted = getAdminMovies();
    if (!persisted.length) return;
    // De-duplicate: only add entries not already present
    const existingIds = new Set(MOVIES.map(m => m.id));
    let added = 0;
    persisted.forEach(m => {
      if (!existingIds.has(m.id)) {
        MOVIES.push(m);
        existingIds.add(m.id);
        added++;
      }
    });
    if (added > 0 && typeof buildSearchIndex === 'function') buildSearchIndex();
  }

  function doOverride() {
    const origSubmit = window.submitAdminUpload;
    if (typeof origSubmit !== 'function' || origSubmit._persistPatched) return;
    window.submitAdminUpload = function() {
      // Capture MOVIES length before original runs
      const lenBefore = typeof MOVIES !== 'undefined' ? MOVIES.length : 0;
      origSubmit();
      // If MOVIES grew, persist the newly added entry
      if (typeof MOVIES !== 'undefined' && MOVIES.length > lenBefore) {
        const newMovie = MOVIES[MOVIES.length - 1];
        const persisted = getAdminMovies();
        // Ensure unique by id
        if (!persisted.find(m => m.id === newMovie.id)) {
          persisted.push(newMovie);
          saveAdminMovies(persisted);
        }
        // Rebuild search index so the new title is immediately searchable
        if (typeof buildSearchIndex === 'function') buildSearchIndex();
      }
    };
    window.submitAdminUpload._persistPatched = true;
  }

  // Restore on load (before any render calls)
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      restoreAdminMovies();
      setTimeout(doOverride, 150);
    });
  } else {
    restoreAdminMovies();
    doOverride();
    setTimeout(doOverride, 300);
  }
})();

/* ══════════════════════════════════════════════════════════════
   BUG FIX 8: SCHEDULE NOTIFICATION — reads actual date/time input
   The original scheduleAdminNotification() always toasted
   "tomorrow 9:00 AM" regardless of any date input the user typed.
   We patch it to:
     1. Look for a date/time or date input in the admin UI.
     2. Validate that the scheduled time is in the future.
     3. Show the actual chosen date & time in the confirmation toast.
     4. Store the scheduled notification in localStorage so it
        persists across refreshes (the admin can see pending ones).
   ══════════════════════════════════════════════════════════════ */
(function patchScheduleAdminNotification() {
  const SCHEDULED_KEY = 'sf_scheduled_notifs';

  function getScheduled() {
    try { return JSON.parse(localStorage.getItem(SCHEDULED_KEY) || '[]'); } catch (_) { return []; }
  }

  function saveScheduled(list) {
    try { localStorage.setItem(SCHEDULED_KEY, JSON.stringify(list)); } catch (_) {}
  }

  function doOverride() {
    if (typeof window.scheduleAdminNotification !== 'function') return;
    window.scheduleAdminNotification = function() {
      const title   = document.getElementById('admin-notif-title')?.value?.trim();
      const message = document.getElementById('admin-notif-message')?.value?.trim();
      const recipients = document.getElementById('admin-notif-recipients')?.value?.trim() || 'All Users';

      if (!title) {
        if (typeof showToast === 'function') showToast('❌ Please enter a notification title first');
        return;
      }

      // Try to find a date-time or date input that the admin panel may provide.
      // If none exists in the DOM yet, we inject a minimal one inline.
      let schedInput = document.getElementById('admin-notif-schedule-dt')
                    || document.querySelector('input[type="datetime-local"]')
                    || document.querySelector('input[type="date"]');

      if (!schedInput) {
        // No date input exists in the current UI — inject one above the Schedule button
        const schedBtn = document.querySelector('[onclick="scheduleAdminNotification()"]');
        if (schedBtn) {
          const wrap = document.createElement('div');
          wrap.style.cssText = 'margin-bottom:12px;';
          // Default: tomorrow at 09:00
          const tomorrow = new Date(Date.now() + 864e5);
          tomorrow.setHours(9, 0, 0, 0);
          const pad = n => String(n).padStart(2, '0');
          const defaultVal = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth()+1)}-${pad(tomorrow.getDate())}T09:00`;
          wrap.innerHTML = `
            <label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Schedule Date & Time</label>
            <input id="admin-notif-schedule-dt" type="datetime-local" value="${defaultVal}"
              style="width:100%;background:var(--dark3,#333);border:1px solid var(--dark4,#444);
                     color:var(--white,#fff);padding:10px 14px;border-radius:4px;font-size:14px;
                     color-scheme:dark;" aria-label="Schedule date and time">
          `;
          schedBtn.closest('.pm-input-group, div')?.insertAdjacentElement('beforebegin', wrap)
            || schedBtn.parentElement?.insertBefore(wrap, schedBtn);
          schedInput = document.getElementById('admin-notif-schedule-dt');
          // Show the injected field and ask user to pick a time, then re-call
          if (typeof showToast === 'function') showToast('📅 Pick a date & time, then click Schedule again');
          return;
        }
      }

      let scheduledAt = null;
      if (schedInput && schedInput.value) {
        scheduledAt = new Date(schedInput.value);
      }

      // Validate: must be in the future
      if (!scheduledAt || isNaN(scheduledAt.getTime())) {
        if (typeof showToast === 'function') showToast('❌ Please select a valid schedule date & time');
        return;
      }
      if (scheduledAt <= new Date()) {
        if (typeof showToast === 'function') showToast('❌ Scheduled time must be in the future');
        return;
      }

      // Format a human-readable date
      const humanDate = scheduledAt.toLocaleString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: 'numeric', minute: '2-digit', hour12: true
      });

      // Persist the scheduled notification
      const scheduled = getScheduled();
      scheduled.push({
        id: Date.now(),
        title,
        message: message || '',
        recipients,
        scheduledAt: scheduledAt.toISOString(),
        createdAt: new Date().toISOString(),
        status: 'pending'
      });
      saveScheduled(scheduled);

      if (typeof showToast === 'function') {
        showToast(`🕐 "${title}" scheduled for ${humanDate} → ${recipients}`);
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(doOverride, 150));
  } else {
    doOverride();
    setTimeout(doOverride, 300);
  }
})();

/* ══════════════════════════════════════════════════════════════
   BUG FIX 7: ADMIN TRANSACTIONS — real persisted data
   Previously showAdminSubs() rendered 5 hardcoded fake rows and
   exportTransactionsCSV() exported those same fake rows.
   We now:
     • Record a real transaction every time processPayment() succeeds.
     • Patch showAdminSubs() to render those real transactions.
     • Patch exportTransactionsCSV() to export them too.
   ══════════════════════════════════════════════════════════════ */
(function patchAdminTransactions() {
  const TXN_KEY = 'sf_transactions';

  function getTransactions() {
    try { return JSON.parse(localStorage.getItem(TXN_KEY) || '[]'); } catch (_) { return []; }
  }

  function saveTransactions(txns) {
    try { localStorage.setItem(TXN_KEY, JSON.stringify(txns)); } catch (_) {}
  }

  // Record a new transaction. Called from patched processPayment.
  window.recordTransaction = function(planName, amount, method, status) {
    const txns = getTransactions();
    const email = (window.state && window.state.currentUser && window.state.currentUser.email) || 'guest@streamflix.com';
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const id = 'TXN-' + now.getTime().toString(36).toUpperCase();
    txns.unshift({ id, user: email, plan: planName, amt: amount, method: method || 'Card', date: dateStr, status: status || 'paid' });
    saveTransactions(txns.slice(0, 200)); // cap at 200 rows
  };

  // Shared function: return rows to display (real + seed if empty)
  function getTransactionRows() {
    const real = getTransactions();
    if (real.length) return real;
    // Fall back to seed data only if no real transactions exist yet
    return [
      { id:'TXN-001', user:'alex@example.com',  plan:'Premium',  amt:'$22.99', method:'Card',     date:'May 1, 2026',  status:'paid' },
      { id:'TXN-002', user:'sarah@email.com',   plan:'Standard', amt:'$15.49', method:'PayPal',   date:'Apr 28, 2026', status:'paid' },
      { id:'TXN-003', user:'john@mail.com',     plan:'Basic',    amt:'$6.99',  method:'JazzCash', date:'Apr 25, 2026', status:'paid' },
      { id:'TXN-004', user:'jane@test.com',     plan:'Premium',  amt:'$22.99', method:'Card',     date:'Apr 20, 2026', status:'failed' },
    ];
  }

  function renderTransactionRows() {
    const rows = getTransactionRows();
    return rows.map(t => `
      <tr>
        <td style="font-family:monospace;font-size:13px;">${t.id}</td>
        <td>${t.user}</td>
        <td>${t.plan}</td>
        <td style="font-weight:700;">${t.amt}</td>
        <td>${t.method}</td>
        <td>${t.date}</td>
        <td><span class="admin-badge ${t.status === 'paid' ? 'badge-green' : 'badge-red'}">${t.status}</span></td>
      </tr>
    `).join('');
  }

  function doOverride() {
    // Patch showAdminSubs to use real transaction data
    const origShowAdminSubs = window.showAdminSubs;
    if (typeof origShowAdminSubs === 'function') {
      window.showAdminSubs = function() {
        origShowAdminSubs();
        // Replace the hardcoded tbody with real rows after the original runs
        setTimeout(() => {
          const tbody = document.querySelector('.admin-table tbody');
          if (tbody) tbody.innerHTML = renderTransactionRows();
        }, 0);
      };
    }

    // Patch exportTransactionsCSV to export real rows
    window.exportTransactionsCSV = function() {
      const transactions = getTransactionRows();
      const rows = [['Transaction ID', 'User', 'Plan', 'Amount', 'Method', 'Date', 'Status']];
      transactions.forEach(t => rows.push([t.id, t.user, t.plan, t.amt, t.method, t.date, t.status]));
      const csv = rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'streamflix-transactions.csv';
      a.click();
      URL.revokeObjectURL(a.href);
      if (typeof showToast === 'function') showToast(`✅ Exported ${transactions.length} transaction${transactions.length !== 1 ? 's' : ''}`);
    };

    // Patch processPayment to record the transaction when it succeeds
    const origProcessPayment = window.processPayment;
    if (typeof origProcessPayment === 'function' && !origProcessPayment._txnPatched) {
      window.processPayment = function() {
        // Determine method before calling original (inputs still populated)
        const activeTab = document.querySelector('.pm-tab.active')?.textContent?.trim() || 'Card';
        let method = 'Card';
        if (activeTab.includes('Jazz')) method = 'JazzCash';
        else if (activeTab.includes('Easy')) method = 'EasyPaisa';
        else if (activeTab.includes('PayPal')) method = 'PayPal';

        // Run original — it calls showToast and sets state.currentUser.planId on success
        const planBefore = window.state && window.state.currentUser && window.state.currentUser.planId;
        origProcessPayment();
        // Record only if the plan actually changed (i.e., payment succeeded)
        setTimeout(() => {
          const planAfter = window.state && window.state.currentUser && window.state.currentUser.planId;
          if (planAfter && planAfter !== planBefore) {
            const plan = (window.PLANS || []).find(p => p.id === planAfter);
            if (plan) window.recordTransaction(plan.name, plan.price, method, 'paid');
          }
        }, 100);
      };
      window.processPayment._txnPatched = true;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(doOverride, 150));
  } else {
    doOverride();
    setTimeout(doOverride, 300);
  }
})();

/* ══════════════════════════════════════════════════════════════
   BUG FIX 6: DEVICES LIST — per-user, persistent sign-out
   The original renderDevices() always showed the same 3 hardcoded
   devices. We replace it with a version that:
     • Reads/writes devices from localStorage keyed by the logged-in
       user's email so each account has its own list.
     • Seeds the list with sensible defaults on first visit.
     • "Sign Out" actually removes the device from the persisted list.
   ══════════════════════════════════════════════════════════════ */
(function patchRenderDevices() {
  const DEVICES_KEY = 'sf_devices';

  function getDevicesForUser(email) {
    try {
      const all = JSON.parse(localStorage.getItem(DEVICES_KEY) || '{}');
      if (!all[email]) {
        // Seed with the current device as "This device" and two plausible extras
        const now = new Date();
        const fmt = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        const twoDaysAgo = new Date(now - 2 * 864e5);
        const fiveDaysAgo = new Date(now - 5 * 864e5);
        all[email] = [
          { id: 'dev-current', icon: '💻', name: 'Web Browser — Current Session', meta: `Active now`, current: true },
          { id: 'dev-mobile',  icon: '📱', name: 'Mobile App',  meta: `Last seen ${fmt(twoDaysAgo)}`, current: false },
          { id: 'dev-tv',      icon: '📺', name: 'Smart TV',    meta: `Last seen ${fmt(fiveDaysAgo)}`, current: false },
        ];
        localStorage.setItem(DEVICES_KEY, JSON.stringify(all));
      }
      return all[email];
    } catch (_) {
      return [];
    }
  }

  function saveDevicesForUser(email, devices) {
    try {
      const all = JSON.parse(localStorage.getItem(DEVICES_KEY) || '{}');
      all[email] = devices;
      localStorage.setItem(DEVICES_KEY, JSON.stringify(all));
    } catch (_) {}
  }

  window.signOutDevice = function(deviceId) {
    const email = (window.state && window.state.currentUser && window.state.currentUser.email) || '__guest__';
    let devices = getDevicesForUser(email);
    devices = devices.filter(d => d.id !== deviceId);
    saveDevicesForUser(email, devices);
    if (typeof showToast === 'function') showToast('✅ Device signed out');
    // Re-render
    if (typeof window._patchedRenderDevices === 'function') window._patchedRenderDevices();
  };

  function patchedRenderDevices() {
    const list = document.getElementById('devices-list');
    if (!list) return;
    const email = (window.state && window.state.currentUser && window.state.currentUser.email) || '__guest__';
    const devices = getDevicesForUser(email);
    if (!devices.length) {
      list.innerHTML = '<p style="color:#888;padding:20px 0;font-size:14px;">No active devices</p>';
      return;
    }
    list.innerHTML = devices.map(d => `
      <div class="device-item">
        <div class="device-icon">${d.icon}</div>
        <div class="device-info">
          <div class="device-name">${d.name}</div>
          <div class="device-meta">${d.meta}</div>
        </div>
        ${d.current
          ? '<span style="color:var(--green,#46d369);font-size:14px;">This device</span>'
          : `<button class="device-remove" onclick="window.signOutDevice('${d.id}')">Sign Out</button>`}
      </div>
    `).join('');
  }

  window._patchedRenderDevices = patchedRenderDevices;

  function doOverride() {
    if (typeof window.renderDevices === 'function') {
      window.renderDevices = patchedRenderDevices;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(doOverride, 80));
  } else {
    doOverride();
    setTimeout(doOverride, 200);
  }
})();

/* ══════════════════════════════════════════════════════════════
   BUG FIX 5: VIDEO PLAYER FAKE TIMER — real elapsed-time tracking
   The original startFakePlayerTimer() advanced progress by a fixed
   +0.1 every 300 ms regardless of actual wall-clock time. This
   means: (a) pausing the player didn't pause the clock drift, and
   (b) the playback speed was hardcoded and couldn't be trusted.
   We replace the interval body with a real-time calculation using
   Date.now() so the seek bar advances at actual 1× speed and
   respects the playing/paused state correctly.
   ══════════════════════════════════════════════════════════════ */
(function patchFakePlayerTimer() {
  function doOverride() {
    if (typeof window.startFakePlayerTimer !== 'function') return;
    window.startFakePlayerTimer = function() {
      if (typeof playerInterval !== 'undefined') clearInterval(playerInterval);
      else if (typeof window.playerInterval !== 'undefined') clearInterval(window.playerInterval);

      const TOTAL_SECS = 88 * 60 + 40; // 88m 40s — same as original
      const seekEl = document.getElementById('player-seek');
      // Seed progress from the current seek position so resume-from works
      let progressPct = seekEl ? (parseFloat(seekEl.value) || 0) : 0;
      let lastTick = Date.now(); // wall-clock anchor

      const interval = setInterval(() => {
        // Determine playing state robustly
        const playing = (typeof playerState !== 'undefined' && playerState.playing)
                     || (typeof window.playerState !== 'undefined' && window.playerState.playing);
        if (!playing) {
          // Update anchor so we don't accumulate time while paused
          lastTick = Date.now();
          return;
        }

        const now = Date.now();
        const elapsedSec = (now - lastTick) / 1000; // real seconds since last tick
        lastTick = now;

        // Advance by real elapsed seconds expressed as a percentage
        progressPct = Math.min(100, progressPct + (elapsedSec / TOTAL_SECS) * 100);

        // Update seek bar
        const sk = document.getElementById('player-seek');
        if (sk) sk.value = progressPct;

        // Update time display
        const curSec = progressPct / 100 * TOTAL_SECS;
        if (typeof updateTimeDisplay === 'function') updateTimeDisplay(curSec, TOTAL_SECS);

        // Update subtitle track
        const stEl = document.getElementById('subtitle-track');
        if (stEl && stEl.style.display !== 'none') {
          const subs = ['Something is wrong in Hawkins...', 'We have to go back.', 'She is the key to everything.'];
          const subText = document.getElementById('subtitle-text');
          if (subText) subText.textContent = subs[Math.floor(progressPct / 34) % subs.length];
        }

        // Track CW progress
        const st = typeof state !== 'undefined' ? state : window.state;
        const ps = typeof playerState !== 'undefined' ? playerState : window.playerState;
        if (st && ps && ps.currentId) {
          st.cwProgress[ps.currentId] = Math.round(progressPct);
        }

        // Stop interval when done
        if (progressPct >= 100) clearInterval(interval);
      }, 250); // 250 ms — smooth enough, not spammy

      // Store interval id in the same variable script.js uses
      if (typeof window.playerInterval !== 'undefined' || true) {
        window.playerInterval = interval;
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(doOverride, 100));
  } else {
    doOverride();
    setTimeout(doOverride, 250);
  }
})();

/* ══════════════════════════════════════════════════════════════
   BUG FIX 4: PASSWORD RESET — real email validation & user check
   The original sendResetEmail() stub accepted anything and always
   showed "Reset link sent!" without validating the email format or
   checking whether the address actually belongs to a registered
   account. We override it here to:
     1. Validate the email format with a regex.
     2. Check the registered-users list in localStorage.
     3. Only show success if the user is found; otherwise show a
        clear, specific error message.
   Note: actual email delivery still requires a real backend. This
   fix ensures the client-side form behaves honestly.
   ══════════════════════════════════════════════════════════════ */
(function patchSendResetEmail() {
  // We patch as soon as this script runs; if the original hasn't been defined
  // yet we schedule a retry so we always win regardless of load order.
  function doOverride() {
    window.sendResetEmail = function() {
      // Locate the email input inside the reset overlay
      const input = document.getElementById('reset-email-input')
                 || document.querySelector('.reset-overlay input[type="email"]')
                 || document.querySelector('.reset-overlay input');
      const email = input ? input.value.trim() : '';

      // 1. Basic format validation
      const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
      if (!email) {
        if (typeof showToast === 'function') showToast('❌ Please enter your email address');
        if (input) { input.focus(); input.style.borderColor = '#e50914'; }
        return;
      }
      if (!emailRe.test(email)) {
        if (typeof showToast === 'function') showToast('❌ Invalid email address');
        if (input) { input.focus(); input.style.borderColor = '#e50914'; }
        return;
      }
      if (input) input.style.borderColor = '';

      // 2. Check if user exists in the registered-users store
      // script.js persists users under 'streamflix_users' as a JSON array
      // with objects that have an .email property.
      let userFound = false;
      try {
        const stored = localStorage.getItem('streamflix_users');
        if (stored) {
          const users = JSON.parse(stored);
          userFound = Array.isArray(users) && users.some(u => u.email && u.email.toLowerCase() === email.toLowerCase());
        }
      } catch (_) { /* ignore parse errors */ }

      if (!userFound) {
        if (typeof showToast === 'function') showToast('❌ No account found with that email address');
        if (input) { input.focus(); input.style.borderColor = '#e50914'; }
        return;
      }

      // 3. User exists — dismiss overlay and show success
      // Close the reset overlay (try common patterns used by script.js)
      const overlay = document.getElementById('reset-overlay')
                   || document.querySelector('.reset-overlay');
      if (overlay) overlay.style.display = 'none';

      if (typeof showToast === 'function') showToast(`✅ Reset link sent to ${email}`);
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { setTimeout(doOverride, 50); });
  } else {
    // Override immediately, then also re-override after a short delay in case
    // script.js re-declares sendResetEmail after us.
    doOverride();
    setTimeout(doOverride, 200);
  }
})();

/* ══════════════════════════════════════════════════════════════
   BOOT ALL NEW FEATURES
   Called after initNewFeatures() already ran.
   ══════════════════════════════════════════════════════════════ */

function initExtraFeatures() {
  injectWatchLaterStyles();  // BUG FIX 3: Watch Later button styles
  patchNavToWatchLater();    // BUG FIX 3: Watch Later page render on navTo('watchlater')
  injectWatchlistImportExport();
  startCardProgressObserver();
  initShortcutSheet();
  injectMobileSearchOverlay();
  injectMarkAsWatchedStyles();
  // NOTE A FIX: MAW patching is now handled by _patchAllOpenModal (called in initNewFeatures).
  // patchOpenModalForMaw() is no longer called here to avoid a second openModal wrap.
  // _patchAllOpenModal is idempotent (guarded by _allPatched sentinel) so calling it again is safe.

  // Re-inject watchlist IO buttons whenever mylist section renders.
  // FIX: use subtree:true — renderMyList() replaces innerHTML of #mylist-grid which
  // is a grandchild of #section-mylist, so childList alone never fires.
  const mylistObs = new MutationObserver(() => injectWatchlistImportExport());
  const mylistSection = document.getElementById('section-mylist');
  if (mylistSection) mylistObs.observe(mylistSection, { childList: true, subtree: true });

  // Also watch for navTo('mylist') via patching — lightweight, no new wrap needed
  const _navRef = window.navTo;
  if (_navRef && !_navRef._extraPatched) {
    const __orig = _navRef;
    window.navTo = function(section) {
      const result = __orig(section);
      if (section === 'mylist') setTimeout(injectWatchlistImportExport, 80);
      return result;
    };
    window.navTo._extraPatched = true;
    // Propagate sentinels from all previous wrappers
    if (__orig._tmdbPatched)     window.navTo._tmdbPatched = true;
    if (__orig._featuresPatched) window.navTo._featuresPatched = true;
    if (__orig._mawPatched)      window.navTo._mawPatched = true;
  }

  console.log('[StreamFlix Extra] ✅ 5 extra features active (Watchlist IO, CW Progress Bars, Shortcut Sheet, Mobile Search, Mark as Watched)');
}

// Boot extra features after main features initialise
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(initExtraFeatures, 300));
} else {
  setTimeout(initExtraFeatures, 300);
}

/* ================================================================
   StreamFlix — ui-enhancements.js
   All 6 UI feature implementations
   ================================================================ */

'use strict';

/* ══════════════════════════════════════════════════════════════
   1. SMART IMAGE FALLBACK — local SVG-canvas fallback posters
   ══════════════════════════════════════════════════════════════ */

/**
 * Generate a local canvas-based fallback image as a data URL
 * so we never depend on external placeholder services.
 */
function generateFallbackPoster(title, width, height, mode) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width || 500;
    canvas.height = height || 750;
    const ctx = canvas.getContext('2d');

    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, '#1a0505');
    grad.addColorStop(0.5, '#200808');
    grad.addColorStop(1, '#0d0d0d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Red accent bar at top
    ctx.fillStyle = '#e50914';
    ctx.fillRect(0, 0, canvas.width, 5);

    // Logo
    ctx.fillStyle = '#e50914';
    ctx.font = `bold ${Math.round(canvas.width * 0.09)}px Arial`;
    ctx.textAlign = 'center';
    ctx.fillText('STREAMFLIX', canvas.width / 2, canvas.height * 0.35);

    // Film icon
    ctx.fillStyle = 'rgba(229,9,20,0.2)';
    ctx.font = `${Math.round(canvas.width * 0.25)}px Arial`;
    ctx.fillText('🎬', canvas.width / 2, canvas.height * 0.6);

    // Title
    if (title) {
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = `${Math.round(canvas.width * 0.055)}px Arial`;
      const words = title.split(' ');
      let line = '', lines = [];
      words.forEach(w => {
        const test = line + (line ? ' ' : '') + w;
        if (ctx.measureText(test).width > canvas.width * 0.8) {
          lines.push(line);
          line = w;
        } else line = test;
      });
      if (line) lines.push(line);
      lines.slice(0, 3).forEach((l, i) => {
        ctx.fillText(l, canvas.width / 2, canvas.height * 0.75 + i * canvas.width * 0.065);
      });
    }

    return canvas.toDataURL('image/jpeg', 0.85);
  } catch (e) {
    return null;
  }
}

/**
 * Generates a backdrop fallback (landscape)
 */
function generateFallbackBackdrop(title) {
  return generateFallbackPoster(title, 1280, 720);
}

/**
 * Apply smart fallback to all movie card images on error
 */
function setupSmartImageFallbacks() {
  // Intercept all img onerror globally with our generated fallbacks
  document.addEventListener('error', function(e) {
    const img = e.target;
    if (img.tagName !== 'IMG') return;
    if (img.dataset.fallbackApplied) return; // prevent infinite loop
    img.dataset.fallbackApplied = 'true';

    const isBackdrop = img.closest('.modal-hero') || img.closest('.hero-banner') || img.classList.contains('preview-backdrop');
    // Get title from data-title attr, alt text, or nearby card-title element
    const titleEl = img.closest('[data-title]');
    const cardTitleEl = img.closest('.movie-card')?.querySelector('.card-title');
    const title = (titleEl ? titleEl.dataset.title : '') || img.alt || (cardTitleEl ? cardTitleEl.textContent.trim() : '') || '';

    const fallback = isBackdrop
      ? generateFallbackBackdrop(title)
      : generateFallbackPoster(title);

    if (fallback) {
      img.src = fallback;
    } else {
      img.src = FALLBACK_IMG;
    }
  }, true);
}

/* ══════════════════════════════════════════════════════════════
   2. SKELETON LOADING CARDS
   ══════════════════════════════════════════════════════════════ */

/**
 * Returns HTML for N skeleton cards
 */
function skeletonCardsHTML(count, isCW) {
  const cls = isCW ? 'skeleton-card skeleton-cw' : 'skeleton-card';
  return Array.from({ length: count || 6 }, () => `
    <div class="${cls}" aria-hidden="true">
      <div class="sk-poster"></div>
      <div class="sk-title"></div>
      <div class="sk-meta"></div>
    </div>
  `).join('');
}

/**
 * Show skeletons in a track while loading, then replace
 */
function renderRowWithSkeleton(trackId, movies, delay) {
  const track = document.getElementById(trackId + '-track');
  if (!track) return;

  // Show 8 skeleton cards immediately
  track.innerHTML = skeletonCardsHTML(8);

  setTimeout(() => {
    if (typeof cardHTML === 'undefined') return; // safety
    const list = (movies && movies.length) ? movies : (window.MOVIES || []);
    track.innerHTML = list.slice(0, 10).map(m => cardHTML(m)).join('');
  }, delay || 180);
}

/**
 * Patch the original renderRow to use skeletons
 * Called after DOM is ready
 */
function patchRenderRowWithSkeletons() {
  if (typeof renderRow !== 'function') {
    // script.js may not have bootstrapped yet — retry once after a short delay
    setTimeout(patchRenderRowWithSkeletons, 200);
    return;
  }
  if (window.renderRow && window.renderRow._skeletonPatched) return;
  const originalRenderRow = renderRow;
  window.renderRow = function(trackId, movies) {
    // trackId is the full element ID (e.g. 'trending-track') — do NOT append '-track'
    const track = document.getElementById(trackId);
    if (!track) return originalRenderRow(trackId, movies);

    // Insert skeletons first
    track.innerHTML = skeletonCardsHTML(8);

    // Then populate with a staggered delay for visual effect
    const staggerMs = Math.random() * 80 + 350; // ≥350ms: outlasts VirtualRow's internal 300ms setTimeout
    setTimeout(() => {
      originalRenderRow(trackId, movies);
      // Kick lazy-image observer after real cards are stamped
      if (typeof sfObserveLazyImages === 'function') sfObserveLazyImages(track);
    }, staggerMs);
  };
  window.renderRow._skeletonPatched = true;
}

/* ══════════════════════════════════════════════════════════════
   3. TOUCH SWIPE GESTURES (mobile row swiping)
   ══════════════════════════════════════════════════════════════ */

function setupTouchSwipeGestures() {
  // Enable smooth momentum scrolling for all .cards-track elements
  // Add touch event tracking for swipe feedback
  document.addEventListener('touchstart', function(e) {
    const track = e.target.closest('.cards-track');
    if (!track) return;
    track._touchStartX = e.touches[0].clientX;
    track._touchStartY = e.touches[0].clientY;
    track._startScrollLeft = track.scrollLeft;
  }, { passive: true });

  document.addEventListener('touchmove', function(e) {
    const track = e.target.closest('.cards-track');
    if (!track || track._touchStartX === undefined) return;

    const dx = track._touchStartX - e.touches[0].clientX;
    const dy = Math.abs(track._touchStartY - e.touches[0].clientY);

    // If horizontal swipe is dominant, prevent vertical scroll
    if (Math.abs(dx) > dy && Math.abs(dx) > 8) {
      // Visual swipe momentum
      track.style.willChange = 'transform';
    }
  }, { passive: true });

  document.addEventListener('touchend', function(e) {
    const track = e.target.closest('.cards-track');
    if (!track || track._touchStartX === undefined) return;

    const dx = track._touchStartX - e.changedTouches[0].clientX;
    track._touchStartX = undefined;
    track.style.willChange = '';

    // Snap to next card if swipe is significant
    if (Math.abs(dx) > 40) {
      const cardWidth = track.firstElementChild ? track.firstElementChild.offsetWidth + 4 : 160;
      const snapped = Math.round(track.scrollLeft / cardWidth) * cardWidth;
      track.scrollTo({ left: snapped, behavior: 'smooth' });
    }
  }, { passive: true });
}

/* ══════════════════════════════════════════════════════════════
   4. DARK / LIGHT MODE TOGGLE
   ══════════════════════════════════════════════════════════════ */

const THEME_KEY = 'sf_theme';

function initThemeToggle() {
  // Read saved preference
  const saved = localStorage.getItem(THEME_KEY) || 'dark';
  applyTheme(saved, false);

  // Inject toggle button into nav
  injectThemeToggleButton();
}

function applyTheme(theme, save) {
  document.documentElement.dataset.theme = theme;
  if (save !== false) localStorage.setItem(THEME_KEY, theme);

  // Update all toggle buttons
  document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
    btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    btn.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  });
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme || 'dark';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

function createThemeToggleBtn() {
  const btn = document.createElement('button');
  btn.className = 'theme-toggle-btn';
  const current = document.documentElement.dataset.theme || 'dark';
  btn.setAttribute('aria-label', current === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  btn.innerHTML = current === 'dark' ? '☀️ Light' : '🌙 Dark';
  btn.onclick = function() {
    toggleTheme();
    const t = document.documentElement.dataset.theme || 'dark';
    document.querySelectorAll('.theme-toggle-btn').forEach(b => {
      b.innerHTML = t === 'dark' ? '☀️ Light' : '🌙 Dark';
      b.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    });
  };
  return btn;
}

function injectThemeToggleButton() {
  // Inject into main nav
  const navRight = document.querySelector('#app .nav-right');
  if (navRight && !navRight.querySelector('.theme-toggle-btn')) {
    const btn = createThemeToggleBtn();
    navRight.insertBefore(btn, navRight.firstChild);
  }

  // Inject into landing nav
  const landingNavRight = document.querySelector('.landing-nav-right');
  if (landingNavRight && !landingNavRight.querySelector('.theme-toggle-btn')) {
    const btn = createThemeToggleBtn();
    landingNavRight.insertBefore(btn, landingNavRight.firstChild);
  }
}

// Re-inject after login (nav re-renders)
function reInjectThemeButton() {
  setTimeout(injectThemeToggleButton, 100);
}

/* ══════════════════════════════════════════════════════════════
   5. HOVER VIDEO PREVIEW POPUP
   ══════════════════════════════════════════════════════════════ */

let previewPopup = null;
let previewHoverTimer = null;
let previewCurrentId = null;
let previewProgressTimer = null;
let previewProgress = 0;

function createPreviewPopup() {
  if (previewPopup) return;
  const el = document.createElement('div');
  el.className = 'hover-preview-popup';
  el.id = 'hover-preview-popup';
  el.innerHTML = `
    <div class="preview-video-area" id="preview-video-area">
      <img class="preview-backdrop" id="preview-backdrop" src="" alt="">
      <div class="preview-play-indicator" id="preview-play-indicator">
        <svg viewBox="0 0 48 48" fill="white" xmlns="http://www.w3.org/2000/svg">
          <circle cx="24" cy="24" r="24" fill="rgba(0,0,0,0.5)"/>
          <polygon points="18,14 36,24 18,34" fill="white"/>
        </svg>
      </div>
      <div class="preview-progress" id="preview-progress"></div>
    </div>
    <div class="preview-info">
      <div class="preview-info-top">
        <div class="preview-action-btns">
          <button class="preview-btn play-btn" id="preview-play-btn" title="Play">▶</button>
          <button class="preview-btn" id="preview-list-btn" title="Add to list">+</button>
          <button class="preview-btn" id="preview-like-btn" title="Rate">👍</button>
        </div>
        <button class="preview-btn preview-chevron-btn" id="preview-more-btn" title="More Info">⌄</button>
      </div>
      <div class="preview-title" id="preview-title"></div>
      <div class="preview-meta-row">
        <span class="preview-match" id="preview-match"></span>
        <span class="preview-year" id="preview-year"></span>
        <span class="preview-rating" id="preview-rating"></span>
      </div>
      <div class="preview-genres" id="preview-genres"></div>
    </div>
  `;

  document.body.appendChild(el);
  previewPopup = el;

  // Button handlers
  el.querySelector('#preview-play-btn').onclick = (e) => {
    e.stopPropagation();
    if (previewCurrentId && window.openPlayer) openPlayer(previewCurrentId);
    hidePreview();
  };
  el.querySelector('#preview-list-btn').onclick = (e) => {
    e.stopPropagation();
    if (previewCurrentId && window.toggleMyListId) toggleMyListId(previewCurrentId, e.target);
    const btn = e.target.closest('.preview-btn');
    btn.textContent = '✓';
    btn.style.background = 'rgba(255,255,255,0.2)';
  };
  el.querySelector('#preview-like-btn').onclick = (e) => {
    e.stopPropagation();
    if (window.showToast) showToast('👍 Liked!');
  };
  el.querySelector('#preview-more-btn').onclick = (e) => {
    e.stopPropagation();
    if (previewCurrentId && window.openModal) openModal(previewCurrentId);
    hidePreview();
  };

  // Keep popup visible when hovering it
  el.addEventListener('mouseenter', () => clearTimeout(previewPopup._hideTimer));
  el.addEventListener('mouseleave', hidePreview);
}

function showPreview(movieId, cardEl) {
  if (window.innerWidth <= 768) return; // no preview on mobile

  const allMovies = [...(window.MOVIES || []), ...(window.KIDS_MOVIES || [])];
  const m = allMovies.find(x => x.id === movieId);
  if (!m) return;

  createPreviewPopup();

  // Populate content
  previewCurrentId = movieId;
  document.getElementById('preview-backdrop').src = m.backdrop || m.img;
  document.getElementById('preview-backdrop').onerror = function() {
    this.src = m.img;
  };
  document.getElementById('preview-title').textContent = m.title;
  document.getElementById('preview-match').textContent = m.match + '% Match';
  document.getElementById('preview-year').textContent = m.year;
  document.getElementById('preview-rating').textContent = m.rating;

  const genres = document.getElementById('preview-genres');
  genres.innerHTML = (m.genre || []).slice(0, 3).map(g =>
    `<span class="preview-genre-dot">${g}</span>`
  ).join('');

  // Update list button state
  const listBtn = previewPopup.querySelector('#preview-list-btn');
  if (window.state && window.state.myList && window.state.myList.includes(movieId)) {
    listBtn.textContent = '✓';
  } else {
    listBtn.textContent = '+';
    listBtn.style.background = '';
  }

  // Position popup near card
  positionPreviewPopup(cardEl);
  previewPopup.classList.add('visible');

  // Start animated progress bar (simulates "clip playing")
  startPreviewProgress();
}

function positionPreviewPopup(cardEl) {
  if (!previewPopup || !cardEl) return;

  const rect = cardEl.getBoundingClientRect();
  const popupWidth = 320;
  const popupHeight = 300; // estimated
  const margin = 8;

  let left = rect.left + rect.width / 2 - popupWidth / 2;
  let top = rect.bottom + margin;

  // Clamp to viewport
  if (left < margin) left = margin;
  if (left + popupWidth > window.innerWidth - margin) left = window.innerWidth - popupWidth - margin;
  if (top + popupHeight > window.innerHeight - margin) top = rect.top - popupHeight - margin;

  previewPopup.style.left = left + 'px';
  previewPopup.style.top = top + 'px';
}

function hidePreview() {
  if (!previewPopup) return;
  clearTimeout(previewHoverTimer);
  clearInterval(previewProgressTimer);
  previewProgress = 0;

  previewPopup._hideTimer = setTimeout(() => {
    if (previewPopup) previewPopup.classList.remove('visible');
    previewCurrentId = null;
  }, 120);
}

function startPreviewProgress() {
  clearInterval(previewProgressTimer);
  previewProgress = 0;
  const bar = document.getElementById('preview-progress');
  if (!bar) return;
  bar.style.width = '0%';

  previewProgressTimer = setInterval(() => {
    previewProgress += 1;
    if (bar) bar.style.width = previewProgress + '%';
    if (previewProgress >= 100) {
      clearInterval(previewProgressTimer);
    }
  }, 80); // 8 second clip simulation
}

/**
 * Attach hover preview listeners to movie cards
 * Uses event delegation on the container
 */
function setupHoverPreviews() {
  if (window.innerWidth <= 768) return;

  document.addEventListener('mouseenter', function(e) {
    const card = e.target.closest('.movie-card');
    if (!card) return;

    // Get movie id from onclick attribute
    const onclick = card.getAttribute('onclick') || '';
    const match = onclick.match(/openModal\((\d+)\)/);
    if (!match) return;

    const movieId = parseInt(match[1]);
    clearTimeout(previewHoverTimer);

    previewHoverTimer = setTimeout(() => {
      showPreview(movieId, card);
    }, 900); // 900ms hover delay

  }, true);

  document.addEventListener('mouseleave', function(e) {
    const card = e.target.closest('.movie-card');
    if (!card) return;

    // Don't cancel if moving to popup
    clearTimeout(previewHoverTimer);

    // Give a short grace period to move to the popup
    setTimeout(() => {
      if (!previewPopup || !previewPopup.matches(':hover')) {
        hidePreview();
      }
    }, 150);
  }, true);

  // Cancel on scroll
  window.addEventListener('scroll', hidePreview, { passive: true });
  document.querySelectorAll('.cards-track').forEach(track => {
    track.addEventListener('scroll', hidePreview, { passive: true });
  });
}

/* Re-attach scroll listeners when new rows are rendered */
const _origSetupHoverPreviews = setupHoverPreviews;
function refreshHoverPreviewScrollListeners() {
  document.querySelectorAll('.cards-track').forEach(track => {
    if (!track._hasPreviewScrollListener) {
      track.addEventListener('scroll', hidePreview, { passive: true });
      track._hasPreviewScrollListener = true;
    }
  });
}

/* ══════════════════════════════════════════════════════════════
   6. BETTER HERO BANNER — enhanced gradient + genre tags + match
   ══════════════════════════════════════════════════════════════ */

/**
 * Patch the existing renderHero function to inject genre tags
 * and match score into the hero content.
 */
function patchRenderHero() {
  // We hook into the DOMSubtreeModified / MutationObserver on #hero-content
  const heroContent = document.getElementById('hero-content');
  if (!heroContent) return;

  const observer = new MutationObserver(() => {
    // Reset the enhanced flag so the next slide gets its tags/match bar injected
    const hc = document.getElementById('hero-content');
    if (hc) hc.dataset.enhanced = '';
    enhanceHeroContent();
  });

  observer.observe(heroContent, { childList: true, subtree: false });
  // Also run once immediately
  setTimeout(enhanceHeroContent, 50);
}

function enhanceHeroContent() {
  const heroContent = document.getElementById('hero-content');
  if (!heroContent || heroContent.dataset.enhanced === 'true') return;

  // Find the hero title to identify current movie
  const titleEl = heroContent.querySelector('.hero-title');
  if (!titleEl) return;

  const title = titleEl.textContent.trim();
  const allMovies = window.MOVIES || [];
  const movie = allMovies.find(m => m.title === title);
  if (!movie) return;

  heroContent.dataset.enhanced = 'true';

  // Mark for re-processing on next hero change
  const resetEnhanced = () => { heroContent.dataset.enhanced = ''; };

  // 1. Inject genre tags after the hero-series-badge
  const existingGenreTags = heroContent.querySelector('.hero-genre-tags');
  if (!existingGenreTags) {
    const genreTagsHTML = buildHeroGenreTags(movie.genre || []);
    const seriesBadge = heroContent.querySelector('.hero-series-badge');
    if (seriesBadge) {
      seriesBadge.insertAdjacentHTML('afterend', genreTagsHTML);
    }
  }

  // 2. Inject enhanced match score + year row before description
  const desc = heroContent.querySelector('.hero-desc');
  if (desc && !heroContent.querySelector('.hero-info-row')) {
    const infoRowHTML = `
      <div class="hero-info-row">
        <span class="hero-match-score">
          ${buildMatchBarMini(movie.match)}
          ${movie.match}% Match
        </span>
        <span class="hero-year-badge">${movie.year}</span>
        <span class="hero-rating-badge">${movie.rating}</span>
        ${movie.seasons && movie.seasons !== 'Movie' ? `<span class="hero-year-badge">${movie.seasons}</span>` : ''}
      </div>
    `;
    desc.insertAdjacentHTML('beforebegin', infoRowHTML);
  }

  // 3. Enhance the gradient overlay on the banner
  const banner = document.getElementById('hero-banner');
  if (banner && movie.backdrop) {
    banner.style.backgroundImage = `
      linear-gradient(to right, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0.15) 70%, transparent 85%),
      linear-gradient(to top, rgba(0,0,0,0.98) 0%, rgba(0,0,0,0.7) 10%, rgba(0,0,0,0.3) 35%, transparent 65%),
      linear-gradient(to bottom, rgba(0,0,0,0.5) 0%, transparent 12%),
      url('${movie.backdrop}')
    `;
  }
}

function buildHeroGenreTags(genres) {
  const colorMap = {
    'Action': 'genre-action', 'Thriller': 'genre-action',
    'Drama': 'genre-drama', 'Romance': 'genre-drama',
    'Sci-Fi': 'genre-sci-fi', 'Fantasy': 'genre-sci-fi',
    'Horror': 'genre-horror',
    'Comedy': 'genre-comedy', 'Musical': 'genre-comedy'
  };

  const tags = genres.slice(0, 4).map(g => {
    const cls = colorMap[g] || '';
    return `<span class="hero-genre-tag ${cls}">${g}</span>`;
  }).join('');

  return `<div class="hero-genre-tags">${tags}</div>`;
}

function buildMatchBarMini(match) {
  const filled = Math.round(match / 20); // 1-5 bars
  const bars = Array.from({ length: 5 }, (_, i) =>
    `<span class="${i < filled ? 'filled' : ''}"></span>`
  ).join('');
  return `<span class="match-bar-mini">${bars}</span>`;
}

/* ══════════════════════════════════════════════════════════════
   INITIALIZATION — wire everything up
   ══════════════════════════════════════════════════════════════ */

function initUIEnhancements() {
  // 1. Smart image fallbacks
  setupSmartImageFallbacks();

  // 2. Skeleton cards — patch renderRow
  patchRenderRowWithSkeletons();

  // 3. Touch swipe gestures
  setupTouchSwipeGestures();

  // 4. Theme toggle
  initThemeToggle();

  // 5. Hover previews (desktop only)
  if (window.innerWidth > 768) {
    setupHoverPreviews();
  }

  // 6. Hero banner enhancement
  patchRenderHero();

  // FIX Bug#4: Store the interval reference so it can be cleared. The original code ran
  // this enhancement loop forever even when the user navigated away from home, burning
  // CPU on sections that don't have a hero banner. Now the loop checks currentAppSection
  // and only does work when the hero is actually visible.
  window._heroEnhanceInterval = setInterval(() => {
    if (typeof window.currentAppSection === 'undefined' || window.currentAppSection === 'home') {
      // Do NOT clear dataset.enhanced here — enhanceHeroContent itself resets it
      // when hero content changes (via the resetEnhanced observer inside the function).
      // Clearing it unconditionally caused duplicate injections every 800ms.
      enhanceHeroContent();
    }
  }, 800);

  // Re-inject theme button when nav changes (e.g. after login)
  const navObs = new MutationObserver(injectThemeToggleButton);
  const navRight = document.querySelector('.nav-right');
  if (navRight) navObs.observe(navRight, { childList: true });

  // Refresh scroll listeners for hover previews after rows render
  const homeObs = new MutationObserver(refreshHoverPreviewScrollListeners);
  const homeContent = document.querySelector('.home-content-wrap');
  if (homeContent) homeObs.observe(homeContent, { childList: true, subtree: true });

  console.log('[StreamFlix UI] ✅ All 6 UI enhancements active');
}

// Boot when DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initUIEnhancements);
} else {
  // DOM already loaded
  setTimeout(initUIEnhancements, 100);
}

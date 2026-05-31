/* ================================================================
   StreamFlix — ui.js
   Performance module:
     1. Intersection Observer — lazy-load images when near viewport
     2. Virtualized rows — only render cards in/near the viewport
   ================================================================ */
'use strict';

// ── 1. INTERSECTION OBSERVER — LAZY IMAGE LOADING ────────────────
// Replaces native loading="lazy" with an IO-based approach that also
// handles dynamically-inserted cards and gives us a fade-in effect.

const SF_IO_OPTIONS = {
  root: null,           // viewport
  rootMargin: '600px',  // start loading 600px before element enters view
  threshold: 0,
};

// Rewrite image.tmdb.org URLs through images.weserv.nl proxy so they always load
// in the browser regardless of origin restrictions.
function sfProxyImg(url) {
  if (url && url.includes('weserv.nl')) return url; // already proxied
  if (!url || !url.includes('image.tmdb.org')) return url;
  const stripped = url.replace(/^https?:\/\//, '');
  return 'https://images.weserv.nl/?url=' + stripped + '&w=500&output=webp&q=85';
}

const sfImgObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    const img = entry.target;
    if (img.dataset.src) {
      // Local images don't need proxy
      img.src = img.dataset.src.startsWith('images/') ? img.dataset.src : sfProxyImg(img.dataset.src);
      img.removeAttribute('data-src');
      img.classList.add('sf-img-loaded');
    }
    sfImgObserver.unobserve(img);
  });
}, SF_IO_OPTIONS);

/**
 * Observe all images with data-src inside a container.
 * Call after inserting new cards into the DOM.
 */
function sfObserveLazyImages(container) {
  const imgs = (container || document).querySelectorAll('img[data-src]');
  imgs.forEach(img => {
    // Rewrite TMDB URLs through proxy before the IO fires
    if (img.dataset.src) img.dataset.src = sfProxyImg(img.dataset.src);
    // Local images: always load immediately, no lazy needed
    if (img.dataset.src && img.dataset.src.startsWith('images/')) {
      img.src = img.dataset.src;
      img.removeAttribute('data-src');
      img.classList.add('sf-img-loaded');
      return;
    }
    // If image is already in or near the viewport, load immediately
    const rect = img.getBoundingClientRect();
    if (rect.top < window.innerHeight + 1200) {
      img.src = img.dataset.src;
      img.removeAttribute('data-src');
      img.classList.add('sf-img-loaded');
    } else {
      sfImgObserver.observe(img);
    }
  });
}

/**
 * Build a lazy-image <img> tag for use in card HTML strings.
 * Uses data-src instead of src so the IO picks it up.
 * A tiny inline SVG placeholder keeps layout stable.
 */
function sfLazyImg(src, alt, cls, fallback) {
  const placeholder = 'data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'500\' height=\'750\'%3E%3Crect width=\'100%25\' height=\'100%25\' fill=\'%23222\'/%3E%3C/svg%3E';
  const fbSrc = fallback || 'https://placehold.co/500x750/141414/e50914?text=StreamFlix';
  const clsAttr = cls ? ` class="${cls} sf-lazy"` : ' class="sf-lazy"';
  return `<img${clsAttr} src="${placeholder}" data-src="${src}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer" onerror="this.src='${fbSrc}'" decoding="async">`;
}


// ── 2. VIRTUALIZED ROW RENDERER ───────────────────────────────────
// For rows with many cards, only render cards that are within or
// near the horizontal scroll viewport. Re-renders on scroll/resize.

const CARD_WIDTH_APPROX = 180; // px — approximate card width + gap
const VISIBLE_BUFFER    = 3;   // extra cards to render each side

/**
 * A VirtualRow manages one cards-track element.
 * It receives the full array of movie objects and only stamps
 * HTML for the slice that's currently scrolled into view.
 */
class VirtualRow {
  constructor(trackEl, movies, renderCardFn) {
    this.track      = trackEl;
    this.movies     = movies;
    this.renderCard = renderCardFn;
    this.rendered   = new Set(); // indices already in DOM
    this._stub();

    this.track.addEventListener('scroll', () => this._update(), { passive: true });
    sfRowResizeObserver.observe(this.track.parentElement);
    this._rowEntry = this.track;
  }

  /** Create empty stub divs to maintain scroll-width layout */
  _stub() {
    const total = this.movies.length;
    this.track.style.setProperty('--sf-virtual-count', total);
    // We'll use actual cards as stubs; only re-render on first call
    this._update();
    // Re-render after layout is available (layout may be 0 on first call)
    requestAnimationFrame(() => { this._update(); sfObserveLazyImages(this.track); });
    setTimeout(() => { this._update(); sfObserveLazyImages(this.track); }, 300);
  }

  _update() {
    const containerW = this.track.parentElement?.offsetWidth || window.innerWidth;
    const scrollLeft = this.track.scrollLeft;
    const cardW      = CARD_WIDTH_APPROX;

    const firstVisible = Math.max(0, Math.floor(scrollLeft / cardW) - VISIBLE_BUFFER);
    const lastVisible  = Math.min(
      this.movies.length - 1,
      Math.ceil((scrollLeft + containerW) / cardW) + VISIBLE_BUFFER
    );

    // Render newly-visible cards
    for (let i = firstVisible; i <= lastVisible; i++) {
      if (!this.rendered.has(i)) {
        this._renderCard(i);
      }
    }

    // After render, kick off lazy-image observer for new images
    sfObserveLazyImages(this.track);
  }

  _renderCard(index) {
    const m = this.movies[index];
    if (!m) return;

    // Check if a placeholder for this index already exists
    const existing = this.track.querySelector(`[data-vindex="${index}"]`);
    if (existing) {
      existing.outerHTML = this._wrapCard(index, this.renderCard(m));
    } else {
      // Insert in correct position
      const cards = this.track.children;
      const html  = this._wrapCard(index, this.renderCard(m));
      if (index >= cards.length) {
        this.track.insertAdjacentHTML('beforeend', html);
      } else {
        cards[index]?.insertAdjacentHTML('beforebegin', html);
      }
    }
    this.rendered.add(index);
  }

  _wrapCard(index, cardHtml) {
    return `<div data-vindex="${index}" class="sf-vcard-slot">${cardHtml}</div>`;
  }

  /** Called when the movies list changes (e.g. filter) */
  refresh(movies) {
    this.movies  = movies;
    this.rendered.clear();
    this.track.innerHTML = '';
    this._update();
  }
}

// Shared ResizeObserver to re-render virtual rows on layout change
const sfVirtualRows = new Map(); // trackId → VirtualRow instance

const sfRowResizeObserver = new ResizeObserver(() => {
  sfVirtualRows.forEach(vr => vr._update());
});

/**
 * Create (or refresh) a virtualized row.
 * Replaces the simple renderRow() for home-page track rows.
 *
 * @param {string}   trackId   — id of the .cards-track element
 * @param {Array}    movies    — array of movie objects
 * @param {Function} cardFn   — function(movie) → HTML string
 */
function sfVirtualRow(trackId, movies, cardFn) {
  const track = document.getElementById(trackId);
  if (!track) return;

  if (sfVirtualRows.has(trackId)) {
    sfVirtualRows.get(trackId).refresh(movies);
  } else {
    const vr = new VirtualRow(track, movies, cardFn);
    sfVirtualRows.set(trackId, vr);
  }
}

/**
 * Observe a section container and lazy-render its content rows
 * only when the section scrolls into the viewport.
 * Pass a callback that will populate the section's rows.
 */
const sfSectionObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    const el = entry.target;
    if (el._sfSectionInit) return;
    el._sfSectionInit = true;
    if (typeof el._sfRenderFn === 'function') el._sfRenderFn();
    sfSectionObserver.unobserve(el);
  });
}, { rootMargin: '800px', threshold: 0 });

/**
 * Defer rendering of a row until its section enters the viewport.
 * @param {string}   sectionId — id of the section wrapper
 * @param {Function} renderFn  — render callback
 */
function sfDeferSection(sectionId, renderFn) {
  const el = document.getElementById(sectionId);
  if (!el) { renderFn(); return; }
  // Render immediately - more reliable than IO for local file:// and avoids blank rows
  renderFn();
  // Also observe in case a refresh is needed
  el._sfSectionInit = true;
  el._sfRenderFn = renderFn;
}


// ── 3. PWA / SERVICE WORKER REGISTRATION ─────────────────────────

function sfRegisterSW() {
  // FIX 6: Service workers are blocked on file:// protocol — skip registration silently
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') {
    console.info('[StreamFlix] Service Worker skipped: file:// protocol not supported. Serve via http:// for PWA features.');
    return;
  }
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then(reg => {
        console.log('[StreamFlix] Service Worker registered, scope:', reg.scope);

        // Check for updates every 30 min
        setInterval(() => reg.update(), 30 * 60 * 1000);

        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          newWorker?.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              sfShowUpdateBanner();
            }
          });
        });
      })
      .catch(err => console.warn('[StreamFlix] SW registration failed:', err));
  });
}

function sfShowUpdateBanner() {
  const banner = document.createElement('div');
  banner.id = 'sf-update-banner';
  banner.innerHTML = `
    <span>🎬 StreamFlix update available!</span>
    <button onclick="window.location.reload()">Refresh</button>
    <button onclick="this.parentElement.remove()">✕</button>
  `;
  banner.style.cssText = `
    position:fixed;bottom:80px;left:50%;transform:translateX(-50%);
    background:#e50914;color:#fff;padding:12px 20px;border-radius:8px;
    display:flex;align-items:center;gap:12px;z-index:9999;
    box-shadow:0 4px 20px rgba(0,0,0,0.5);font-size:14px;font-weight:600;
  `;
  banner.querySelectorAll('button').forEach(b => {
    b.style.cssText = 'background:rgba(255,255,255,0.2);border:none;color:#fff;padding:6px 12px;border-radius:4px;cursor:pointer;font-weight:600;';
  });
  document.body.appendChild(banner);
}

// ── 4. PWA INSTALL PROMPT ─────────────────────────────────────────
let sfInstallPrompt = null;

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  sfInstallPrompt = e;
  sfShowInstallButton();
});

function sfShowInstallButton() {
  // Only show once per session
  if (sessionStorage.getItem('sf_install_dismissed')) return;

  const btn = document.createElement('button');
  btn.id = 'sf-install-btn';
  btn.innerHTML = '📲 Install StreamFlix App';
  btn.style.cssText = `
    position:fixed;bottom:24px;right:24px;z-index:9000;
    background:linear-gradient(135deg,#e50914,#b20710);
    color:#fff;border:none;padding:12px 20px;border-radius:24px;
    font-size:14px;font-weight:700;cursor:pointer;
    box-shadow:0 4px 16px rgba(229,9,20,0.5);
    display:flex;align-items:center;gap:8px;
    animation:sfInstallPulse 2s ease-in-out infinite;
  `;
  btn.onclick = async () => {
    if (!sfInstallPrompt) return;
    sfInstallPrompt.prompt();
    const { outcome } = await sfInstallPrompt.userChoice;
    console.log('[StreamFlix] Install outcome:', outcome);
    sfInstallPrompt = null;
    btn.remove();
    sessionStorage.setItem('sf_install_dismissed', '1');
  };

  // Dismiss X
  const x = document.createElement('span');
  x.innerHTML = '✕';
  x.style.cssText = 'margin-left:6px;opacity:0.7;font-size:12px;';
  x.onclick = (e) => {
    e.stopPropagation();
    btn.remove();
    sessionStorage.setItem('sf_install_dismissed', '1');
  };
  btn.appendChild(x);
  document.body.appendChild(btn);

  // Add pulse animation
  if (!document.getElementById('sf-install-style')) {
    const style = document.createElement('style');
    style.id = 'sf-install-style';
    style.textContent = `
      @keyframes sfInstallPulse {
        0%,100% { transform: scale(1); box-shadow: 0 4px 16px rgba(229,9,20,.5); }
        50%      { transform: scale(1.04); box-shadow: 0 6px 24px rgba(229,9,20,.7); }
      }
      .sf-lazy { transition: opacity .3s ease; opacity: 0; }
      .sf-img-loaded { opacity: 1; }
      img[data-src] { opacity: 0; }
      img:not([data-src]) { opacity: 1; transition: opacity .3s ease; }
    `;
    document.head.appendChild(style);
  }
}

window.addEventListener('appinstalled', () => {
  document.getElementById('sf-install-btn')?.remove();
  console.log('[StreamFlix] App installed successfully!');
});

// ── INIT ──────────────────────────────────────────────────────────
sfRegisterSW();

// Observe all existing lazy images once DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => sfObserveLazyImages());
} else {
  sfObserveLazyImages();
}


// ── 5. OFFLINE INDICATOR ──────────────────────────────────────────
(function() {
  const badge = document.createElement('div');
  badge.className = 'sf-offline-badge';
  badge.textContent = '📡 You\'re offline — showing cached content';
  document.body?.appendChild(badge) || document.addEventListener('DOMContentLoaded', () => document.body.appendChild(badge));

  function updateOnlineStatus() {
    document.body?.classList.toggle('offline', !navigator.onLine);
  }
  window.addEventListener('online',  updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);
  updateOnlineStatus();
})();

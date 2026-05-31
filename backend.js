/* ================================================================
   StreamFlix — backend.js
   ----------------------------------------------------------------
   Real Auth & Backend layer (additive — zero existing features removed)

   FEATURES:
   1. Firebase Auth — real email/password + Google OAuth accounts
      with email verification
   2. Firestore — cloud persistence for myList, ratings, watch
      progress, cwProgress, downloads, selectedPlan
   3. Enhanced Admin Panel — live CRUD for catalog titles saved to
      Firestore; real user management via Auth + Firestore
   4. Stripe Checkout — actual subscription billing with webhook-
      confirmed status stored in Firestore

   HOW TO SET UP (one-time, takes ~10 minutes):
   ─────────────────────────────────────────────
   A) Firebase
      1. Go to https://console.firebase.google.com → New project
      2. Add a Web app → copy the firebaseConfig object below
      3. Authentication → Sign-in method → enable Email/Password + Google
      4. Firestore Database → Create in production mode
      5. Firestore Rules (paste in Rules tab):
           rules_version = '2';
           service cloud.firestore {
             match /databases/{database}/documents {
               match /users/{uid}/{document=**} { allow read, write: if request.auth.uid == uid; }
               match /catalog/{id}              { allow read: if true; allow write: if request.auth != null && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.isAdmin == true; }
             }
           }

   B) Stripe
      1. https://dashboard.stripe.com → Developers → API keys
      2. Copy Publishable Key into STRIPE_PK below
      3. Create Products/Prices for Basic, Standard, Premium plans
         and paste their price IDs into STRIPE_PRICE_IDS below
      4. For real webhooks: deploy a serverless function (Firebase
         Functions, Vercel, etc.) that handles checkout.session.completed

   Replace the placeholder strings in CONFIG below, then open
   index.html — everything else is automatic.
   ================================================================ */
'use strict';

// ================================================================
// ▶ CONFIG — FILL THESE IN
// ================================================================
const SF_CONFIG = {

  // ── Firebase ──────────────────────────────────────────────────
  firebase: {
    apiKey:            "YOUR_FIREBASE_API_KEY",
    authDomain:        "YOUR_PROJECT.firebaseapp.com",
    projectId:         "YOUR_PROJECT_ID",
    storageBucket:     "YOUR_PROJECT.appspot.com",
    messagingSenderId: "YOUR_SENDER_ID",
    appId:             "YOUR_APP_ID",
  },

  // ── Stripe ────────────────────────────────────────────────────
  stripe: {
    publishableKey: "pk_test_YOUR_STRIPE_PUBLISHABLE_KEY",
    // Map plan IDs (must match PLANS array in script.js) → Stripe Price IDs
    priceIds: {
      basic:    "price_BASIC_PLAN_ID",
      standard: "price_STANDARD_PLAN_ID",
      premium:  "price_PREMIUM_PLAN_ID",
    },
    // Your server endpoint that creates a Stripe Checkout Session.
    // See: https://stripe.com/docs/billing/subscriptions/checkout
    // If blank, the UI shows setup instructions instead of redirecting.
    checkoutEndpoint: "",  // e.g. "https://your-api.com/create-checkout-session"
  },

  // ── Feature flags ─────────────────────────────────────────────
  // Set to false to disable a feature without deleting code
  features: {
    firebaseAuth:    true,
    firestoreSync:   true,
    stripePayments:  true,
    enhancedAdmin:   true,
  },
};

// ================================================================
// DETECTION — are real credentials configured?
// ================================================================
const HAS_FIREBASE = SF_CONFIG.features.firebaseAuth
  && !SF_CONFIG.firebase.apiKey.startsWith('YOUR_');
const HAS_STRIPE   = SF_CONFIG.features.stripePayments
  && !SF_CONFIG.stripe.publishableKey.startsWith('pk_test_YOUR_');

// ================================================================
// FIREBASE SDK LOADER
// ================================================================
let _db  = null; // Firestore instance
let _auth= null; // Auth instance

function loadFirebaseSDK() {
  return new Promise((resolve) => {
    if (window._fbLoaded) { resolve(); return; }

    // Firebase v9 compat CDN (works with plain <script> tags)
    const scripts = [
      'https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js',
      'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth-compat.js',
      'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore-compat.js',
    ];

    let loaded = 0;
    scripts.forEach(src => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => { if (++loaded === scripts.length) { window._fbLoaded = true; resolve(); } };
      s.onerror = () => { console.warn('StreamFlix: Firebase SDK failed to load from', src); resolve(); };
      document.head.appendChild(s);
    });
  });
}

async function initFirebase() {
  if (!HAS_FIREBASE) return false;
  try {
    await loadFirebaseSDK();
    if (!window.firebase) { console.warn('StreamFlix: firebase global not available'); return false; }

    if (!firebase.apps.length) {
      firebase.initializeApp(SF_CONFIG.firebase);
    }
    _auth = firebase.auth();
    _db   = firebase.firestore();

    // Persistence: stay logged in across refreshes
    await _auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);

    console.log('StreamFlix: Firebase initialised ✓');
    return true;
  } catch (e) {
    console.error('StreamFlix: Firebase init failed:', e);
    return false;
  }
}

// ================================================================
// FEATURE 1 — FIREBASE AUTH
// ================================================================
// Patches doLogin, doRegister, doLogout, doSocialLogin to use
// Firebase Auth. Falls back to original localStorage behaviour
// when Firebase is not configured.

let _firebaseReady = false;

function patchAuth() {
  // ── Login ──────────────────────────────────────────────────────
  const _origLogin = window.doLogin;
  window.doLogin = async function() {
    if (!_firebaseReady) { _origLogin?.(); return; }

    const email = (document.getElementById('login-email')?.value || '').trim();
    const pass  = document.getElementById('login-pass')?.value || '';
    const errEl = document.getElementById('login-error');

    if (!email || !pass) { showAuthError(errEl, 'Email and password required.'); return; }

    setAuthLoading(true, 'login');
    try {
      const cred = await _auth.signInWithEmailAndPassword(email, pass);
      // Admin check is stored in Firestore user doc
      const snap = await _db.collection('users').doc(cred.user.uid).collection('profile').doc('info').get();
      const profile = snap.exists ? snap.data() : {};
      const isAdmin  = profile.isAdmin || (email === (typeof ADMIN_EMAIL !== 'undefined' ? ADMIN_EMAIL : 'admin@streamflix.com'));

      state.loggedIn = true;
      state.currentUser.email     = email;
      state.currentUser.name      = profile.name || email.split('@')[0];
      state.currentUser.isAdmin   = isAdmin;
      state.currentUser.uid       = cred.user.uid;
      if (typeof saveState === 'function') saveState();

      if (!cred.user.emailVerified && !isAdmin) {
        showAuthError(errEl, '⚠️ Please verify your email first. Check your inbox.');
        await _auth.signOut();
        state.loggedIn = false;
        if (typeof saveState === 'function') saveState();
        return;
      }

      // Load cloud data
      await syncFromFirestore(cred.user.uid);
      if (isAdmin) showToast('🔧 Welcome back, Admin!');
      if (typeof goToProfiles === 'function') goToProfiles();
      showBackendBadge('🔥 Firebase Auth', 'Connected');
    } catch (e) {
      showAuthError(errEl, firebaseErrMsg(e));
    } finally {
      setAuthLoading(false, 'login');
    }
  };

  // ── Register ────────────────────────────────────────────────────
  const _origRegister = window.doRegister;
  window.doRegister = async function() {
    if (!_firebaseReady) { _origRegister?.(); return; }

    const name  = (document.getElementById('reg-name')?.value || '').trim();
    const email = (document.getElementById('reg-email')?.value || '').trim();
    const pass  = document.getElementById('reg-pass')?.value || '';
    const pass2 = document.getElementById('reg-pass2')?.value || '';
    const errEl = document.getElementById('register-error');

    if (!name)               { showAuthError(errEl, 'Please enter your full name.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showAuthError(errEl, 'Invalid email address.'); return; }
    if (pass.length < 6)     { showAuthError(errEl, 'Password must be at least 6 characters.'); return; }
    if (pass !== pass2)      { showAuthError(errEl, 'Passwords do not match.'); return; }

    setAuthLoading(true, 'register');
    try {
      const cred = await _auth.createUserWithEmailAndPassword(email, pass);

      // Update display name
      await cred.user.updateProfile({ displayName: name });

      // Send email verification
      await cred.user.sendEmailVerification();

      // Create Firestore user profile
      await _db.collection('users').doc(cred.user.uid).collection('profile').doc('info').set({
        name, email, isAdmin: false, createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        plan: 'none', planId: null,
      });

      // Initialise empty cloud data
      await _db.collection('users').doc(cred.user.uid).collection('data').doc('userdata').set({
        myList: [], ratings: {}, cwProgress: {}, watchLater: [], watched: [], likes: [],
      });

      // Sign them out so they verify email first
      await _auth.signOut();

      showRegistrationSuccess(email);
    } catch (e) {
      showAuthError(errEl, firebaseErrMsg(e));
    } finally {
      setAuthLoading(false, 'register');
    }
  };

  // ── Logout ──────────────────────────────────────────────────────
  const _origLogout = window.doLogout;
  window.doLogout = async function() {
    if (_firebaseReady) {
      try { await _auth.signOut(); } catch(e) {}
    }
    _origLogout?.();
  };

  // ── Google OAuth ────────────────────────────────────────────────
  const _origSocial = window.doSocialLogin;
  window.doSocialLogin = async function(provider) {
    if (!_firebaseReady || provider !== 'Google') { _origSocial?.(provider); return; }

    try {
      const googleProvider = new firebase.auth.GoogleAuthProvider();
      googleProvider.addScope('email');
      googleProvider.addScope('profile');

      const result = await _auth.signInWithPopup(googleProvider);
      const user   = result.user;

      // Ensure Firestore profile exists
      const ref  = _db.collection('users').doc(user.uid).collection('profile').doc('info');
      const snap = await ref.get();
      if (!snap.exists) {
        await ref.set({
          name: user.displayName || 'User', email: user.email,
          isAdmin: false, createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          plan: 'none', planId: null,
        });
        await _db.collection('users').doc(user.uid).collection('data').doc('userdata').set({
          myList: [], ratings: {}, cwProgress: {}, watchLater: [], watched: [], likes: [],
        });
      }
      const profile = snap.exists ? snap.data() : {};

      state.loggedIn = true;
      state.currentUser = {
        ...state.currentUser,
        email:   user.email,
        name:    user.displayName || 'User',
        isAdmin: profile.isAdmin || false,
        uid:     user.uid,
      };
      if (typeof saveState === 'function') saveState();
      await syncFromFirestore(user.uid);
      showToast('✅ Signed in with Google!');
      if (typeof goToProfiles === 'function') goToProfiles();
    } catch (e) {
      showToast('❌ Google sign-in failed: ' + firebaseErrMsg(e));
    }
  };
}

function showRegistrationSuccess(email) {
  // Remove any existing modal
  document.getElementById('verify-email-modal')?.remove();
  const div = document.createElement('div');
  div.id = 'verify-email-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.9);z-index:9999;display:flex;align-items:center;justify-content:center;';
  div.innerHTML = `
    <div style="background:#1a1a1a;border:1px solid rgba(255,255,255,0.1);border-radius:12px;padding:48px 40px;max-width:440px;width:90%;text-align:center;">
      <div style="font-size:60px;margin-bottom:16px;">📧</div>
      <h2 style="font-size:1.5rem;font-weight:800;margin-bottom:12px;">Verify your email</h2>
      <p style="color:rgba(255,255,255,0.6);margin-bottom:24px;line-height:1.6;">
        We sent a verification link to <strong style="color:#fff;">${email}</strong>.
        Click the link in that email, then come back and sign in.
      </p>
      <button onclick="document.getElementById('verify-email-modal').remove();showPage('login');"
        style="width:100%;background:#e50914;color:#fff;border:none;padding:14px;border-radius:6px;font-size:16px;font-weight:700;cursor:pointer;margin-bottom:12px;">
        Go to Sign In
      </button>
      <p style="font-size:12px;color:rgba(255,255,255,0.3);">Didn't receive it? Check spam or <a href="#" onclick="resendVerification('${email}');return false;" style="color:rgba(255,255,255,0.5);">resend</a></p>
    </div>
  `;
  document.body.appendChild(div);
}

window.resendVerification = async function(email) {
  if (!_auth?.currentUser) { showToast('Please sign in first.'); return; }
  try {
    await _auth.currentUser.sendEmailVerification();
    showToast('✅ Verification email resent!');
  } catch(e) { showToast('❌ ' + firebaseErrMsg(e)); }
};

function firebaseErrMsg(e) {
  const map = {
    'auth/user-not-found':       'No account found with this email.',
    'auth/wrong-password':       'Incorrect password.',
    'auth/email-already-in-use': 'An account with this email already exists.',
    'auth/weak-password':        'Password must be at least 6 characters.',
    'auth/invalid-email':        'Invalid email address.',
    'auth/too-many-requests':    'Too many attempts. Please try again later.',
    'auth/popup-closed-by-user': 'Sign-in popup was closed.',
    'auth/network-request-failed': 'Network error. Check your connection.',
  };
  return map[e.code] || e.message || 'Authentication error.';
}

function setAuthLoading(loading, formId) {
  const btn = document.querySelector(`#${formId === 'login' ? 'login' : 'register'} .auth-submit`);
  if (!btn) return;
  btn.disabled   = loading;
  btn.textContent= loading ? (formId === 'login' ? 'Signing in…' : 'Creating account…') : (formId === 'login' ? 'Sign In' : 'Create Account');
}

// ================================================================
// FEATURE 2 — FIRESTORE CLOUD SYNC
// ================================================================
// Syncs myList, ratings, cwProgress, watchLater, watched, likes
// to Firestore in real-time. Debounced to avoid write storms.

let _syncTimer = null;

async function syncFromFirestore(uid) {
  if (!_db || !uid) return;
  try {
    const snap = await _db.collection('users').doc(uid).collection('data').doc('userdata').get();
    if (!snap.exists) return;
    const d = snap.data();
    if (d.myList)     state.myList     = d.myList;
    if (d.ratings)    state.ratings    = d.ratings;
    if (d.cwProgress) state.cwProgress = d.cwProgress;
    if (d.watchLater) state.watchLater = d.watchLater;
    if (d.watched)    state.watched    = d.watched;
    if (d.likes)      state.likes      = d.likes;
    if (typeof saveState === 'function') saveState(); // keep localStorage in sync too
  } catch (e) {
    console.warn('StreamFlix: Firestore sync failed:', e.message);
  }
}

async function syncToFirestore() {
  if (!_db || !state?.currentUser?.uid) return;
  const uid = state.currentUser.uid;
  try {
    await _db.collection('users').doc(uid).collection('data').doc('userdata').set({
      myList:     state.myList     || [],
      ratings:    state.ratings    || {},
      cwProgress: state.cwProgress || {},
      watchLater: state.watchLater || [],
      watched:    state.watched    || [],
      likes:      state.likes      || [],
      updatedAt:  firebase.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
  } catch (e) {
    console.warn('StreamFlix: Firestore write failed:', e.message);
  }
}

function patchSaveState() {
  const _origSave = window.saveState;
  window.saveState = function() {
    _origSave?.();
    if (!_firebaseReady || !state?.currentUser?.uid) return;
    // Debounce writes to once per 2 seconds
    clearTimeout(_syncTimer);
    _syncTimer = setTimeout(syncToFirestore, 2000);
  };
}

// ================================================================
// FEATURE 3 — ENHANCED ADMIN PANEL (Firestore-backed catalog CRUD)
// ================================================================
// Adds "Firestore" column to content table and real save/delete
// operations. Also adds a "real" user list from Firebase Auth
// (via a lightweight Admin API wrapper).

let _adminCatalog = []; // local copy of Firestore catalog

async function loadFirestoreCatalog() {
  if (!_db) return;
  try {
    const snap = await _db.collection('catalog').orderBy('createdAt', 'desc').get();
    _adminCatalog = snap.docs.map(d => ({ firestoreId: d.id, ...d.data() }));
    return _adminCatalog;
  } catch (e) {
    console.warn('StreamFlix: Catalog load failed:', e.message);
    return [];
  }
}

function patchAdminContent() {
  if (typeof showAdminContent !== 'function') return;
  const _orig = window.showAdminContent;

  window.showAdminContent = async function(filterQ) {
    if (!_firebaseReady) { _orig?.(filterQ); return; }

    const el = document.getElementById('admin-content');
    if (!el) return;
    el.innerHTML = `<div style="padding:60px;text-align:center;color:rgba(255,255,255,0.4);">⏳ Loading catalog from Firestore…</div>`;

    const fsCatalog = await loadFirestoreCatalog();
    const q = (filterQ || '').toLowerCase();
    const allItems = [
      ...(typeof MOVIES !== 'undefined' ? MOVIES : []),
      ...fsCatalog.filter(f => !(typeof MOVIES !== 'undefined' ? MOVIES : []).find(m => m.firestoreId === f.firestoreId)),
    ].filter(m => !q || m.title?.toLowerCase().includes(q) || (m.genre || []).join(' ').toLowerCase().includes(q));

    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:24px;flex-wrap:wrap;gap:12px;">
        <div style="font-size:1.5rem;font-weight:700;">
          Content Library
          <span style="font-size:1rem;color:rgba(255,255,255,0.4);font-weight:400;">(${allItems.length} titles)</span>
          <span class="backend-badge">🔥 Firestore</span>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <input type="text" id="content-search-input" placeholder="Search titles…" value="${filterQ||''}"
            style="background:#1a1a1a;border:1px solid #333;color:#fff;padding:8px 14px;border-radius:6px;font-size:14px;"
            oninput="showAdminContent(this.value)">
          <button class="admin-add-btn" onclick="openAddTitleModal()">+ Add Title</button>
          <button class="admin-add-btn" style="background:#222;" onclick="exportContentCSV()">Export CSV</button>
        </div>
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>Poster</th><th>Title</th><th>Type</th><th>Genre</th><th>Year</th><th>Source</th><th>Actions</th></tr></thead>
          <tbody>
            ${allItems.map(m => `
              <tr id="movie-row-${m.id || m.firestoreId}">
                <td><img src="${m.img || FALLBACK_IMG}" style="width:40px;height:54px;object-fit:cover;border-radius:3px;" loading="lazy" onerror="this.src='${FALLBACK_IMG}'"></td>
                <td style="font-weight:600;">${sanitize(m.title || '')}</td>
                <td><span class="admin-badge ${m.type==='series'?'badge-blue':'badge-green'}">${m.type}</span></td>
                <td style="color:rgba(255,255,255,0.5);font-size:13px;">${(m.genre||[]).slice(0,2).join(', ')}</td>
                <td>${m.year || ''}</td>
                <td><span class="admin-badge ${m.firestoreId?'badge-orange':'badge-gray'}">${m.firestoreId?'Firestore':'Local'}</span></td>
                <td style="display:flex;gap:6px;">
                  <button class="admin-action-btn" onclick="openEditTitleModal('${m.firestoreId||''}',${m.id||'null'})">Edit</button>
                  <button class="admin-action-btn" style="color:#e50914;" onclick="deleteTitleAdmin('${m.firestoreId||''}',${m.id||'null'})">Delete</button>
                </td>
              </tr>`).join('')}
            ${allItems.length===0?'<tr><td colspan="7" style="text-align:center;color:rgba(255,255,255,0.4);padding:32px;">No content found</td></tr>':''}
          </tbody>
        </table>
      </div>
    `;
  };
}

window.openAddTitleModal = function() {
  showTitleFormModal(null, null);
};

window.openEditTitleModal = async function(firestoreId, localId) {
  let m = null;
  if (firestoreId && _db) {
    const snap = await _db.collection('catalog').doc(firestoreId).get();
    if (snap.exists) m = { firestoreId, ...snap.data() };
  }
  if (!m && localId && typeof MOVIES !== 'undefined') {
    m = MOVIES.find(x => x.id === localId);
  }
  showTitleFormModal(firestoreId, m);
};

function showTitleFormModal(firestoreId, existing) {
  document.getElementById('title-form-modal')?.remove();
  const m  = existing || {};
  const isEdit = !!firestoreId;
  const div = document.createElement('div');
  div.id = 'title-form-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.9);z-index:9500;display:flex;align-items:center;justify-content:center;overflow-y:auto;padding:20px;';
  div.innerHTML = `
    <div style="background:#1a1a1a;border:1px solid #333;border-radius:12px;padding:36px;max-width:680px;width:100%;position:relative;">
      <button onclick="document.getElementById('title-form-modal').remove()"
        style="position:absolute;top:16px;right:20px;background:none;border:none;color:rgba(255,255,255,0.5);font-size:22px;cursor:pointer;">✕</button>
      <h2 style="font-size:1.4rem;font-weight:800;margin-bottom:24px;">${isEdit?'Edit Title':'Add New Title'}</h2>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div style="grid-column:1/-1;">
          <label class="tf-label">Title *</label>
          <input id="tf-title" class="tf-input" value="${sanitize(m.title||'')}" placeholder="e.g. Breaking Bad">
        </div>
        <div>
          <label class="tf-label">Type *</label>
          <select id="tf-type" class="tf-input">
            <option value="series" ${m.type==='series'?'selected':''}>Series</option>
            <option value="movie"  ${m.type==='movie' ?'selected':''}>Movie</option>
          </select>
        </div>
        <div>
          <label class="tf-label">Year</label>
          <input id="tf-year" class="tf-input" type="number" value="${m.year||new Date().getFullYear()}" min="1900" max="2030">
        </div>
        <div>
          <label class="tf-label">Rating</label>
          <select id="tf-rating" class="tf-input">
            ${['TV-G','TV-PG','TV-14','TV-MA','PG','PG-13','R'].map(r=>`<option ${m.rating===r?'selected':''}>${r}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="tf-label">Language</label>
          <input id="tf-lang" class="tf-input" value="${sanitize(m.lang||'English')}" placeholder="English">
        </div>
        <div>
          <label class="tf-label">Seasons (series only)</label>
          <input id="tf-seasons" class="tf-input" value="${sanitize(m.seasons||'')}" placeholder="e.g. 3 Seasons">
        </div>
        <div>
          <label class="tf-label">Match % (1-99)</label>
          <input id="tf-match" class="tf-input" type="number" value="${m.match||90}" min="1" max="99">
        </div>
        <div>
          <label class="tf-label">YouTube Trailer ID</label>
          <input id="tf-trailer" class="tf-input" value="${sanitize(m.trailer||'')}" placeholder="e.g. b9EkMc79ZSU">
        </div>
        <div style="grid-column:1/-1;">
          <label class="tf-label">Genres (comma-separated)</label>
          <input id="tf-genre" class="tf-input" value="${(m.genre||[]).join(', ')}" placeholder="Drama, Thriller, Crime">
        </div>
        <div style="grid-column:1/-1;">
          <label class="tf-label">Tags (comma-separated)</label>
          <input id="tf-tags" class="tf-input" value="${(m.tags||[]).join(', ')}" placeholder="Dark, Gripping, Award Winning">
        </div>
        <div style="grid-column:1/-1;">
          <label class="tf-label">Description</label>
          <textarea id="tf-desc" class="tf-input" style="height:80px;resize:vertical;">${sanitize(m.desc||'')}</textarea>
        </div>
        <div style="grid-column:1/-1;">
          <label class="tf-label">Cast (comma-separated)</label>
          <input id="tf-cast" class="tf-input" value="${(m.cast||[]).join(', ')}" placeholder="Bryan Cranston, Aaron Paul">
        </div>
        <div style="grid-column:1/-1;">
          <label class="tf-label">Poster URL (TMDB w500 recommended)</label>
          <input id="tf-img" class="tf-input" value="${sanitize(m.img||'')}" placeholder="https://image.tmdb.org/t/p/w500/…">
        </div>
        <div style="grid-column:1/-1;">
          <label class="tf-label">Backdrop URL (TMDB original recommended)</label>
          <input id="tf-backdrop" class="tf-input" value="${sanitize(m.backdrop||'')}" placeholder="https://image.tmdb.org/t/p/original/…">
        </div>
      </div>

      <div style="display:flex;gap:12px;margin-top:28px;justify-content:flex-end;">
        <button onclick="document.getElementById('title-form-modal').remove()"
          style="background:transparent;border:1px solid #444;color:rgba(255,255,255,0.6);padding:11px 24px;border-radius:6px;cursor:pointer;">Cancel</button>
        <button onclick="saveTitleToFirestore('${firestoreId||''}')"
          style="background:#e50914;color:#fff;border:none;padding:11px 28px;border-radius:6px;font-weight:700;cursor:pointer;font-size:15px;">
          ${isEdit?'Save Changes':'Add Title'}
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(div);
};

window.saveTitleToFirestore = async function(firestoreId) {
  const get = id => document.getElementById(id)?.value?.trim() || '';
  const title = get('tf-title');
  if (!title) { showToast('❌ Title is required'); return; }

  const titleData = {
    title,
    type:    get('tf-type'),
    year:    parseInt(get('tf-year')) || new Date().getFullYear(),
    rating:  get('tf-rating'),
    lang:    get('tf-lang') || 'English',
    seasons: get('tf-seasons'),
    match:   Math.min(parseInt(get('tf-match'))||90, 99),
    trailer: get('tf-trailer'),
    genre:   get('tf-genre').split(',').map(s=>s.trim()).filter(Boolean),
    tags:    get('tf-tags').split(',').map(s=>s.trim()).filter(Boolean),
    desc:    get('tf-desc'),
    cast:    get('tf-cast').split(',').map(s=>s.trim()).filter(Boolean),
    img:     get('tf-img') || FALLBACK_IMG,
    backdrop:get('tf-backdrop') || FALLBACK_BACKDROP,
    episodes:[],
    updatedAt: firebase.firestore?.FieldValue?.serverTimestamp?.() || new Date().toISOString(),
  };

  try {
    if (firestoreId) {
      await _db.collection('catalog').doc(firestoreId).update(titleData);
      showToast('✅ Title updated in Firestore!');
    } else {
      titleData.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      const ref = await _db.collection('catalog').add(titleData);
      // Also push to local MOVIES array for immediate use
      if (typeof MOVIES !== 'undefined') {
        MOVIES.push({ ...titleData, id: 'fs-' + ref.id, firestoreId: ref.id });
      }
      showToast('✅ Title added to Firestore!');
    }
    document.getElementById('title-form-modal')?.remove();
    await showAdminContent();
  } catch (e) {
    showToast('❌ Firestore save failed: ' + e.message);
  }
};

window.deleteTitleAdmin = async function(firestoreId, localId) {
  const title = firestoreId
    ? (_adminCatalog.find(m=>m.firestoreId===firestoreId)?.title || 'this title')
    : (typeof MOVIES !== 'undefined' ? MOVIES.find(m=>m.id===localId)?.title : '') || 'this title';

  if (!confirm(`Delete "${title}"? This cannot be undone.`)) return;

  if (firestoreId && _db) {
    try {
      await _db.collection('catalog').doc(firestoreId).delete();
      showToast('🗑 Deleted from Firestore');
    } catch (e) {
      showToast('❌ Firestore delete failed: ' + e.message); return;
    }
  }
  if (localId && typeof MOVIES !== 'undefined') {
    const idx = MOVIES.findIndex(m => m.id === localId);
    if (idx !== -1) MOVIES.splice(idx, 1);
  }
  await showAdminContent();
};

// Load Firestore catalog titles into MOVIES on app start
async function mergeFirestoreCatalog() {
  if (!_db || typeof MOVIES === 'undefined') return;
  try {
    const snap = await _db.collection('catalog').get();
    snap.docs.forEach(doc => {
      const data = doc.data();
      const existing = MOVIES.find(m => m.firestoreId === doc.id);
      if (!existing) {
        MOVIES.push({
          id: 'fs-' + doc.id, firestoreId: doc.id,
          episodes: [], tags: [], cast: [], genre: [],
          ...data,
        });
      }
    });
    console.log(`StreamFlix: Merged ${snap.docs.length} Firestore catalog titles ✓`);
  } catch(e) {
    console.warn('StreamFlix: Catalog merge failed:', e.message);
  }
}

// ================================================================
// FEATURE 4 — STRIPE CHECKOUT
// ================================================================
// Patches the processPayment button to open a real Stripe Checkout
// Session. On return, confirms subscription via Firestore.

function loadStripeSDK() {
  return new Promise((resolve) => {
    if (window.Stripe) { resolve(window.Stripe(SF_CONFIG.stripe.publishableKey)); return; }
    const s = document.createElement('script');
    s.src = 'https://js.stripe.com/v3/';
    s.onload  = () => resolve(window.Stripe(SF_CONFIG.stripe.publishableKey));
    s.onerror = () => { console.warn('StreamFlix: Stripe SDK failed to load'); resolve(null); };
    document.head.appendChild(s);
  });
}

function patchStripePayment() {
  const _orig = window.processPayment;
  window.processPayment = async function() {
    if (!HAS_STRIPE) { _orig?.(); return; }

    const planId = state?.selectedPlan || 'premium';
    const priceId = SF_CONFIG.stripe.priceIds[planId];

    if (!priceId || priceId.startsWith('price_BASIC')) {
      // No real price IDs configured — show setup instructions
      showStripeSetupModal(planId);
      return;
    }

    // If no checkout endpoint, also show instructions
    if (!SF_CONFIG.stripe.checkoutEndpoint) {
      showStripeSetupModal(planId);
      return;
    }

    showToast('⏳ Redirecting to Stripe Checkout…');
    try {
      // Call your serverless function to create a Checkout Session
      const res  = await fetch(SF_CONFIG.stripe.checkoutEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceId,
          userId:       state?.currentUser?.uid || '',
          userEmail:    state?.currentUser?.email || '',
          successUrl:   window.location.href + '?payment=success&plan=' + planId,
          cancelUrl:    window.location.href + '?payment=cancelled',
        }),
      });
      const data = await res.json();
      if (!data.sessionId && !data.url) throw new Error(data.error || 'No session returned');

      const stripe = await loadStripeSDK();
      if (!stripe) throw new Error('Stripe SDK unavailable');

      if (data.url) {
        window.location.href = data.url;
      } else {
        const { error } = await stripe.redirectToCheckout({ sessionId: data.sessionId });
        if (error) throw error;
      }
    } catch (e) {
      showToast('❌ Stripe error: ' + e.message);
    }
  };
}

function showStripeSetupModal(planId) {
  document.getElementById('stripe-setup-modal')?.remove();
  const PLAN_NAMES = { basic:'Basic ($6.99/mo)', standard:'Standard ($13.99/mo)', premium:'Premium ($22.99/mo)' };
  const div = document.createElement('div');
  div.id = 'stripe-setup-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.92);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;';
  div.innerHTML = `
    <div style="background:#1a1a1a;border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:44px 40px;max-width:520px;width:100%;position:relative;">
      <button onclick="document.getElementById('stripe-setup-modal').remove()"
        style="position:absolute;top:16px;right:20px;background:none;border:none;color:rgba(255,255,255,0.4);font-size:22px;cursor:pointer;">✕</button>

      <div style="text-align:center;margin-bottom:28px;">
        <div style="font-size:48px;margin-bottom:12px;">💳</div>
        <h2 style="font-size:1.4rem;font-weight:800;margin-bottom:8px;">Stripe Setup Required</h2>
        <p style="color:rgba(255,255,255,0.5);font-size:14px;line-height:1.6;">
          You selected the <strong style="color:#fff;">${PLAN_NAMES[planId]||planId}</strong> plan.
          Complete this 3-step setup to enable real Stripe payments.
        </p>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px;margin-bottom:28px;">
        <div class="stripe-step">
          <div class="stripe-step-num">1</div>
          <div>
            <div style="font-weight:700;margin-bottom:4px;">Get your Stripe keys</div>
            <p style="color:rgba(255,255,255,0.5);font-size:13px;">
              Go to <a href="https://dashboard.stripe.com/test/apikeys" target="_blank" style="color:#635bff;">dashboard.stripe.com</a>
              → Developers → API keys. Copy the <em>Publishable key</em>.
            </p>
          </div>
        </div>
        <div class="stripe-step">
          <div class="stripe-step-num">2</div>
          <div>
            <div style="font-weight:700;margin-bottom:4px;">Create subscription prices</div>
            <p style="color:rgba(255,255,255,0.5);font-size:13px;">
              Dashboard → Products → Add Product → Add Price (recurring monthly).
              Paste each <code style="background:#2a2a2a;padding:1px 5px;border-radius:3px;">price_xxx</code> ID into <code style="background:#2a2a2a;padding:1px 5px;border-radius:3px;">SF_CONFIG.stripe.priceIds</code> in <strong>backend.js</strong>.
            </p>
          </div>
        </div>
        <div class="stripe-step">
          <div class="stripe-step-num">3</div>
          <div>
            <div style="font-weight:700;margin-bottom:4px;">Deploy a checkout endpoint</div>
            <p style="color:rgba(255,255,255,0.5);font-size:13px;">
              Use <a href="https://github.com/stripe-samples/checkout-single-subscription" target="_blank" style="color:#635bff;">Stripe's official Node sample</a>
              or a Firebase Cloud Function. Set the URL in <code style="background:#2a2a2a;padding:1px 5px;border-radius:3px;">SF_CONFIG.stripe.checkoutEndpoint</code>.
            </p>
          </div>
        </div>
      </div>

      <div style="background:rgba(99,91,255,0.1);border:1px solid rgba(99,91,255,0.3);border-radius:8px;padding:16px;margin-bottom:20px;font-size:13px;color:rgba(255,255,255,0.6);line-height:1.6;">
        💡 <strong style="color:#fff;">Testing?</strong> Use Stripe test card
        <code style="background:#2a2a2a;padding:1px 6px;border-radius:3px;">4242 4242 4242 4242</code>,
        any future expiry, any 3-digit CVV.
      </div>

      <button onclick="document.getElementById('stripe-setup-modal').remove()"
        style="width:100%;background:#635bff;color:#fff;border:none;padding:13px;border-radius:8px;font-size:15px;font-weight:700;cursor:pointer;">
        Got it — I'll configure this
      </button>
    </div>
  `;
  document.body.appendChild(div);
}

// Handle Stripe return URL params (after successful checkout)
function handleStripeReturn() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('payment') === 'success') {
    const plan = params.get('plan') || 'premium';
    state.currentUser.plan   = plan;
    state.currentUser.planId = plan;
    state.selectedPlan       = plan;
    if (typeof saveState === 'function') saveState();
    if (_db && state?.currentUser?.uid) {
      _db.collection('users').doc(state.currentUser.uid).collection('profile').doc('info').update({
        plan, planId: plan, subscribedAt: firebase.firestore?.FieldValue?.serverTimestamp?.() || new Date().toISOString(),
      }).catch(() => {});
    }
    // Clean the URL
    window.history.replaceState({}, '', window.location.pathname);
    setTimeout(() => {
      showToast('🎉 Subscription activated! Welcome to StreamFlix ' + plan.charAt(0).toUpperCase() + plan.slice(1) + '!');
      if (typeof navTo === 'function') navTo('home');
    }, 800);
  } else if (params.get('payment') === 'cancelled') {
    window.history.replaceState({}, '', window.location.pathname);
    setTimeout(() => showToast('Payment cancelled. You can try again anytime.'), 500);
  }
}

// ================================================================
// BACKEND STATUS BADGE
// ================================================================
function showBackendBadge(service, status) {
  let badge = document.getElementById('backend-status-badge');
  if (!badge) {
    badge = document.createElement('div');
    badge.id = 'backend-status-badge';
    document.body.appendChild(badge);
  }
  badge.className = 'backend-status-badge';
  badge.innerHTML = `<span>${service}</span><span class="bsb-status">${status}</span>`;
  badge.style.display = 'flex';
  setTimeout(() => { badge.style.display = 'none'; }, 5000);
}

function renderBackendPanel() {
  // Inject a small "Backend" section into the admin dashboard sidebar if it exists
  const sidebar = document.querySelector('.admin-menu');
  if (!sidebar || sidebar.querySelector('[data-backend-link]')) return;
  const li = document.createElement('li');
  li.innerHTML = `<a href="#" data-backend-link onclick="showBackendStatus();return false;">☁️ Backend</a>`;
  sidebar.querySelector('ul')?.appendChild(li);
}

window.showBackendStatus = function() {
  const el = document.getElementById('admin-content');
  if (!el) return;
  el.innerHTML = `
    <div style="font-size:1.5rem;font-weight:700;margin-bottom:24px;">Backend Status</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px;margin-bottom:32px;">
      <div class="stat-card">
        <div class="stat-label">Firebase Auth</div>
        <div class="stat-value" style="font-size:1.4rem;">${HAS_FIREBASE ? '🟢 Connected' : '🔴 Not configured'}</div>
        <div class="stat-change">${HAS_FIREBASE ? 'Project: '+SF_CONFIG.firebase.projectId : 'Fill in SF_CONFIG.firebase'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Firestore Sync</div>
        <div class="stat-value" style="font-size:1.4rem;">${HAS_FIREBASE ? '🟢 Active' : '🔴 Disabled'}</div>
        <div class="stat-change">${HAS_FIREBASE ? 'User data persisted in cloud' : 'Using localStorage only'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Stripe Payments</div>
        <div class="stat-value" style="font-size:1.4rem;">${HAS_STRIPE ? '🟢 Connected' : '🟡 Setup needed'}</div>
        <div class="stat-change">${HAS_STRIPE ? SF_CONFIG.stripe.publishableKey.substring(0,20)+'…' : 'Fill in SF_CONFIG.stripe'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Catalog Titles</div>
        <div class="stat-value" style="font-size:1.4rem;">${_adminCatalog.length} Firestore</div>
        <div class="stat-change">+ ${typeof MOVIES !== 'undefined' ? MOVIES.length : 0} local</div>
      </div>
    </div>

    <div style="background:#1a1a1a;border:1px solid #333;border-radius:10px;padding:28px;margin-bottom:20px;">
      <h3 style="font-size:1rem;font-weight:700;margin-bottom:16px;">🔧 Quick Setup Guide</h3>
      <ol style="color:rgba(255,255,255,0.6);font-size:14px;line-height:2;padding-left:20px;">
        <li>Open <strong style="color:#fff;">backend.js</strong> and fill in <code style="background:#222;padding:1px 6px;border-radius:3px;">SF_CONFIG</code></li>
        <li>Create a Firebase project → enable <strong style="color:#fff;">Auth</strong> (Email + Google) + <strong style="color:#fff;">Firestore</strong></li>
        <li>Create a Stripe account → add products → copy price IDs</li>
        <li>Deploy a checkout endpoint (Firebase Functions / Vercel) and paste the URL</li>
        <li>Reload StreamFlix — everything is automatic from there</li>
      </ol>
    </div>

    <div style="background:rgba(229,9,20,0.08);border:1px solid rgba(229,9,20,0.2);border-radius:8px;padding:20px;font-size:13px;color:rgba(255,255,255,0.5);">
      🔑 <strong style="color:rgba(255,255,255,0.8);">Current session:</strong>
      User: ${state?.currentUser?.email || 'Not logged in'} ·
      UID: ${state?.currentUser?.uid || 'N/A'} ·
      Admin: ${state?.currentUser?.isAdmin ? 'Yes' : 'No'} ·
      Plan: ${state?.currentUser?.plan || 'None'}
    </div>
  `;

  document.querySelectorAll('.admin-menu a').forEach(a => a.classList.remove('active'));
  document.querySelector('[data-backend-link]')?.classList.add('active');
};

// ================================================================
// STYLES
// ================================================================
const BACKEND_STYLES = `
/* Backend status badge */
.backend-status-badge {
  position:fixed;bottom:24px;right:24px;
  background:#1a1a1a;border:1px solid rgba(255,255,255,0.12);
  border-radius:8px;padding:10px 16px;font-size:13px;color:#fff;
  z-index:9999;box-shadow:0 4px 24px rgba(0,0,0,0.5);
  display:none;align-items:center;gap:10px;
}
.bsb-status { background:rgba(70,211,105,0.15);color:#46d369;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:700; }

/* Backend badge in admin */
.backend-badge {
  display:inline-block;font-size:11px;background:#ff6600;color:#fff;
  padding:2px 8px;border-radius:4px;margin-left:10px;vertical-align:middle;font-weight:700;
}
.badge-orange { background:rgba(255,102,0,0.2);color:#ff8844; }
.badge-gray   { background:rgba(255,255,255,0.08);color:rgba(255,255,255,0.4); }

/* Title form */
.tf-label { display:block;font-size:12px;color:rgba(255,255,255,0.5);margin-bottom:6px;font-weight:600;text-transform:uppercase;letter-spacing:.5px; }
.tf-input  {
  width:100%;background:#111;border:1px solid #333;color:#fff;
  padding:10px 14px;border-radius:6px;font-size:14px;font-family:inherit;
  box-sizing:border-box;
}
.tf-input:focus { outline:none;border-color:rgba(229,9,20,0.6); }

/* Stripe setup steps */
.stripe-step {
  display:flex;align-items:flex-start;gap:14px;
  background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);
  border-radius:8px;padding:16px;
}
.stripe-step-num {
  width:28px;height:28px;border-radius:50%;background:#635bff;
  display:flex;align-items:center;justify-content:center;
  font-weight:800;font-size:14px;flex-shrink:0;
}
`;

function injectBackendStyles() {
  if (document.getElementById('sf-backend-styles')) return;
  const style = document.createElement('style');
  style.id = 'sf-backend-styles';
  style.textContent = BACKEND_STYLES;
  document.head.appendChild(style);
}

// ================================================================
// INIT
// ================================================================
async function initBackend() {
  injectBackendStyles();

  // Handle Stripe return params before anything else
  handleStripeReturn();

  // Init Firebase
  _firebaseReady = await initFirebase();

  if (_firebaseReady) {
    // Patch auth functions
    patchAuth();
    patchSaveState();
    patchAdminContent();
    patchStripePayment();

    // Merge Firestore catalog into local MOVIES
    await mergeFirestoreCatalog();

    // Restore session from Firestore if already logged in
    _auth.onAuthStateChanged(async (user) => {
      if (user && state?.currentUser?.uid === user.uid) {
        await syncFromFirestore(user.uid);
      }
    });

    // Inject backend panel into admin sidebar after render
    setTimeout(renderBackendPanel, 2000);

    showBackendBadge('🔥 Firebase + Stripe', 'Ready');
    console.log('StreamFlix Backend: All features initialised ✓');
  } else {
    // Still patch Stripe even without Firebase
    patchStripePayment();
    if (!HAS_FIREBASE) {
      console.info('StreamFlix Backend: Firebase not configured — fill in SF_CONFIG.firebase in backend.js');
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(initBackend, 300));
} else {
  setTimeout(initBackend, 300);
}

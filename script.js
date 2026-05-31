/* ================================================================
   StreamFlix — script.js  (PERFORMANCE EDITION)
   Data arrays → data.js
   Player functions → player.js
   Lazy-load / Virtualization / PWA / SW → ui.js
   ================================================================ */
'use strict';

// ================================================================
// AUTH CONFIG
// ================================================================
// Known hardcoded accounts (admin + owner). All others must be registered.
const KNOWN_ACCOUNTS = [
  { email: 'admin@streamflix.com',            password: 'Admin@1234',  isAdmin: true,  name: 'Admin' },
  { email: 'abdulrehmankhanlodhi40@gmail.com', password: 'khanlodhi21', isAdmin: false, name: 'Abdulrehman Khan' },
];

const SF_USERS_KEY = 'sf_registered_users'; // localStorage key for sign-up accounts

function getRegisteredUsers() {
  try { return JSON.parse(localStorage.getItem(SF_USERS_KEY) || '[]'); } catch { return []; }
}
function saveRegisteredUsers(users) {
  try { localStorage.setItem(SF_USERS_KEY, JSON.stringify(users)); } catch {}
}

// Returns matched account object or null
function findAccount(email, pass) {
  const e = email.toLowerCase().trim();
  // Check known accounts first
  const known = KNOWN_ACCOUNTS.find(a => a.email.toLowerCase() === e && a.password === pass);
  if (known) return known;
  // Check registered users
  const users = getRegisteredUsers();
  const reg = users.find(u => u.email.toLowerCase() === e && u.password === pass);
  if (reg) return { ...reg, isAdmin: false };
  return null;
}

function checkAdminCredentials(email, pass) {
  const acc = findAccount(email, pass);
  return acc ? acc.isAdmin : false;
}

// ================================================================
// APP STATE
// ================================================================
const DEFAULT_STATE = {
  loggedIn: false,
  profileSelected: false,   // FIX: track whether profile has been chosen this session
  currentUser: { name:'Abdulrehman Khan', email:'abdulrehmankhanlodhi40@gmail.com', plan:'Premium', planId:'premium', isAdmin: false },
  myList: [1, 3, 5],
  watchLater: [],
  watched: [1, 4],
  likes: [],
  ratings: {},
  cwProgress: { 1:35, 4:60, 5:80 },
  downloads: [], // FIX 17: start empty — only real user downloads appear here
  selectedPlan: 'premium',
};

let state;
try {
  const saved = localStorage.getItem('streamflix_state');
  state = saved ? { ...DEFAULT_STATE, ...JSON.parse(saved) } : { ...DEFAULT_STATE };
} catch(e) {
  console.warn('StreamFlix: Session data could not be restored. Starting fresh.');
  state = { ...DEFAULT_STATE };
}
// Expose state on window so features-new.js and other modules can access it
window.state = state;

// FIX: Use sessionStorage so profile selection persists within the same browser tab/session
// but resets when the tab is closed (new session = pick profile again)
if (sessionStorage.getItem('sf_profileSelected') === 'true') {
  state.profileSelected = true;
}

function saveState() {
  try {
    // FIX: now includes likes, ratings, watchLater in save
    const { loggedIn, currentUser, myList, watchLater, cwProgress, downloads, selectedPlan, likes, ratings, watched } = state;
    localStorage.setItem('streamflix_state', JSON.stringify({ loggedIn, currentUser, myList, watchLater, cwProgress, downloads, selectedPlan, likes, ratings, watched }));
    // FIX: also persist per-user keyed state so data survives logout/login
    saveUserState();
  } catch(e) {
    console.warn('StreamFlix: Could not save session data.');
  }
}

let playerState = { playing:false, muted:false, currentId:null };

// ================================================================
// FIX: Focus trap — keeps keyboard focus inside an open modal (WCAG 2.1 §2.4.3)
// ================================================================
let _modalTrigger = null;
let _focusTrapAbort = null;
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function _trapFocus(container) {
  _releaseFocusTrap();
  const ctrl = new AbortController();
  _focusTrapAbort = ctrl;
  container.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const focusable = Array.from(container.querySelectorAll(FOCUSABLE)).filter(el => !el.closest('[hidden]'));
    if (!focusable.length) { e.preventDefault(); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first) { e.preventDefault(); last.focus(); }
    } else {
      if (document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }, { signal: ctrl.signal });
  // Close on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  }, { signal: ctrl.signal, once: true });
}

function _releaseFocusTrap() {
  if (_focusTrapAbort) { _focusTrapAbort.abort(); _focusTrapAbort = null; }
}

// ================================================================
// COOKIE CONSENT — shown once per user, not every login
// ================================================================
function showCookiePopup(forceShow) {
  const accepted = localStorage.getItem('sf_cookies_accepted');
  if (!accepted || forceShow) {
    const popup = document.getElementById('cookie-popup');
    if (popup) {
      popup.style.display = 'block';
      popup.style.transform = 'translateY(0)';
      popup.style.opacity = '1';
    }
  }
}

function acceptCookies() {
  localStorage.setItem('sf_cookies_accepted', '1');
  const popup = document.getElementById('cookie-popup');
  if (popup) {
    popup.style.transition = 'transform 0.3s ease, opacity 0.3s ease';
    popup.style.transform = 'translateY(100%)';
    popup.style.opacity = '0';
    setTimeout(() => popup.style.display = 'none', 320);
  }
  showToast('✅ Cookie preferences saved!');
}

function declineCookies() {
  localStorage.setItem('sf_cookies_accepted', 'declined');
  const popup = document.getElementById('cookie-popup');
  if (popup) popup.style.display = 'none';
}

// ================================================================
// FIX 12: LANGUAGE SELECTOR (landing page lang button)
// ================================================================
// ================================================================
// LANGUAGE SYSTEM — English & Urdu with full page translation
// ================================================================
const SF_LANGUAGES = [
  { code: 'en', label: '🌐 English' },
  { code: 'ur', label: '🌐 اردو' },
];
let _sfActiveLang = 'en';

// All translatable strings: en → ur
const SF_TRANSLATIONS = {
  en: {
    // Landing page
    'landing_hero_h1': 'Unlimited movies, TV shows, and more',
    'landing_hero_p': 'Watch anywhere. Cancel anytime.',
    'landing_email_placeholder': 'Email address',
    'landing_getstarted': 'Get Started ›',
    'landing_signin': 'Sign In',
    'landing_free_trial': '🎁 FREE 7-day trial — No credit card needed to start',
    'landing_faq_h2': 'Frequently Asked Questions',
    'landing_getstarted2': 'Get Started ›',
    // Footer
    'footer_questions': 'Questions? Call',
    'footer_email_label': 'Email:',
    'footer_copy_suffix': 'StreamFlix, Inc. All rights reserved.',
    // Footer links
    'footer_faq': 'FAQ',
    'footer_help': 'Help Centre',
    'footer_account': 'Account',
    'footer_media': 'Media Centre',
    'footer_investor': 'Investor Relations',
    'footer_jobs': 'Jobs',
    'footer_watch': 'Ways to Watch',
    'footer_terms': 'Terms of Use',
    'footer_privacy': 'Privacy',
    'footer_cookies': 'Cookie Preferences',
    'footer_corporate': 'Corporate Information',
    'footer_contact': 'Contact Us',
    // Login page
    'login_h1': 'Sign In',
    'login_email_label': 'Email or phone number',
    'login_pass_label': 'Password',
    'login_btn': 'Sign In',
    'login_remember': 'Remember me',
    'login_help': 'Need help?',
    'login_new': 'New to StreamFlix?',
    'login_signup_link': 'Sign up now.',
    'login_google': 'Sign in with Google',
    'login_facebook': 'Sign in with Facebook',
    // Register page
    'register_h1': 'Create Account',
    'register_name': 'Full name',
    'register_email': 'Email address',
    'register_phone': 'Phone number (optional)',
    'register_pass': 'Password',
    'register_pass2': 'Confirm password',
    'register_btn': 'Create Account',
    'register_google': 'Continue with Google',
    'register_have_account': 'Already have an account?',
    'register_signin_link': 'Sign in.',
    // Subscription page
    'sub_badge': '🎉 7-DAY FREE TRIAL INCLUDED',
    'sub_h1': 'Choose your plan',
    'sub_p': 'Watch on any device, cancel anytime. Your first 7 days are completely free.',
    'sub_trial_title': '7 Days Free — No charge today',
    'sub_trial_p': "Start watching immediately. Your card won't be charged until your free trial ends. Cancel anytime before then and pay nothing.",
    'sub_continue_btn': 'Start Free Trial →',
    'sub_no_commitments': 'No commitments. Cancel online anytime.',
  },
  ur: {
    // Landing page
    'landing_hero_h1': 'لامحدود فلمیں، ٹی وی شوز، اور بہت کچھ',
    'landing_hero_p': 'کہیں بھی دیکھیں۔ کسی بھی وقت منسوخ کریں۔',
    'landing_email_placeholder': 'ای میل پتہ',
    'landing_getstarted': 'شروع کریں ›',
    'landing_signin': 'سائن ان',
    'landing_free_trial': '🎁 مفت 7 دن کا ٹرائل — شروع کرنے کے لیے کریڈٹ کارڈ کی ضرورت نہیں',
    'landing_faq_h2': 'اکثر پوچھے جانے والے سوالات',
    'landing_getstarted2': 'شروع کریں ›',
    // Footer
    'footer_questions': 'سوالات؟ کال کریں',
    'footer_email_label': 'ای میل:',
    'footer_copy_suffix': 'اسٹریم فلکس، انکارپوریٹڈ۔ تمام حقوق محفوظ ہیں۔',
    // Footer links
    'footer_faq': 'اکثر سوالات',
    'footer_help': 'مدد مرکز',
    'footer_account': 'اکاؤنٹ',
    'footer_media': 'میڈیا سینٹر',
    'footer_investor': 'سرمایہ کاری تعلقات',
    'footer_jobs': 'ملازمتیں',
    'footer_watch': 'دیکھنے کے طریقے',
    'footer_terms': 'استعمال کی شرائط',
    'footer_privacy': 'رازداری',
    'footer_cookies': 'کوکی ترجیحات',
    'footer_corporate': 'کارپوریٹ معلومات',
    'footer_contact': 'ہم سے رابطہ کریں',
    // Login page
    'login_h1': 'سائن ان',
    'login_email_label': 'ای میل یا فون نمبر',
    'login_pass_label': 'پاسورڈ',
    'login_btn': 'سائن ان',
    'login_remember': 'مجھے یاد رکھیں',
    'login_help': 'مدد چاہیے؟',
    'login_new': 'اسٹریم فلکس پر نئے ہیں؟',
    'login_signup_link': 'ابھی سائن اپ کریں۔',
    'login_google': 'گوگل سے سائن ان کریں',
    'login_facebook': 'فیس بک سے سائن ان کریں',
    // Register page
    'register_h1': 'اکاؤنٹ بنائیں',
    'register_name': 'پورا نام',
    'register_email': 'ای میل پتہ',
    'register_phone': 'فون نمبر (اختیاری)',
    'register_pass': 'پاسورڈ',
    'register_pass2': 'پاسورڈ کی تصدیق کریں',
    'register_btn': 'اکاؤنٹ بنائیں',
    'register_google': 'گوگل سے جاری رکھیں',
    'register_have_account': 'پہلے سے اکاؤنٹ ہے؟',
    'register_signin_link': 'سائن ان کریں۔',
    // Subscription page
    'sub_badge': '🎉 7 دن کا مفت ٹرائل شامل ہے',
    'sub_h1': 'اپنا پلان چنیں',
    'sub_p': 'کسی بھی ڈیوائس پر دیکھیں، کسی بھی وقت منسوخ کریں۔ پہلے 7 دن بالکل مفت ہیں۔',
    'sub_trial_title': '7 دن مفت — آج کوئی چارج نہیں',
    'sub_trial_p': 'فوری طور پر دیکھنا شروع کریں۔ مفت ٹرائل ختم ہونے تک آپ کے کارڈ سے رقم نہیں کاٹی جائے گی۔',
    'sub_continue_btn': 'مفت ٹرائل شروع کریں ←',
    'sub_no_commitments': 'کوئی پابندی نہیں۔ آن لائن کسی بھی وقت منسوخ کریں۔',
  }
};

function t(key) {
  const lang = SF_TRANSLATIONS[_sfActiveLang] || SF_TRANSLATIONS['en'];
  return lang[key] || SF_TRANSLATIONS['en'][key] || key;
}

function applyLanguage(code) {
  _sfActiveLang = code;
  document.documentElement.lang = code;
  // Set text direction for Urdu (RTL)
  document.documentElement.dir = (code === 'ur') ? 'rtl' : 'ltr';

  const _ = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  const _ph = (id, ph) => { const el = document.getElementById(id); if (el) el.placeholder = ph; };
  const _html = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };

  // --- Landing page ---
  _('lang_landing_hero_h1', t('landing_hero_h1'));
  _('lang_landing_hero_p', t('landing_hero_p'));
  _ph('landing-email', t('landing_email_placeholder'));
  _('lang_landing_getstarted', t('landing_getstarted'));
  _('lang_landing_getstarted2', t('landing_getstarted2'));
  _('lang_landing_signin', t('landing_signin'));
  _('lang_landing_free_trial', t('landing_free_trial'));
  _('lang_landing_faq_h2', t('landing_faq_h2'));

  // --- Footer ---
  const footerQ = document.getElementById('lang_footer_questions');
  if (footerQ) footerQ.innerHTML = `${t('footer_questions')} <a href="tel:03351430483" style="color:var(--gray2);">0335-1430483</a>`;
  const footerEmail = document.getElementById('lang_footer_email');
  if (footerEmail) footerEmail.innerHTML = `${t('footer_email_label')} <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--gray2);">abdulrehmankhanlodhi40@gmail.com</a>`;
  _('lang_footer_copy_suffix', t('footer_copy_suffix'));
  _('lang_footer_faq', t('footer_faq'));
  _('lang_footer_help', t('footer_help'));
  _('lang_footer_account', t('footer_account'));
  _('lang_footer_media', t('footer_media'));
  _('lang_footer_investor', t('footer_investor'));
  _('lang_footer_jobs', t('footer_jobs'));
  _('lang_footer_watch', t('footer_watch'));
  _('lang_footer_terms', t('footer_terms'));
  _('lang_footer_privacy', t('footer_privacy'));
  _('lang_footer_cookies', t('footer_cookies'));
  _('lang_footer_corporate', t('footer_corporate'));
  _('lang_footer_contact', t('footer_contact'));

  // --- Login page ---
  _('lang_login_h1', t('login_h1'));
  const loginEmailLabel = document.querySelector('#login-email + label');
  if (loginEmailLabel) loginEmailLabel.textContent = t('login_email_label');
  const loginPassLabel = document.querySelector('#login-pass + label');
  if (loginPassLabel) loginPassLabel.textContent = t('login_pass_label');
  _('lang_login_btn', t('login_btn'));
  _('lang_login_remember', t('login_remember'));
  _('lang_login_help', t('login_help'));
  _('lang_login_google', t('login_google'));
  _('lang_login_facebook', t('login_facebook'));
  const loginNew = document.getElementById('lang_login_new');
  if (loginNew) loginNew.innerHTML = `${t('login_new')} <a href="#" onclick="showPage('register')">${t('login_signup_link')}</a>`;

  // --- Register page ---
  _('lang_register_h1', t('register_h1'));
  const regNameLabel = document.querySelector('#reg-name + label');
  if (regNameLabel) regNameLabel.textContent = t('register_name');
  const regEmailLabel = document.querySelector('#reg-email + label');
  if (regEmailLabel) regEmailLabel.textContent = t('register_email');
  const regPhoneLabel = document.querySelector('#reg-phone + label');
  if (regPhoneLabel) regPhoneLabel.textContent = t('register_phone');
  const regPassLabel = document.querySelector('#reg-pass + label');
  if (regPassLabel) regPassLabel.textContent = t('register_pass');
  const regPass2Label = document.querySelector('#reg-pass2 + label');
  if (regPass2Label) regPass2Label.textContent = t('register_pass2');
  _('lang_register_btn', t('register_btn'));
  _('lang_register_google', t('register_google'));
  const regHave = document.getElementById('lang_register_have_account');
  if (regHave) regHave.innerHTML = `${t('register_have_account')} <a href="#" onclick="showPage('login')">${t('register_signin_link')}</a>`;

  // Update all lang buttons
  document.querySelectorAll('.lang-btn').forEach(b => {
    b.textContent = (code === 'ur') ? '🌐 اردو ▾' : '🌐 English ▾';
  });

  // Re-render subscription page if open
  const subOverlay = document.getElementById('subscription-overlay');
  if (subOverlay) {
    showSubscriptionPage();
  }
}

function toggleLangMenu(btn) {
  const existing = document.getElementById('sf-lang-menu');
  if (existing) { existing.remove(); btn.setAttribute('aria-expanded','false'); return; }

  btn.setAttribute('aria-expanded','true');
  const menu = document.createElement('ul');
  menu.id = 'sf-lang-menu';
  menu.style.cssText = 'position:absolute;top:calc(100% + 6px);right:0;background:var(--dark2,#222);border:1px solid rgba(255,255,255,0.15);border-radius:6px;list-style:none;margin:0;padding:6px 0;min-width:160px;z-index:9999;box-shadow:0 8px 24px rgba(0,0,0,0.6);';

  SF_LANGUAGES.forEach(lang => {
    const li = document.createElement('li');
    li.textContent = lang.label;
    li.style.cssText = 'padding:10px 18px;cursor:pointer;font-size:14px;color:#fff;transition:background 0.15s;' + (lang.code === _sfActiveLang ? 'background:rgba(229,9,20,0.15);font-weight:700;' : '');
    li.onmouseenter = () => li.style.background = 'rgba(255,255,255,0.08)';
    li.onmouseleave = () => li.style.background = lang.code === _sfActiveLang ? 'rgba(229,9,20,0.15)' : '';
    li.onclick = () => {
      menu.remove();
      btn.setAttribute('aria-expanded','false');
      applyLanguage(lang.code);
      showToast('🌐 ' + (lang.code === 'ur' ? 'زبان اردو میں تبدیل ہو گئی' : 'Language set to English'));
    };
    menu.appendChild(li);
  });

  const wrapper = btn.parentElement;
  const prevPos = wrapper.style.position;
  wrapper.style.position = 'relative';
  wrapper.appendChild(menu);

  const onOutside = (e) => {
    if (!menu.contains(e.target) && e.target !== btn) {
      menu.remove();
      btn.setAttribute('aria-expanded','false');
      wrapper.style.position = prevPos;
      document.removeEventListener('click', onOutside, true);
    }
  };
  setTimeout(() => document.addEventListener('click', onOutside, true), 0);
}

// ================================================================
// FOOTER MODALS — working info pages for all footer links
// ================================================================
function showFooterModal(type) {
  const existing = document.getElementById('footer-modal-overlay');
  if (existing) existing.remove();

  const isUrdu = _sfActiveLang === 'ur';
  const dir = isUrdu ? 'rtl' : 'ltr';

  const content_map = {
    faq: {
      en: { title: 'Frequently Asked Questions', body: `
        <p><strong>What is StreamFlix?</strong><br>StreamFlix is a streaming service that offers a wide variety of award-winning TV shows, movies, anime, documentaries, and more on thousands of internet-connected devices.</p>
        <p><strong>How much does StreamFlix cost?</strong><br>Watch StreamFlix on your smartphone, tablet, Smart TV, laptop, or streaming device, all for a fixed monthly fee. Plans range from $6.99 to $22.99 a month. No extra costs, no contracts.</p>
        <p><strong>Where can I watch?</strong><br>Watch anywhere, anytime. Sign in with your StreamFlix account to watch instantly on the web or on any internet-connected device.</p>
        <p><strong>How do I cancel?</strong><br>StreamFlix is flexible. There are no pesky contracts and no commitments. You can easily cancel your account online in two clicks.</p>
        <p><strong>What can I watch on StreamFlix?</strong><br>StreamFlix has an extensive library of feature films, documentaries, TV shows, anime, award-winning originals, and more.</p>
      `},
      ur: { title: 'اکثر پوچھے جانے والے سوالات', body: `
        <p><strong>اسٹریم فلکس کیا ہے؟</strong><br>اسٹریم فلکس ایک سٹریمنگ سروس ہے جو ہزاروں انٹرنیٹ سے جڑے آلات پر ٹی وی شوز، فلمیں، انیمی، دستاویزی فلمیں اور بہت کچھ پیش کرتی ہے۔</p>
        <p><strong>اسٹریم فلکس کتنا مہنگا ہے؟</strong><br>ہر ماہ ایک مقررہ فیس پر اپنے اسمارٹ فون، ٹیبلیٹ، اسمارٹ ٹی وی یا لیپ ٹاپ پر دیکھیں۔ پلانز $6.99 سے $22.99 تک ہیں۔</p>
        <p><strong>کہاں دیکھ سکتے ہیں؟</strong><br>کہیں بھی، کسی بھی وقت دیکھیں۔ ویب یا کسی بھی انٹرنیٹ سے جڑے آلات پر فوری طور پر دیکھیں۔</p>
        <p><strong>منسوخ کیسے کریں؟</strong><br>اسٹریم فلکس لچکدار ہے۔ کوئی معاہدہ نہیں، کوئی پابندی نہیں۔ آن لائن دو کلکس میں اکاؤنٹ بند کریں۔</p>
      `}
    },
    help: {
      en: { title: 'Help Centre', body: `
        <p><strong>Account & Billing</strong><br>Manage your account settings, update payment method, change your plan, or update your email and password.</p>
        <p><strong>Watching StreamFlix</strong><br>Get help with streaming quality, subtitles, audio settings, and downloading content for offline viewing.</p>
        <p><strong>Technical Support</strong><br>Troubleshoot issues with your device, app updates, or streaming performance.</p>
        <p><strong>Contact Support</strong><br>📞 Phone: <a href="tel:03351430483" style="color:var(--red);">0335-1430483</a><br>📧 Email: <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>
      `},
      ur: { title: 'مدد مرکز', body: `
        <p><strong>اکاؤنٹ اور بلنگ</strong><br>اپنے اکاؤنٹ کی ترتیبات منظم کریں، ادائیگی کا طریقہ اپ ڈیٹ کریں، پلان تبدیل کریں۔</p>
        <p><strong>اسٹریم فلکس دیکھنا</strong><br>سٹریمنگ کوالٹی، سب ٹائٹلز، آڈیو سیٹنگز اور آف لائن ڈاؤنلوڈ میں مدد حاصل کریں۔</p>
        <p><strong>تکنیکی مدد</strong><br>اپنے آلے، ایپ اپ ڈیٹس یا سٹریمنگ کارکردگی سے متعلق مسائل حل کریں۔</p>
        <p><strong>سپورٹ سے رابطہ</strong><br>📞 فون: <a href="tel:03351430483" style="color:var(--red);">0335-1430483</a><br>📧 ای میل: <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>
      `}
    },
    media: {
      en: { title: 'Media Centre', body: `<p>For press inquiries, media kits, and official StreamFlix news and announcements, please contact our media team.</p><p>📧 Media inquiries: <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p><p>StreamFlix is a leading streaming entertainment service with millions of paid memberships in over 190 countries.</p>` },
      ur: { title: 'میڈیا سینٹر', body: `<p>پریس انکوائریز، میڈیا کٹس اور سرکاری اعلانات کے لیے ہماری میڈیا ٹیم سے رابطہ کریں۔</p><p>📧 ای میل: <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` }
    },
    investor: {
      en: { title: 'Investor Relations', body: `<p>StreamFlix, Inc. is committed to providing our investors with timely and accurate financial information.</p><p>For investor inquiries, please contact us at:</p><p>📞 <a href="tel:03351430483" style="color:var(--red);">0335-1430483</a><br>📧 <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` },
      ur: { title: 'سرمایہ کاری تعلقات', body: `<p>اسٹریم فلکس انکارپوریٹڈ اپنے سرمایہ کاروں کو بروقت اور درست مالی معلومات فراہم کرنے کا عزم رکھتی ہے۔</p><p>📞 <a href="tel:03351430483" style="color:var(--red);">0335-1430483</a><br>📧 <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` }
    },
    jobs: {
      en: { title: 'Jobs at StreamFlix', body: `<p>We're looking for passionate people to join our team. At StreamFlix, you'll work on challenging problems and help entertain the world.</p><p>Current openings: Software Engineer, Product Designer, Data Analyst, Content Manager, Customer Support Specialist.</p><p>📧 Send your resume to: <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` },
      ur: { title: 'اسٹریم فلکس میں ملازمتیں', body: `<p>ہم اپنی ٹیم میں شامل ہونے کے لیے باصلاحیت افراد کی تلاش میں ہیں۔</p><p>موجودہ آسامیاں: سافٹ ویئر انجینیئر، پروڈکٹ ڈیزائنر، ڈیٹا تجزیہ کار، کنٹینٹ منیجر۔</p><p>📧 اپنا ریزومے بھیجیں: <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` }
    },
    watch: {
      en: { title: 'Ways to Watch', body: `<p><strong>Smart TVs</strong> — Samsung, LG, Sony, and more</p><p><strong>Streaming Sticks & Players</strong> — Roku, Fire TV, Chromecast, Apple TV</p><p><strong>Game Consoles</strong> — PlayStation 4/5, Xbox One/Series</p><p><strong>Phones & Tablets</strong> — iPhone, iPad, Android phones & tablets</p><p><strong>Computers</strong> — Chrome, Firefox, Edge, Safari on PC/Mac</p>` },
      ur: { title: 'دیکھنے کے طریقے', body: `<p><strong>اسمارٹ ٹی وی</strong> — سیمسنگ، ایل جی، سونی وغیرہ</p><p><strong>اسٹریمنگ اسٹکس</strong> — روکو، فائر ٹی وی، کروم کاسٹ، ایپل ٹی وی</p><p><strong>گیم کنسول</strong> — پلے اسٹیشن 4/5، ایکس باکس</p><p><strong>فون اور ٹیبلیٹ</strong> — آئی فون، آئی پیڈ، اینڈرائیڈ</p><p><strong>کمپیوٹر</strong> — کروم، فائر فاکس، ایج، سفاری</p>` }
    },
    terms: {
      en: { title: 'Terms of Use', body: `<p>By using StreamFlix, you agree to our Terms of Use. StreamFlix provides the StreamFlix service, subject to the following terms and conditions.</p><p><strong>Subscription:</strong> Your StreamFlix subscription will continue month-to-month unless you cancel. Cancellation takes effect at the end of your billing period.</p><p><strong>Service:</strong> You may use the StreamFlix service only for personal, non-commercial purposes. StreamFlix grants you a limited, non-exclusive, non-transferable, license to access the StreamFlix service.</p><p>For questions: <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` },
      ur: { title: 'استعمال کی شرائط', body: `<p>اسٹریم فلکس استعمال کر کے آپ ہماری شرائط استعمال سے اتفاق کرتے ہیں۔</p><p><strong>سبسکرپشن:</strong> آپ کی سبسکرپشن ہر ماہ جاری رہے گی جب تک آپ منسوخ نہ کریں۔</p><p><strong>سروس:</strong> آپ اسٹریم فلکس صرف ذاتی، غیر تجارتی مقاصد کے لیے استعمال کر سکتے ہیں۔</p><p>سوالات کے لیے: <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` }
    },
    privacy: {
      en: { title: 'Privacy Policy', body: `<p>We take your privacy seriously. This Privacy Statement describes our personal information practices.</p><p><strong>Information We Collect:</strong> We collect information you provide, information from your use of our service, and information from third parties.</p><p><strong>How We Use Your Information:</strong> To provide, analyze, and improve our services, communicate with you, prevent fraud, and comply with law.</p><p>For privacy questions: <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` },
      ur: { title: 'رازداری کی پالیسی', body: `<p>ہم آپ کی رازداری کو سنجیدگی سے لیتے ہیں۔</p><p><strong>ہم کیا معلومات جمع کرتے ہیں:</strong> آپ کی فراہم کردہ معلومات، سروس کے استعمال سے معلومات، اور تیسرے فریق سے معلومات۔</p><p><strong>استعمال:</strong> سروس فراہم کرنے، بہتر بنانے اور آپ سے رابطے کے لیے۔</p><p>📧 <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` }
    },
    corporate: {
      en: { title: 'Corporate Information', body: `<p><strong>StreamFlix, Inc.</strong><br>A leading streaming entertainment service bringing joy and entertainment to millions worldwide.</p><p><strong>Contact:</strong><br>📞 <a href="tel:03351430483" style="color:var(--red);">0335-1430483</a><br>📧 <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` },
      ur: { title: 'کارپوریٹ معلومات', body: `<p><strong>اسٹریم فلکس، انکارپوریٹڈ</strong><br>دنیا بھر میں لاکھوں لوگوں تک تفریح پہنچانے والی سٹریمنگ سروس۔</p><p><strong>رابطہ:</strong><br>📞 <a href="tel:03351430483" style="color:var(--red);">0335-1430483</a><br>📧 <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);">abdulrehmankhanlodhi40@gmail.com</a></p>` }
    },
    contact: {
      en: { title: 'Contact Us', body: `
        <div style="display:flex;flex-direction:column;gap:20px;">
          <div style="background:var(--dark3);border-radius:10px;padding:20px 24px;">
            <div style="font-size:1.5rem;margin-bottom:8px;">📞</div>
            <div style="font-weight:700;font-size:1rem;margin-bottom:4px;">Phone</div>
            <a href="tel:03351430483" style="color:var(--red);font-size:1.1rem;font-weight:700;text-decoration:none;">0335-1430483</a>
          </div>
          <div style="background:var(--dark3);border-radius:10px;padding:20px 24px;">
            <div style="font-size:1.5rem;margin-bottom:8px;">📧</div>
            <div style="font-weight:700;font-size:1rem;margin-bottom:4px;">Email</div>
            <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);font-size:0.95rem;font-weight:700;text-decoration:none;word-break:break-all;">abdulrehmankhanlodhi40@gmail.com</a>
          </div>
          <div style="background:var(--dark3);border-radius:10px;padding:20px 24px;">
            <div style="font-size:1.5rem;margin-bottom:8px;">🕐</div>
            <div style="font-weight:700;font-size:1rem;margin-bottom:4px;">Support Hours</div>
            <div style="color:var(--gray2);font-size:14px;">Monday – Saturday: 9:00 AM – 9:00 PM (PKT)</div>
          </div>
        </div>
      `},
      ur: { title: 'ہم سے رابطہ کریں', body: `
        <div style="display:flex;flex-direction:column;gap:20px;">
          <div style="background:var(--dark3);border-radius:10px;padding:20px 24px;">
            <div style="font-size:1.5rem;margin-bottom:8px;">📞</div>
            <div style="font-weight:700;font-size:1rem;margin-bottom:4px;">فون</div>
            <a href="tel:03351430483" style="color:var(--red);font-size:1.1rem;font-weight:700;text-decoration:none;">0335-1430483</a>
          </div>
          <div style="background:var(--dark3);border-radius:10px;padding:20px 24px;">
            <div style="font-size:1.5rem;margin-bottom:8px;">📧</div>
            <div style="font-weight:700;font-size:1rem;margin-bottom:4px;">ای میل</div>
            <a href="mailto:abdulrehmankhanlodhi40@gmail.com" style="color:var(--red);font-size:0.95rem;font-weight:700;text-decoration:none;word-break:break-all;">abdulrehmankhanlodhi40@gmail.com</a>
          </div>
          <div style="background:var(--dark3);border-radius:10px;padding:20px 24px;">
            <div style="font-size:1.5rem;margin-bottom:8px;">🕐</div>
            <div style="font-weight:700;font-size:1rem;margin-bottom:4px;">سپورٹ کے اوقات</div>
            <div style="color:var(--gray2);font-size:14px;">پیر تا ہفتہ: صبح 9 بجے تا رات 9 بجے (پی کے ٹی)</div>
          </div>
        </div>
      `}
    }
  };

  const lang = isUrdu ? 'ur' : 'en';
  const info = (content_map[type] && content_map[type][lang]) || { title: type, body: '' };

  const overlay = document.createElement('div');
  overlay.id = 'footer-modal-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:9500;display:flex;align-items:center;justify-content:center;padding:20px;';
  overlay.dir = dir;
  overlay.innerHTML = `
    <div style="background:var(--dark2,#1a1a1a);border-radius:12px;max-width:580px;width:100%;max-height:85vh;overflow-y:auto;padding:36px 32px;position:relative;">
      <button onclick="document.getElementById('footer-modal-overlay').remove()" style="position:absolute;top:16px;${isUrdu?'left':'right'}:20px;background:none;border:none;color:var(--gray2,#999);font-size:22px;cursor:pointer;line-height:1;">✕</button>
      <h2 style="font-size:1.4rem;font-weight:700;margin:0 0 20px;">${info.title}</h2>
      <div style="color:var(--gray2,#ccc);font-size:14px;line-height:1.7;">${info.body}</div>
    </div>
  `;
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
}

// ================================================================
// FIX 13: COOKIE PREFERENCE PANEL (Manage Preferences)
// ================================================================
function manageCookiePreferences() {
  const existing = document.getElementById('cookie-pref-modal');
  if (existing) { existing.remove(); return; }

  // Load saved prefs
  const saved = JSON.parse(localStorage.getItem('sf_cookie_prefs') || '{}');
  const prefs = {
    essential: true,  // always on, cannot be turned off
    analytics: saved.analytics !== false,
    personalization: saved.personalization !== false,
    marketing: saved.marketing === true,
  };

  const modal = document.createElement('div');
  modal.id = 'cookie-pref-modal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.75);z-index:1200;display:flex;align-items:center;justify-content:center;padding:20px;';
  modal.innerHTML = `
    <div style="background:var(--dark2,#1f1f1f);border-radius:10px;padding:36px 32px;max-width:520px;width:100%;max-height:85vh;overflow-y:auto;position:relative;">
      <h2 style="font-size:1.3rem;font-weight:800;margin:0 0 8px;">Cookie Preferences</h2>
      <p style="color:#aaa;font-size:13px;margin:0 0 24px;line-height:1.6;">Manage how StreamFlix uses cookies. Essential cookies are always active as they are required for the site to work.</p>

      ${[
        { key:'essential',       label:'Essential Cookies',       desc:'Required for authentication, security, and core playback features. Cannot be disabled.',  locked:true,  val:true },
        { key:'analytics',       label:'Analytics Cookies',       desc:'Help us understand how you use StreamFlix so we can improve your experience.',             locked:false, val:prefs.analytics },
        { key:'personalization', label:'Personalisation Cookies', desc:'Enable personalised recommendations, "Because You Watched", and watchlist syncing.',       locked:false, val:prefs.personalization },
        { key:'marketing',       label:'Marketing Cookies',       desc:'Used to show relevant promotions. We never sell your data to third parties.',               locked:false, val:prefs.marketing },
      ].map(c => `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding:16px 0;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div>
            <div style="font-weight:700;font-size:14px;margin-bottom:4px;">${c.label}${c.locked ? ' <span style=\"color:#aaa;font-size:11px;font-weight:400;\">(Always active)</span>' : ''}</div>
            <div style="color:#999;font-size:12px;line-height:1.5;">${c.desc}</div>
          </div>
          <label class="toggle-switch" style="flex-shrink:0;margin-top:2px;">
            <input type="checkbox" data-pref="${c.key}" ${c.val ? 'checked' : ''} ${c.locked ? 'disabled' : ''}>
            <span class="toggle-track" style="${c.locked ? 'opacity:0.5;' : ''}"></span>
          </label>
        </div>
      `).join('')}

      <div style="display:flex;gap:12px;margin-top:24px;flex-wrap:wrap;">
        <button onclick="saveCookiePreferences()" style="flex:1;min-width:140px;background:#e50914;border:none;color:#fff;padding:12px 20px;border-radius:6px;cursor:pointer;font-weight:700;font-size:14px;">Save Preferences</button>
        <button onclick="acceptAllCookiesFromPrefs()" style="flex:1;min-width:140px;background:transparent;border:1px solid rgba(255,255,255,0.3);color:#fff;padding:12px 20px;border-radius:6px;cursor:pointer;font-size:14px;">Accept All</button>
        <button onclick="document.getElementById('cookie-pref-modal').remove()" style="background:none;border:none;color:#aaa;padding:12px;cursor:pointer;font-size:13px;">✕ Close</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
}

function saveCookiePreferences() {
  const modal = document.getElementById('cookie-pref-modal');
  const prefs = {};
  modal.querySelectorAll('input[data-pref]').forEach(input => {
    prefs[input.dataset.pref] = input.checked;
  });
  localStorage.setItem('sf_cookie_prefs', JSON.stringify(prefs));
  localStorage.setItem('sf_cookies_accepted', 'custom');
  const popup = document.getElementById('cookie-popup');
  if (popup) popup.style.display = 'none';
  modal.remove();
  showToast('✅ Cookie preferences saved!');
}

function acceptAllCookiesFromPrefs() {
  const modal = document.getElementById('cookie-pref-modal');
  modal.querySelectorAll('input[data-pref]:not(:disabled)').forEach(i => i.checked = true);
  saveCookiePreferences();
}

// ================================================================
// FIX 15: CANCEL MEMBERSHIP — real confirmation dialog
// ================================================================
function confirmCancelMembership() {
  const existing = document.getElementById('cancel-membership-modal');
  if (existing) { existing.remove(); return; }

  const plan = state.currentUser.plan || 'Premium';
  const modal = document.createElement('div');
  modal.id = 'cancel-membership-modal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:1100;display:flex;align-items:center;justify-content:center;padding:20px;';
  modal.innerHTML = `
    <div style="background:var(--dark2,#1f1f1f);border-radius:10px;padding:40px 36px;max-width:460px;width:100%;text-align:center;">
      <div style="font-size:3rem;margin-bottom:16px;">😢</div>
      <h2 style="font-size:1.5rem;font-weight:800;margin:0 0 12px;">We hate to see you go</h2>
      <p style="color:#aaa;font-size:14px;line-height:1.7;margin:0 0 8px;">You're currently on the <strong style="color:#fff;">${plan} Plan</strong>. If you cancel:</p>
      <ul style="color:#aaa;font-size:13px;text-align:left;margin:0 0 24px;padding-left:20px;line-height:2;">
        <li>You'll lose access to unlimited streaming</li>
        <li>Your watchlist and viewing history will be saved for 10 months</li>
        <li>You can rejoin anytime — no commitment</li>
      </ul>
      <div style="display:flex;flex-direction:column;gap:12px;">
        <button onclick="keepMembership()" style="background:#e50914;border:none;color:#fff;padding:14px;border-radius:6px;cursor:pointer;font-weight:700;font-size:15px;">Keep My Membership</button>
        <button onclick="executeCancellation()" style="background:transparent;border:1px solid rgba(255,255,255,0.25);color:#aaa;padding:14px;border-radius:6px;cursor:pointer;font-size:14px;">Yes, Cancel Membership</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
}

function keepMembership() {
  const modal = document.getElementById('cancel-membership-modal');
  if (modal) modal.remove();
  showToast('🎉 Great! Your membership continues.');
}

function executeCancellation() {
  const modal = document.getElementById('cancel-membership-modal');
  if (modal) modal.remove();

  // Update user state to cancelled
  const prevPlan = state.currentUser.plan;
  state.currentUser.plan = 'Cancelled';
  state.currentUser.planId = null;
  state.selectedPlan = null;
  saveState();

  // Update the account UI to reflect cancellation
  const planEl = document.getElementById('acc-plan');
  if (planEl) planEl.textContent = 'Cancelled';

  // Show a polite confirmation with re-join option
  const confirmed = document.createElement('div');
  confirmed.id = 'cancel-confirmed-banner';
  confirmed.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:var(--dark2,#222);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:20px 28px;border-radius:10px;z-index:9999;box-shadow:0 8px 32px rgba(0,0,0,0.6);text-align:center;max-width:400px;width:90%;';
  confirmed.innerHTML = `
    <div style="font-size:1.5rem;margin-bottom:8px;">✅</div>
    <div style="font-weight:700;margin-bottom:4px;">Membership Cancelled</div>
    <div style="color:#aaa;font-size:13px;margin-bottom:16px;">Your ${prevPlan} plan has been cancelled. You can rejoin anytime.</div>
    <button onclick="this.parentElement.remove();navTo('payment');" style="background:#e50914;border:none;color:#fff;padding:10px 22px;border-radius:6px;cursor:pointer;font-size:13px;font-weight:700;">Rejoin StreamFlix</button>
    <button onclick="this.parentElement.remove()" style="background:none;border:none;color:#aaa;padding:10px 14px;cursor:pointer;font-size:13px;margin-left:8px;">Dismiss</button>
  `;
  document.body.appendChild(confirmed);
  setTimeout(() => confirmed?.remove(), 12000);
}



// ================================================================
// PAGE ROUTING
// ================================================================
let currentAppSection = 'home';

function showPage(id) {
  // Profiles is now an overlay, not a page — handle separately
  if (id === 'profiles') {
    renderProfiles();
    const el = document.getElementById('profiles');
    if (el) { el.style.display = 'flex'; }
    return;
  }
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const page = document.getElementById(id);
  if (page) page.classList.add('active');
  document.getElementById('app').classList.remove('active');
  window.scrollTo(0, 0);
}

function showApp() {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById('app').classList.add('active');
  navTo('home'); // Always start on home — admin can navigate to admin panel via menu
}

// navTo: the ONE function for all in-app navigation
function navTo(section) {
  // FIX: Admin guard — non-admins cannot access admin
  if (section === 'admin' && !state.currentUser.isAdmin) {
    showToast('🔒 Admin access denied — Login with admin credentials');
    navTo('home');
    return;
  }

  currentAppSection = section;

  document.querySelectorAll('.app-section').forEach(s => s.style.display = 'none');

  const el = document.getElementById('section-' + section);
  if (el) {
    el.style.display = 'block';
    el.classList.remove('sf-fade');
    void el.offsetWidth;
    el.classList.add('sf-fade');
  }

  document.querySelectorAll('.nav-links a').forEach(a => a.classList.remove('active'));
  const navEl = document.getElementById('nav-' + section);
  if (navEl) navEl.classList.add('active');

  const renders = {
    home: renderHome,
    mylist: renderMyList,
    liked: renderLiked,
    account: renderAccount,
    payment: renderPayment,
    admin: renderAdmin,
    downloads: renderDownloads,
    shows: () => { setupGenreTabs(); renderGrid('shows-grid', MOVIES.filter(m => m.type === 'series')); },
    movies: () => { setupGenreTabs(); renderGrid('movies-grid', MOVIES.filter(m => m.type === 'movie')); },
    new: () => renderGrid('new-grid', [...MOVIES].reverse()),
    browse: () => renderGrid('browse-grid', MOVIES),
    anime:          () => {},   // handled by tmdb-features.js
    documentaries:  () => {},   // handled by tmdb-features.js
    standup:        () => {},   // handled by tmdb-features.js
    international:  () => {},   // handled by tmdb-features.js
    search: () => { applySearchFilters(); },
  };
  if (renders[section]) renders[section]();

  closeNotifPanel();
  // Smooth scroll to top
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showAppSection(section) { navTo(section); }

// ================================================================
// AUTH — FIX: Unified validation, email regex, consistent passwords
// ================================================================
function startSignup() {
  const email = document.getElementById('landing-email').value;
  showPage('register');
  if (email) setTimeout(() => { const e = document.getElementById('reg-email'); if (e) e.value = email; }, 100);
}

function validateEmail(email) {
  // FIX: Proper email regex instead of just includes('@')
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// ================================================================
// FIX: Rate limiting on login — max 5 attempts, 30s lockout
// ================================================================
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS   = 30000;

function getRateLimitStatus() {
  const attempts  = parseInt(sessionStorage.getItem('sf_login_attempts') || '0', 10);
  const lockUntil = parseInt(sessionStorage.getItem('sf_login_lockout')  || '0', 10);
  const now = Date.now();
  if (lockUntil && now < lockUntil) {
    return { locked: true, remaining: Math.ceil((lockUntil - now) / 1000), attempts };
  }
  return { locked: false, remaining: 0, attempts };
}
function recordFailedAttempt() {
  const { attempts } = getRateLimitStatus();
  const next = attempts + 1;
  sessionStorage.setItem('sf_login_attempts', String(next));
  if (next >= LOGIN_MAX_ATTEMPTS) {
    sessionStorage.setItem('sf_login_lockout', String(Date.now() + LOGIN_LOCKOUT_MS));
  }
  return next;
}
function resetLoginAttempts() {
  sessionStorage.removeItem('sf_login_attempts');
  sessionStorage.removeItem('sf_login_lockout');
}

// ================================================================
// FIX: Per-user state — load/save keyed by email
// ================================================================
function loadUserState(email) {
  if (!email) return;
  const key = 'streamflix_user_' + email;
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const userData = JSON.parse(saved);
      // Merge user-specific fields without clobbering runtime state
      state.myList      = userData.myList      ?? state.myList;
      state.cwProgress  = userData.cwProgress  ?? state.cwProgress;
      state.downloads   = userData.downloads   ?? state.downloads;
      state.watchLater  = userData.watchLater  ?? state.watchLater;
      state.likes       = userData.likes       ?? state.likes;
      state.ratings     = userData.ratings     ?? state.ratings;
      state.watched     = userData.watched     ?? state.watched;
      state.selectedPlan = userData.selectedPlan ?? state.selectedPlan;
    }
  } catch(e) { console.warn('StreamFlix: Could not restore user data.', e); }
}
function saveUserState() {
  const email = state.currentUser?.email;
  if (!email) return;
  const key = 'streamflix_user_' + email;
  try {
    const { myList, cwProgress, downloads, watchLater, likes, ratings, watched, selectedPlan } = state;
    localStorage.setItem(key, JSON.stringify({ myList, cwProgress, downloads, watchLater, likes, ratings, watched, selectedPlan }));
  } catch(e) { console.warn('StreamFlix: Could not save user data.', e); }
}

function doLogin() {
  // Rate-limit: check lockout before anything else
  const lockout = getRateLimitStatus();
  if (lockout.locked) {
    showAuthError(document.getElementById('login-error'),
      `Too many failed attempts. Please wait ${lockout.remaining}s.`);
    return;
  }

  const email = (document.getElementById('login-email')?.value || '').trim();
  const pass  = document.getElementById('login-pass')?.value || '';
  const errEl = document.getElementById('login-error');

  if (!validateEmail(email)) {
    showAuthError(errEl, 'Please enter a valid email address.'); return;
  }
  if (pass.length < 1) {
    showAuthError(errEl, 'Please enter your password.'); return;
  }

  const account = findAccount(email, pass);
  if (!account) {
    // Wrong credentials — record failed attempt and show error
    recordLoginAttempt();
    showAuthError(errEl, 'Wrong email or password. Please try again.');
    return;
  }

  // Valid credentials — hide error and proceed
  hideAuthError(errEl);

  loadUserState(email);
  state.loggedIn = true;
  state.currentUser.email = email;
  state.currentUser.name  = account.name || state.currentUser.name;
  state.currentUser.isAdmin = account.isAdmin;
  resetLoginAttempts();
  saveState();

  // Always show cookie popup on every login
  localStorage.removeItem('sf_cookies_accepted');

  if (account.isAdmin) {
    showToast('🔧 Welcome, Admin!');
    goToProfiles();
  } else {
    const _subKey = 'sf_subscribed_' + btoa(email).substring(0,16);
    if (localStorage.getItem(_subKey)) {
      goToProfiles();
    } else {
      showSubscriptionPage();
    }
  }
}

function doSocialLogin(provider) {
  // Show email/password modal instead of auto-login
  const existing = document.getElementById('social-login-modal');
  if (existing) existing.remove();
  const div = document.createElement('div');
  div.id = 'social-login-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.9);z-index:900;display:flex;align-items:center;justify-content:center;';
  const icon = provider === 'Google'
    ? `<svg width="22" height="22" viewBox="0 0 24 24" style="flex-shrink:0;"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>`
    : `<svg width="22" height="22" viewBox="0 0 24 24" fill="#1877F2"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>`;
  div.innerHTML = `
    <div style="background:var(--dark2);border-radius:8px;padding:44px 40px;max-width:420px;width:90%;position:relative;">
      <button onclick="document.getElementById('social-login-modal').remove()" style="position:absolute;top:16px;right:20px;background:none;border:none;color:var(--gray2);font-size:22px;cursor:pointer;">✕</button>
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">${icon}<h2 style="font-size:1.4rem;font-weight:700;margin:0;">Sign in with ${provider}</h2></div>
      <p style="color:var(--gray2);font-size:14px;margin-bottom:28px;">Enter your ${provider} account email and password to continue.</p>
      <div id="social-login-error" style="display:none;background:rgba(229,9,20,0.15);border:1px solid var(--red);color:#ff6b6b;padding:12px 16px;border-radius:4px;font-size:14px;margin-bottom:16px;"></div>
      <div class="form-group" style="margin-bottom:16px;position:relative;"><input type="email" id="social-email" placeholder=" " style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:14px 16px;font-size:15px;border-radius:4px;" autocomplete="email"><label style="position:absolute;left:16px;top:14px;color:var(--gray2);pointer-events:none;transition:all 0.2s;">Email address</label></div>
      <div class="form-group" style="margin-bottom:24px;position:relative;"><input type="password" id="social-pass" placeholder=" " style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:14px 16px;font-size:15px;border-radius:4px;" autocomplete="current-password" onkeydown="if(event.key==='Enter')confirmSocialLogin('${provider}')"><label style="position:absolute;left:16px;top:14px;color:var(--gray2);pointer-events:none;transition:all 0.2s;">Password</label></div>
      <button onclick="confirmSocialLogin('${provider}')" style="width:100%;background:var(--red);color:#fff;border:none;padding:14px;font-size:16px;font-weight:700;border-radius:4px;cursor:pointer;margin-bottom:12px;">Continue</button>
      <button onclick="document.getElementById('social-login-modal').remove()" style="width:100%;background:transparent;border:1px solid var(--dark4);color:var(--gray2);padding:12px;border-radius:4px;cursor:pointer;font-size:14px;">Cancel</button>
    </div>
  `;
  document.body.appendChild(div);
  setTimeout(() => { const e = document.getElementById('social-email'); if(e) e.focus(); }, 100);
}

function confirmSocialLogin(provider) {
  const lockout = getRateLimitStatus();
  if (lockout.locked) {
    const errEl = document.getElementById('social-login-error');
    if (errEl) { errEl.innerHTML = `<span style="font-size:16px;flex-shrink:0;">⚠️</span><span>Too many failed attempts. Please wait ${lockout.remaining}s.</span>`; errEl.style.display = 'flex'; errEl.classList.remove('shake'); void errEl.offsetWidth; errEl.classList.add('shake'); }
    return;
  }
  const email = (document.getElementById('social-email')?.value || '').trim();
  const pass = document.getElementById('social-pass')?.value || '';
  const errEl = document.getElementById('social-login-error');

  if (!validateEmail(email)) {
    if (errEl) { errEl.innerHTML = '<span style="font-size:16px;flex-shrink:0;">⚠️</span><span>Please enter a valid email address.</span>'; errEl.style.display = 'flex'; errEl.classList.remove('shake'); void errEl.offsetWidth; errEl.classList.add('shake'); } return;
  }
  if (pass.length < 1) {
    if (errEl) { errEl.innerHTML = '<span style="font-size:16px;flex-shrink:0;">⚠️</span><span>Please enter your password.</span>'; errEl.style.display = 'flex'; errEl.classList.remove('shake'); void errEl.offsetWidth; errEl.classList.add('shake'); } return;
  }

  const account = findAccount(email, pass);
  if (!account) {
    recordLoginAttempt();
    if (errEl) { errEl.innerHTML = '<span style="font-size:16px;flex-shrink:0;">⚠️</span><span>Wrong email or password. Please try again.</span>'; errEl.style.display = 'flex'; errEl.classList.remove('shake'); void errEl.offsetWidth; errEl.classList.add('shake'); }
    return;
  }

  document.getElementById('social-login-modal')?.remove();
  loadUserState(email);
  state.loggedIn = true;
  state.currentUser.email = email;
  state.currentUser.name  = account.name || state.currentUser.name;
  state.currentUser.isAdmin = account.isAdmin;
  resetLoginAttempts();
  saveState();

  // Always show cookie popup on every login
  localStorage.removeItem('sf_cookies_accepted');

  if (account.isAdmin) {
    goToProfiles();
  } else {
    const _subKey = 'sf_subscribed_' + btoa(email).substring(0,16);
    if (localStorage.getItem(_subKey)) {
      goToProfiles();
    } else {
      showSubscriptionPage();
    }
  }
  showToast('✅ Signed in with ' + provider + '!');
}

function doRegister() {
  const name  = (document.getElementById('reg-name')?.value || '').trim();
  const email = (document.getElementById('reg-email')?.value || '').trim();
  const pass  = document.getElementById('reg-pass')?.value || '';
  const pass2 = document.getElementById('reg-pass2')?.value || '';
  const errEl = document.getElementById('register-error');

  if (!name) { showAuthError(errEl, 'Please enter your full name.'); return; }
  if (!validateEmail(email)) { showAuthError(errEl, 'Please enter a valid email address.'); return; }
  if (pass.length < 6) { showAuthError(errEl, 'Password must be at least 6 characters.'); return; }
  // FIX 16: Enforce minimum "Fair" strength (score ≥ 2) — re-compute in case meter wasn't shown yet
  checkPasswordStrength(pass);
  if (_lastPwScore < 2) {
    showAuthError(errEl, 'Password is too weak. Add uppercase letters, numbers, or symbols to strengthen it.');
    const container = document.getElementById('pw-strength');
    if (container) container.style.display = 'flex'; // ensure meter is visible
    document.getElementById('reg-pass')?.focus();
    return;
  }
  if (pass !== pass2) { showAuthError(errEl, 'Passwords do not match.'); return; }

  // Check if email is already taken (known accounts or registered)
  const emailLower = email.toLowerCase();
  const knownTaken = KNOWN_ACCOUNTS.some(a => a.email.toLowerCase() === emailLower);
  const regUsers   = getRegisteredUsers();
  const regTaken   = regUsers.some(u => u.email.toLowerCase() === emailLower);
  if (knownTaken || regTaken) {
    showAuthError(errEl, 'An account with this email already exists. Please sign in instead.');
    return;
  }

  // Save new account to persistent storage
  regUsers.push({ name, email, password: pass });
  saveRegisteredUsers(regUsers);

  if (errEl) errEl.style.display = 'none';

  state.loggedIn = true;
  state.currentUser = { ...state.currentUser, name, email, isAdmin: false };
  saveState();
  // New accounts go to subscription page first
  showSubscriptionPage();
}

// FIX: Centralized profile-selection flow
// Shows profiles page once per session; after profile chosen → stays in app
function goToProfiles() {
  state.profileSelected = false;
  showPage('profiles');
}

function showAuthError(el, msg) {
  if (!el) return;
  el.innerHTML = '<span style="font-size:18px;flex-shrink:0;margin-right:8px;">&#9888;</span><span>' + msg + '</span>';
  // Set all styles inline to guarantee visibility regardless of CSS conflicts
  el.setAttribute('style',
    'display:flex !important;' +
    'align-items:center;' +
    'gap:10px;' +
    'background:rgba(229,9,20,0.18);' +
    'border:1.5px solid #e50914;' +
    'color:#ff6b6b;' +
    'padding:13px 16px;' +
    'border-radius:6px;' +
    'font-size:14px;' +
    'font-weight:600;' +
    'margin-bottom:16px;'
  );
  // Trigger shake animation
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

function hideAuthError(el) {
  if (!el) return;
  el.setAttribute('style', 'display:none;');
  el.classList.remove('shake');
}

// ================================================================
// SUBSCRIPTION PAGE — shown to new accounts before profiles
// ================================================================
function showSubscriptionPage() {
  const existing = document.getElementById('subscription-overlay');
  if (existing) existing.remove();

  const isUrdu = _sfActiveLang === 'ur';
  const dir = isUrdu ? 'rtl' : 'ltr';
  const planData = [
    { id:'basic', name: isUrdu ? 'بیسک' : 'Basic', price:'$6.99', quality: isUrdu ? '720p ایچ ڈی' : '720p HD', screens: isUrdu ? '1 اسکرین' : '1 screen', badge:'', features: isUrdu ? ['ایچ ڈی ویڈیو','1 اسٹریم','اشتہارات شامل','1 ڈاؤنلوڈ'] : ['HD video','1 stream','Ads included','1 download'] },
    { id:'standard', name: isUrdu ? 'اسٹینڈرڈ' : 'Standard', price:'$15.49', quality: isUrdu ? '1080p فل ایچ ڈی' : '1080p Full HD', screens: isUrdu ? '2 اسکرینیں' : '2 screens', badge: isUrdu ? 'مقبول' : 'POPULAR', features: isUrdu ? ['فل ایچ ڈی','2 اسٹریم','اشتہار مفت','2 ڈاؤنلوڈ'] : ['Full HD','2 streams','Ad-free','2 downloads'] },
    { id:'premium', name: isUrdu ? 'پریمیم' : 'Premium', price:'$22.99', quality: isUrdu ? '4K الٹرا ایچ ڈی' : '4K Ultra HD', screens: isUrdu ? '4 اسکرینیں' : '4 screens', badge: isUrdu ? 'بہترین قیمت' : 'BEST VALUE', features: isUrdu ? ['4K + HDR','4 اسٹریم','اشتہار مفت','6 ڈاؤنلوڈ','اسپیشل آڈیو'] : ['4K + HDR','4 streams','Ad-free','6 downloads','Spatial audio'] },
  ];
  const featureIcons = isUrdu
    ? [['📺','کسی بھی ڈیوائس پر دیکھیں'],['⬇️','آف لائن ڈاؤنلوڈ کریں'],['👨‍👩‍👧','متعدد پروفائلز'],['🔒','کسی بھی وقت منسوخ کریں']]
    : [['📺','Watch on any device'],['⬇️','Download and watch offline'],['👨‍👩‍👧','Multiple profiles'],['🔒','Cancel anytime']];

  const div = document.createElement('div');
  div.id = 'subscription-overlay';
  div.style.cssText = 'position:fixed;inset:0;background:#141414;z-index:9000;overflow-y:auto;';
  div.dir = dir;
  div.innerHTML = `
    <div style="min-height:100vh;display:flex;flex-direction:column;">
      <nav style="display:flex;justify-content:space-between;align-items:center;padding:20px 40px;border-bottom:1px solid rgba(255,255,255,0.08);">
        <div style="font-size:1.8rem;font-weight:900;color:var(--red);letter-spacing:-1px;">STREAMFLIX</div>
        <div style="display:flex;align-items:center;gap:12px;">
          <button onclick="toggleLangMenu(this)" class="lang-btn" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.2);color:#fff;padding:8px 16px;border-radius:4px;cursor:pointer;font-size:14px;">${isUrdu ? '🌐 اردو ▾' : '🌐 English ▾'}</button>
          <button onclick="doLogout()" style="background:none;border:1px solid var(--gray);color:var(--gray2);padding:8px 20px;border-radius:4px;cursor:pointer;font-size:14px;">${isUrdu ? 'سائن آؤٹ' : 'Sign Out'}</button>
        </div>
      </nav>
      <div style="text-align:center;padding:60px 24px 40px;">
        <div style="display:inline-block;background:rgba(229,9,20,0.15);border:1px solid rgba(229,9,20,0.4);color:#ff6b6b;padding:8px 20px;border-radius:20px;font-size:13px;font-weight:700;margin-bottom:20px;letter-spacing:0.5px;">${t('sub_badge')}</div>
        <h1 style="font-size:2.4rem;font-weight:900;margin-bottom:12px;line-height:1.2;">${t('sub_h1')}</h1>
        <p style="color:var(--gray2);font-size:1.05rem;max-width:500px;margin:0 auto 40px;">${t('sub_p')}</p>

        <div style="display:flex;gap:16px;justify-content:center;flex-wrap:wrap;max-width:960px;margin:0 auto 40px;">
          ${planData.map(p=>`
            <div class="sub-plan-card" data-plan="${p.id}" onclick="selectSubPlan('${p.id}')"
              style="background:var(--dark2);border:2px solid ${p.id==='standard'?'var(--red)':'var(--dark4)'};border-radius:12px;padding:28px 24px;width:260px;cursor:pointer;position:relative;transition:all 0.2s;text-align:${isUrdu?'right':'left'};">
              ${p.badge ? `<div style="position:absolute;top:-12px;left:50%;transform:translateX(-50%);background:var(--red);color:#fff;padding:4px 14px;border-radius:10px;font-size:11px;font-weight:700;letter-spacing:0.5px;white-space:nowrap;">${p.badge}</div>` : ''}
              <div style="font-size:1.1rem;font-weight:700;margin-bottom:4px;">${p.name}</div>
              <div style="font-size:2rem;font-weight:900;color:var(--red);margin-bottom:4px;">${p.price}<span style="font-size:0.85rem;color:var(--gray2);font-weight:400;">/${isUrdu?'مہینہ':'month'}</span></div>
              <div style="font-size:13px;color:var(--gray2);margin-bottom:16px;">${p.quality} · ${p.screens}</div>
              <ul style="list-style:none;padding:0;margin:0;font-size:13px;color:var(--gray2);">
                ${p.features.map(f=>`<li style="padding:4px 0;">✓ ${f}</li>`).join('')}
              </ul>
              <div class="sub-selected-check" style="display:none;margin-top:14px;background:var(--red);color:#fff;border-radius:6px;padding:8px;text-align:center;font-weight:700;font-size:13px;">✓ ${isUrdu?'منتخب':'Selected'}</div>
            </div>
          `).join('')}
        </div>

        <div style="background:rgba(70,211,105,0.1);border:1px solid rgba(70,211,105,0.3);border-radius:12px;padding:24px 32px;max-width:560px;margin:0 auto 40px;text-align:${isUrdu?'right':'left'};display:flex;gap:20px;align-items:center;">
          <div style="font-size:2.5rem;">🎁</div>
          <div>
            <div style="font-weight:700;font-size:1.05rem;margin-bottom:4px;color:#46d369;">${t('sub_trial_title')}</div>
            <div style="font-size:13px;color:var(--gray2);">${t('sub_trial_p')}</div>
          </div>
        </div>

        <button id="sub-continue-btn" onclick="continueFromSubscription()"
          style="background:var(--red);color:#fff;border:none;padding:16px 56px;font-size:1.1rem;font-weight:700;border-radius:6px;cursor:pointer;margin-bottom:12px;transition:all 0.2s;"
          onmouseover="this.style.transform='scale(1.04)';this.style.background='#b20710'"
          onmouseout="this.style.transform='scale(1)';this.style.background='var(--red)'">${t('sub_continue_btn')}</button>
        <div style="font-size:13px;color:var(--gray2);">${t('sub_no_commitments')}</div>
      </div>
      <div style="padding:40px;border-top:1px solid rgba(255,255,255,0.08);max-width:900px;margin:0 auto;width:100%;box-sizing:border-box;">
        <div style="display:flex;gap:32px;flex-wrap:wrap;justify-content:center;text-align:center;">
          ${featureIcons.map(([e,tx])=>`
            <div style="min-width:140px;flex:1;">
              <div style="font-size:2rem;margin-bottom:8px;">${e}</div>
              <div style="font-size:13px;color:var(--gray2);">${tx}</div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(div);
  // Default select standard
  selectSubPlan(_selectedSubPlan || 'standard');
}

let _selectedSubPlan = 'standard';
function selectSubPlan(planId) {
  _selectedSubPlan = planId;
  document.querySelectorAll('.sub-plan-card').forEach(card => {
    const isSelected = card.dataset.plan === planId;
    card.style.borderColor = isSelected ? 'var(--red)' : 'var(--dark4)';
    card.style.background = isSelected ? 'rgba(229,9,20,0.12)' : 'var(--dark2)';
    card.style.transform = isSelected ? 'translateY(-6px)' : 'translateY(0)';
    card.style.boxShadow = isSelected ? '0 8px 32px rgba(229,9,20,0.25)' : 'none';
    const check = card.querySelector('.sub-selected-check');
    if (check) check.style.display = isSelected ? 'block' : 'none';
  });
  const btn = document.getElementById('sub-continue-btn');
  if (btn) {
    const names = { basic: _sfActiveLang === 'ur' ? '\u0628\u06cc\u0633\u06a9' : 'Basic', standard: _sfActiveLang === 'ur' ? '\u0627\u0633\u0679\u06cc\u0646\u0688\u0631\u0688' : 'Standard', premium: _sfActiveLang === 'ur' ? '\u067e\u0631\u06cc\u0645\u06cc\u0645' : 'Premium' };
    const label = _sfActiveLang === 'ur' ? `\u0645\u0641\u062a \u0679\u0631\u0627\u0626\u0644 \u0634\u0631\u0648\u0639 \u06a9\u0631\u06cc\u06ba \u2014 ${names[planId]} \u2190` : `Start Free Trial \u2014 ${names[planId]} \u2192`;
    btn.textContent = label;
  }
}

function continueFromSubscription() {
  state.selectedPlan = _selectedSubPlan;
  saveState();
  showPaymentOverlay();
}

function showPaymentOverlay() {
  const existing = document.getElementById('payment-overlay');
  if (existing) existing.remove();

  const isUrdu = _sfActiveLang === 'ur';
  const dir = isUrdu ? 'rtl' : 'ltr';
  const planNames = { basic:'Basic', standard:'Standard', premium:'Premium' };
  const planPrices = { basic:'$6.99', standard:'$15.49', premium:'$22.99' };
  const selectedPlan = _selectedSubPlan || 'standard';
  const planName = planNames[selectedPlan] || 'Standard';
  const planPrice = planPrices[selectedPlan] || '$15.49';

  const div = document.createElement('div');
  div.id = 'payment-overlay';
  div.style.cssText = 'position:fixed;inset:0;background:#141414;z-index:9500;overflow-y:auto;';
  div.dir = dir;
  div.innerHTML = `
    <div style="min-height:100vh;display:flex;flex-direction:column;">
      <nav style="display:flex;justify-content:space-between;align-items:center;padding:20px 40px;border-bottom:1px solid rgba(255,255,255,0.08);">
        <div style="font-size:1.8rem;font-weight:900;color:var(--red);letter-spacing:-1px;">STREAMFLIX</div>
        <button onclick="document.getElementById('payment-overlay').remove();" style="background:none;border:1px solid var(--gray);color:var(--gray2);padding:8px 20px;border-radius:4px;cursor:pointer;font-size:14px;">← ${isUrdu ? 'واپس' : 'Back'}</button>
      </nav>

      <div style="max-width:860px;margin:0 auto;padding:48px 24px;width:100%;box-sizing:border-box;">
        <div style="text-align:center;margin-bottom:36px;">
          <div style="display:inline-block;background:rgba(70,211,105,0.12);border:1px solid rgba(70,211,105,0.35);color:#46d369;padding:7px 18px;border-radius:20px;font-size:13px;font-weight:700;margin-bottom:16px;">🎁 ${isUrdu ? '7 دن مفت ٹرائل' : '7-Day Free Trial'}</div>
          <h1 style="font-size:2rem;font-weight:900;margin:0 0 10px;">${isUrdu ? 'ادائیگی کی تفصیلات درج کریں' : 'Enter Payment Details'}</h1>
          <p style="color:var(--gray2);font-size:0.95rem;max-width:480px;margin:0 auto;">${isUrdu ? 'آج کوئی چارج نہیں — 7 دن کے مفت ٹرائل کے بعد ' + planPrice + '/مہینہ' : 'No charge today — ' + planPrice + '/month after your 7-day free trial'}</p>
        </div>

        <div style="display:flex;gap:28px;flex-wrap:wrap;align-items:flex-start;justify-content:center;">

          <!-- Payment Methods -->
          <div style="flex:1;min-width:300px;max-width:480px;background:var(--dark2);border-radius:14px;padding:28px;">
            <h2 style="font-size:1.1rem;font-weight:700;margin:0 0 20px;">${isUrdu ? 'ادائیگی کا طریقہ' : 'Payment Method'}</h2>
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:24px;">
              <button type="button" class="pov-tab pov-active" onclick="povSwitch(this,'pov-card')" style="background:var(--red);border:none;color:#fff;padding:9px 14px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;">💳 ${isUrdu ? 'کارڈ' : 'Card'}</button>
              <button type="button" class="pov-tab" onclick="povSwitch(this,'pov-paypal')" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#ccc;padding:9px 14px;border-radius:7px;cursor:pointer;font-size:13px;">🅿️ PayPal</button>
              <button type="button" class="pov-tab" onclick="povSwitch(this,'pov-jazzcash')" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#ccc;padding:9px 14px;border-radius:7px;cursor:pointer;font-size:13px;">📱 JazzCash</button>
              <button type="button" class="pov-tab" onclick="povSwitch(this,'pov-easypaisa')" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#ccc;padding:9px 14px;border-radius:7px;cursor:pointer;font-size:13px;">💚 Easypaisa</button>
            </div>

            <!-- Card Form -->
            <div id="pov-card" class="pov-form">
              <div style="margin-bottom:16px;">
                <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:6px;">${isUrdu ? 'کارڈ ہولڈر کا نام' : 'Cardholder Name'}</label>
                <input id="pov-name" type="text" placeholder="${isUrdu ? 'مکمل نام' : 'Full Name'}" style="width:100%;background:var(--dark4);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:12px 14px;border-radius:7px;font-size:14px;box-sizing:border-box;outline:none;" onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='rgba(255,255,255,0.15)'">
              </div>
              <div style="margin-bottom:16px;">
                <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:6px;">${isUrdu ? 'کارڈ نمبر' : 'Card Number'}</label>
                <input id="pov-cardnum" type="text" placeholder="1234 5678 9012 3456" maxlength="19" oninput="let v=this.value.replace(/\\D/g,'').substring(0,16);this.value=v.replace(/(.{4})/g,'$1 ').trim();" style="width:100%;background:var(--dark4);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:12px 14px;border-radius:7px;font-size:14px;box-sizing:border-box;outline:none;letter-spacing:2px;" onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='rgba(255,255,255,0.15)'">
              </div>
              <div style="display:flex;gap:12px;">
                <div style="flex:1;">
                  <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:6px;">${isUrdu ? 'میعاد ختم' : 'Expiry Date'}</label>
                  <input id="pov-expiry" type="text" placeholder="MM/YY" maxlength="5" oninput="let v=this.value.replace(/\\D/g,'').substring(0,4);if(v.length>2)v=v.substring(0,2)+'/'+v.substring(2);this.value=v;" style="width:100%;background:var(--dark4);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:12px 14px;border-radius:7px;font-size:14px;box-sizing:border-box;outline:none;" onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='rgba(255,255,255,0.15)'">
                </div>
                <div style="flex:1;">
                  <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:6px;">CVV</label>
                  <input id="pov-cvv" type="password" placeholder="•••" maxlength="4" style="width:100%;background:var(--dark4);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:12px 14px;border-radius:7px;font-size:14px;box-sizing:border-box;outline:none;" onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='rgba(255,255,255,0.15)'">
                </div>
              </div>
            </div>

            <!-- PayPal Form -->
            <div id="pov-paypal" class="pov-form" style="display:none;">
              <div style="margin-bottom:16px;">
                <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:6px;">PayPal Email</label>
                <input id="pov-pp-email" type="email" placeholder="your@email.com" style="width:100%;background:var(--dark4);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:12px 14px;border-radius:7px;font-size:14px;box-sizing:border-box;outline:none;" onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='rgba(255,255,255,0.15)'">
              </div>
              <p style="color:var(--gray2);font-size:13px;">You'll be redirected to PayPal to confirm your details securely.</p>
            </div>

            <!-- JazzCash Form -->
            <div id="pov-jazzcash" class="pov-form" style="display:none;">
              <div style="margin-bottom:16px;">
                <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:6px;">${isUrdu ? 'موبائل نمبر' : 'Mobile Number'}</label>
                <input id="pov-jc-mobile" type="tel" placeholder="0300-1234567" style="width:100%;background:var(--dark4);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:12px 14px;border-radius:7px;font-size:14px;box-sizing:border-box;outline:none;" onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='rgba(255,255,255,0.15)'">
              </div>
              <div>
                <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:6px;">MPIN</label>
                <input id="pov-jc-pin" type="password" placeholder="6-digit MPIN" maxlength="6" style="width:100%;background:var(--dark4);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:12px 14px;border-radius:7px;font-size:14px;box-sizing:border-box;outline:none;" onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='rgba(255,255,255,0.15)'">
              </div>
            </div>

            <!-- Easypaisa Form -->
            <div id="pov-easypaisa" class="pov-form" style="display:none;">
              <div style="margin-bottom:16px;">
                <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:6px;">${isUrdu ? 'موبائل نمبر' : 'Mobile Number'}</label>
                <input id="pov-ep-mobile" type="tel" placeholder="0300-1234567" style="width:100%;background:var(--dark4);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:12px 14px;border-radius:7px;font-size:14px;box-sizing:border-box;outline:none;" onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='rgba(255,255,255,0.15)'">
              </div>
              <div>
                <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:6px;">PIN</label>
                <input id="pov-ep-pin" type="password" placeholder="4-digit PIN" maxlength="4" style="width:100%;background:var(--dark4);border:1px solid rgba(255,255,255,0.15);color:#fff;padding:12px 14px;border-radius:7px;font-size:14px;box-sizing:border-box;outline:none;" onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='rgba(255,255,255,0.15)'">
              </div>
            </div>
          </div>

          <!-- Order Summary -->
          <div style="min-width:260px;max-width:320px;width:100%;">
            <div style="background:var(--dark2);border-radius:14px;padding:24px;margin-bottom:16px;">
              <h3 style="font-size:1rem;font-weight:700;margin:0 0 18px;">${isUrdu ? 'آرڈر کا خلاصہ' : 'Order Summary'}</h3>
              <div style="display:flex;justify-content:space-between;margin-bottom:10px;font-size:14px;"><span style="color:var(--gray2);">${planName} ${isUrdu ? 'پلان' : 'Plan'}</span><span>${planPrice}</span></div>
              <div style="display:flex;justify-content:space-between;margin-bottom:10px;font-size:14px;"><span style="color:var(--gray2);">${isUrdu ? '7 دن مفت ٹرائل' : '7-day free trial'}</span><span style="color:#46d369;">${isUrdu ? 'مفت' : 'FREE'}</span></div>
              <div style="border-top:1px solid rgba(255,255,255,0.08);margin:12px 0;"></div>
              <div style="display:flex;justify-content:space-between;font-weight:700;font-size:1rem;"><span>${isUrdu ? 'آج کل کی رقم' : 'Due today'}</span><span style="color:#46d369;">$0.00</span></div>
              <p style="font-size:12px;color:var(--gray2);margin:10px 0 0;">${isUrdu ? 'ٹرائل کے بعد' : 'After trial'}: ${planPrice}/${isUrdu ? 'مہینہ' : 'month'}</p>
            </div>

            <button onclick="povSubmit()" style="width:100%;background:var(--red);color:#fff;border:none;padding:15px;font-size:1rem;font-weight:700;border-radius:8px;cursor:pointer;transition:all 0.2s;margin-bottom:10px;"
              onmouseover="this.style.background='#b20710'"
              onmouseout="this.style.background='var(--red)'">
              ${isUrdu ? '✓ مفت ٹرائل شروع کریں' : '✓ Start Free Trial'}
            </button>

            <div style="text-align:center;font-size:12px;color:var(--gray2);">🔒 ${isUrdu ? '256-bit SSL سے محفوظ' : 'Secured with 256-bit SSL'}</div>

            <div style="background:rgba(70,211,105,0.08);border:1px solid rgba(70,211,105,0.2);border-radius:8px;padding:14px;margin-top:14px;font-size:12px;color:var(--gray2);line-height:1.6;">
              ${isUrdu ? '✓ آج کوئی چارج نہیں<br>✓ کسی بھی وقت منسوخ کریں<br>✓ ٹرائل کے بعد خودکار ادائیگی' : '✓ No charge today<br>✓ Cancel anytime before trial ends<br>✓ Billed automatically after trial'}
            </div>
          </div>

        </div>
      </div>
    </div>
  `;
  document.body.appendChild(div);
}

// Track which payment tab is active in the overlay
let _povActiveTab = 'pov-card';
function povSwitch(btn, formId) {
  _povActiveTab = formId;
  document.querySelectorAll('.pov-tab').forEach(b => {
    b.style.background = 'rgba(255,255,255,0.08)';
    b.style.border = '1px solid rgba(255,255,255,0.15)';
    b.style.color = '#ccc';
  });
  btn.style.background = 'var(--red)';
  btn.style.border = 'none';
  btn.style.color = '#fff';
  document.querySelectorAll('.pov-form').forEach(f => f.style.display = 'none');
  const form = document.getElementById(formId);
  if (form) form.style.display = 'block';
}

function povSubmit() {
  const activeForm = _povActiveTab || 'pov-card';

  if (activeForm === 'pov-card') {
    const name = document.getElementById('pov-name')?.value?.trim();
    const cardNum = document.getElementById('pov-cardnum')?.value?.replace(/\s/g,'');
    const expiry = document.getElementById('pov-expiry')?.value;
    const cvv = document.getElementById('pov-cvv')?.value;
    if (!name) { showToast('❌ Please enter the cardholder name'); return; }
    if (!cardNum || cardNum.length !== 16) { showToast('❌ Enter a valid 16-digit card number'); return; }
    if (!expiry || !/^\d{2}\/\d{2}$/.test(expiry)) { showToast('❌ Enter expiry as MM/YY'); return; }
    if (!cvv || cvv.length < 3) { showToast('❌ Enter a valid CVV'); return; }
  } else if (activeForm === 'pov-paypal') {
    const email = document.getElementById('pov-pp-email')?.value?.trim();
    if (!email || !email.includes('@')) { showToast('❌ Enter a valid PayPal email'); return; }
  } else if (activeForm === 'pov-jazzcash') {
    const mobile = document.getElementById('pov-jc-mobile')?.value?.replace(/\D/g,'');
    const pin = document.getElementById('pov-jc-pin')?.value;
    if (!mobile || mobile.length !== 11) { showToast('❌ Enter an 11-digit mobile number'); return; }
    if (!pin || pin.length < 4) { showToast('❌ Enter your MPIN'); return; }
  } else if (activeForm === 'pov-easypaisa') {
    const mobile = document.getElementById('pov-ep-mobile')?.value?.replace(/\D/g,'');
    const pin = document.getElementById('pov-ep-pin')?.value;
    if (!mobile || mobile.length !== 11) { showToast('❌ Enter an 11-digit mobile number'); return; }
    if (!pin || pin.length < 4) { showToast('❌ Enter your PIN'); return; }
  }

  // Payment details collected — complete subscription
  const planNames = { basic:'Basic', standard:'Standard', premium:'Premium' };
  state.currentUser.plan = planNames[_selectedSubPlan] || 'Premium';
  state.currentUser.planId = _selectedSubPlan;
  saveState();

  const _email = state.currentUser?.email || '';
  if (_email) {
    const _subKey = 'sf_subscribed_' + btoa(_email).substring(0,16);
    localStorage.setItem(_subKey, '1');
  }

  document.getElementById('payment-overlay')?.remove();
  document.getElementById('subscription-overlay')?.remove();
  showToast('🎉 7-day free trial started! Enjoy StreamFlix!');
  goToProfiles();
}

function doLogout() {
  state.loggedIn = false;
  state.profileSelected = false;
  sessionStorage.removeItem('sf_profileSelected');
  saveState();
  showPage('landing');
}

// FIX: selectProfile → auto-navigate to home with animation; never shows profile page again in same session
function selectProfile(profile) {
  if (typeof profile === 'string') profile = JSON.parse(profile);
  if (profile.add) { openAddProfileModal(); return; }

  state.profileSelected = true;
  sessionStorage.setItem('sf_profileSelected', 'true');

  if (profile.kids) {
    state.currentUser.name = 'Kids';
    updateUserUI();
    showAppWithAnimation(() => openKidsMode());
    return;
  }

  state.currentUser.name = profile.name;
  saveState();
  updateUserUI();
  showAppWithAnimation();
  // Always show cookie popup on every login (force=true)
  showCookiePopup(true);
}

// Animated transition: profiles overlay → home
function showAppWithAnimation(callback) {
  const overlay = document.getElementById('profiles');
  if (overlay) {
    overlay.style.transition = 'opacity 0.4s ease';
    overlay.style.opacity = '0';
  }
  setTimeout(() => {
    if (overlay) { overlay.style.display = 'none'; overlay.style.opacity = ''; overlay.style.transition = ''; }
    showApp();
    if (callback) callback();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, 400);
}

function updateUserUI() {
  // FIX Bug#2: Don't touch nav/avatar UI when not logged in (called during DOMContentLoaded
  // on landing page before any user is authenticated — all elements are either absent or
  // showing guest state, so writing to them is harmless but misleading; skip cleanly).
  if (!state.loggedIn) return;
  // Show/hide admin link based on role
  const adminLink = document.getElementById('admin-nav-link');
  if (adminLink) adminLink.style.display = state.currentUser.isAdmin ? 'block' : 'none';
  document.body.dataset.admin = state.currentUser.isAdmin ? 'true' : 'false';
  const n = state.currentUser.name || 'A';
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('nav-avatar', n[0].toUpperCase());
  set('dd-avatar', n[0].toUpperCase());
  set('dropdown-username', n);
  set('acc-name', n);
  set('acc-avatar', n[0].toUpperCase());
  set('cw-username', n);
  updateMyListBadge();
}

function updateMyListBadge() {
  const badge = document.getElementById('mylist-badge');
  if (!badge) return;
  const count = state.myList.length;
  if (count > 0) { badge.textContent = count; badge.style.display = 'inline'; }
  else badge.style.display = 'none';
}

// ================================================================
// PASSWORD STRENGTH — FIX: starts scoring at 6+ chars
// ================================================================
let _lastPwScore = 0; // FIX 16: track strength so doRegister can enforce minimum

function checkPasswordStrength(pass) {
  const container = document.getElementById('pw-strength');
  const label = document.getElementById('pw-label');
  if (!container) return;
  if (!pass) { container.style.display = 'none'; _lastPwScore = 0; return; }
  container.style.display = 'flex';

  let score = 0;
  if (pass.length >= 6) score++;
  if (pass.length >= 10) score++;
  if (/[A-Z]/.test(pass) && /[0-9]/.test(pass)) score++;
  if (/[^A-Za-z0-9]/.test(pass)) score++;

  _lastPwScore = score; // expose for doRegister validation

  const colors = ['#e50914','#ff6b35','#f9c74f','#46d369'];
  const labels = ['Weak','Fair','Good','Strong'];
  const idx = Math.max(0, Math.min(score, 4) - 1);

  for (let i = 1; i <= 4; i++) {
    const bar = document.getElementById('pw-bar-' + i);
    if (bar) bar.style.background = i <= score ? colors[idx] : 'var(--dark4)';
  }
  if (label) { label.textContent = labels[idx] || 'Weak'; label.style.color = colors[idx] || colors[0]; }
}

// ================================================================
// ADD PROFILE MODAL
// ================================================================
const AVATAR_COLORS = ['#e50914','#b20710','#0071eb','#46d369','#ff6b35','#f9c74f','#a855f7','#06b6d4'];
const AVATAR_EMOJIS = ['😎','🦁','🐯','🦊','🐺','🎭','🌟','🚀','🎸','🎮','🏆','🍿'];

function openAddProfileModal() {
  const existing = document.getElementById('add-profile-modal');
  if (existing) { existing.style.display = 'flex'; return; }
  const div = document.createElement('div');
  div.id = 'add-profile-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.9);z-index:1000;display:flex;align-items:center;justify-content:center;';
  div.setAttribute('role','dialog');
  div.setAttribute('aria-modal','true');
  div.innerHTML = `
    <div style="background:#1f1f1f;border-radius:12px;padding:44px 40px;max-width:500px;width:92%;position:relative;max-height:90vh;overflow-y:auto;">
      <button onclick="document.getElementById('add-profile-modal').remove()" style="position:absolute;top:16px;right:20px;background:none;border:none;color:var(--gray2);font-size:22px;cursor:pointer;">✕</button>
      <h2 style="font-size:1.6rem;font-weight:700;margin-bottom:6px;">Add Profile</h2>
      <p style="color:var(--gray2);font-size:14px;margin-bottom:28px;">Who's this profile for?</p>

      <div style="display:flex;justify-content:center;margin-bottom:28px;">
        <div id="new-profile-avatar" style="width:90px;height:90px;border-radius:10px;background:#e50914;display:flex;align-items:center;justify-content:center;font-size:50px;font-weight:700;cursor:pointer;border:3px solid transparent;transition:all 0.2s;" onclick="cycleAvatar()">A</div>
      </div>

      <div style="margin-bottom:20px;">
        <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:8px;font-weight:600;letter-spacing:0.5px;">PROFILE NAME</label>
        <input type="text" id="new-profile-name" placeholder="Enter name..." maxlength="20"
          style="width:100%;background:var(--dark3);border:2px solid var(--dark4);color:var(--white);padding:13px 16px;font-size:15px;border-radius:6px;outline:none;transition:border-color 0.2s;"
          oninput="updateNewAvatarInitial(this.value)"
          onfocus="this.style.borderColor='var(--red)'" onblur="this.style.borderColor='var(--dark4)'"
          onkeydown="if(event.key==='Enter')saveNewProfile()">
      </div>

      <div style="margin-bottom:28px;">
        <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:12px;font-weight:600;letter-spacing:0.5px;">AVATAR COLOR</label>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          ${AVATAR_COLORS.map((c,i) => `<div onclick="setAvatarColor('${c}')" style="width:32px;height:32px;border-radius:50%;background:${c};cursor:pointer;border:2px solid transparent;transition:all 0.15s;" data-color="${c}" class="color-swatch"></div>`).join('')}
        </div>
      </div>

      <div style="margin-bottom:28px;">
        <label style="display:block;font-size:13px;color:var(--gray2);margin-bottom:12px;font-weight:600;letter-spacing:0.5px;">KIDS PROFILE?</label>
        <label style="display:flex;align-items:center;gap:12px;cursor:pointer;font-size:15px;">
          <label class="toggle-switch"><input type="checkbox" id="new-profile-kids"><span class="toggle-track"></span></label>
          <span>Enable Kids mode (safe content only)</span>
        </label>
      </div>

      <div id="add-profile-error" style="display:none;color:#ff6b6b;font-size:13px;margin-bottom:12px;"></div>
      <div style="display:flex;gap:12px;">
        <button onclick="saveNewProfile()" style="flex:1;background:var(--white);color:var(--black);border:none;padding:14px;border-radius:6px;font-weight:700;font-size:15px;cursor:pointer;">Add Profile</button>
        <button onclick="document.getElementById('add-profile-modal').remove()" style="flex:1;background:transparent;border:1px solid var(--gray);color:var(--gray2);padding:14px;border-radius:6px;cursor:pointer;font-size:15px;">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(div);
  setTimeout(() => document.getElementById('new-profile-name')?.focus(), 100);
}

let _avatarColorIdx = 0;
function cycleAvatar() {
  _avatarColorIdx = (_avatarColorIdx + 1) % AVATAR_COLORS.length;
  setAvatarColor(AVATAR_COLORS[_avatarColorIdx]);
}
function setAvatarColor(color) {
  const av = document.getElementById('new-profile-avatar');
  if (av) av.style.background = color;
  document.querySelectorAll('.color-swatch').forEach(s => {
    s.style.borderColor = s.dataset.color === color ? '#fff' : 'transparent';
    s.style.transform = s.dataset.color === color ? 'scale(1.2)' : 'scale(1)';
  });
}
function updateNewAvatarInitial(val) {
  const av = document.getElementById('new-profile-avatar');
  if (av) av.textContent = val ? val[0].toUpperCase() : 'A';
}
function saveNewProfile() {
  const name = (document.getElementById('new-profile-name')?.value || '').trim();
  const errEl = document.getElementById('add-profile-error');
  if (!name) { if(errEl){errEl.textContent='Please enter a profile name.';errEl.style.display='block';} return; }
  if (PROFILES.some(p => !p.add && p.name && p.name.toLowerCase() === name.toLowerCase())) {
    if(errEl){errEl.textContent='A profile with that name already exists.';errEl.style.display='block';} return;
  }
  const color = document.getElementById('new-profile-avatar')?.style.background || '#e50914';
  const kids = document.getElementById('new-profile-kids')?.checked || false;
  // Insert before the "Add" tile
  const addIdx = PROFILES.findIndex(p => p.add);
  const newProfile = { name, color, initial: name[0].toUpperCase(), kids };
  if (addIdx >= 0) PROFILES.splice(addIdx, 0, newProfile);
  else PROFILES.push(newProfile);

  document.getElementById('add-profile-modal')?.remove();
  renderProfiles();
  showToast('✅ Profile "' + name + '" added!');
}

// Manage Profiles overlay
function openManageProfiles() {
  const existing = document.getElementById('manage-profiles-modal');
  if (existing) { existing.style.display = 'flex'; return; }
  const div = document.createElement('div');
  div.id = 'manage-profiles-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.92);z-index:1000;display:flex;align-items:center;justify-content:center;';
  function buildContent() {
    return `
      <div style="background:#1f1f1f;border-radius:12px;padding:44px 40px;max-width:560px;width:92%;position:relative;max-height:90vh;overflow-y:auto;">
        <button onclick="document.getElementById('manage-profiles-modal').remove()" style="position:absolute;top:16px;right:20px;background:none;border:none;color:var(--gray2);font-size:22px;cursor:pointer;">✕</button>
        <h2 style="font-size:1.6rem;font-weight:700;margin-bottom:6px;">Manage Profiles</h2>
        <p style="color:var(--gray2);font-size:14px;margin-bottom:28px;">Add, edit or remove profiles</p>
        <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:28px;">
          ${PROFILES.filter(p=>!p.add).map((p,i)=>`
            <div style="display:flex;align-items:center;gap:16px;background:var(--dark2);border-radius:8px;padding:14px 18px;">
              <div style="width:48px;height:48px;border-radius:6px;background:${p.color||'#333'};display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:700;flex-shrink:0;">${p.initial||p.name[0]}</div>
              <div style="flex:1;">
                <div style="font-weight:700;font-size:15px;">${sanitize(p.name)}</div>
                <div style="font-size:12px;color:var(--gray2);">${p.kids?'Kids Profile':'Standard'}</div>
              </div>
              <button onclick="deleteProfile(${i})" style="background:rgba(229,9,20,0.15);border:1px solid var(--red);color:var(--red);padding:7px 16px;border-radius:4px;cursor:pointer;font-size:13px;font-weight:600;">Remove</button>
            </div>
          `).join('')}
        </div>
        <button onclick="document.getElementById('manage-profiles-modal').remove();openAddProfileModal();" style="width:100%;background:var(--red);color:#fff;border:none;padding:13px;border-radius:6px;font-weight:700;font-size:15px;cursor:pointer;">+ Add New Profile</button>
      </div>
    `;
  }
  div.innerHTML = buildContent();
  window._rebuildManageProfiles = () => { div.innerHTML = buildContent(); };
  document.body.appendChild(div);
}

function deleteProfile(idx) {
  const realProfiles = PROFILES.filter(p=>!p.add);
  const profile = realProfiles[idx];
  if (!profile) return;
  if (profile.name === state.currentUser.name) { showToast('⚠️ Cannot delete currently active profile'); return; }
  const spliceIdx = PROFILES.indexOf(profile);
  if (spliceIdx >= 0) PROFILES.splice(spliceIdx, 1);
  showToast('Profile "' + profile.name + '" removed');
  if (window._rebuildManageProfiles) window._rebuildManageProfiles();
  renderProfiles();
}

// ================================================================
// RENDER PROFILES
// ================================================================
function renderProfiles() {
  const grid = document.getElementById('profiles-grid');
  if (!grid) return;
  grid.innerHTML = PROFILES.map(p => {
    // FIX: Use data attributes instead of JSON in onclick (XSS safety)
    const dataAttrs = p.add ? 'data-add="true"'
      : p.kids ? `data-name="Kids" data-color="#0071eb" data-initial="K" data-kids="true"`
      : `data-name="${sanitize(p.name)}" data-color="${p.color||'#333'}" data-initial="${p.initial||''}"`;
    return `
    <div class="profile-card sf-profile-entry" ${dataAttrs} onclick="handleProfileClick(this)">
      ${p.add
        ? `<div class="avatar-icon" style="background:var(--dark3);font-size:50px;color:var(--gray);">＋</div>`
        : `<div class="avatar-icon" style="background:${p.color||'#333'};font-size:${p.initial?'60px':'0'};">${p.initial||''}</div>`
      }
      <div class="profile-name">${sanitize(p.name)}</div>
    </div>
  `}).join('');

  // Stagger-animate entries
  setTimeout(() => {
    document.querySelectorAll('.sf-profile-entry').forEach((el, i) => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(30px)';
      el.style.transition = `opacity 0.4s ease ${i * 0.1}s, transform 0.4s ease ${i * 0.1}s`;
      setTimeout(() => { el.style.opacity = '1'; el.style.transform = 'translateY(0)'; }, 50);
    });
  }, 50);
}

function handleProfileClick(el) {
  const profile = el.dataset.add ? { add: true }
    : {
        name: el.dataset.name,
        color: el.dataset.color,
        initial: el.dataset.initial,
        kids: el.dataset.kids === 'true',
      };
  selectProfile(profile);
}

// Simple HTML sanitizer
function sanitize(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ================================================================
// RENDER HOME — FIX: stable row order per session
// ================================================================
function renderHome() {
  // FIX: error boundary — a single bad movie object can't blank the whole page
  try {
    updateUserUI();
    renderHero();
    renderContinueWatching();
    renderTop10();

    // Above-fold rows render immediately
    renderRow('trending-track', SHUFFLED_MOVIES.filter(m => m.img).slice(0, 10));
    renderRow('popular-track',  SHUFFLED_MOVIES.filter(m => m.img).slice(10, 20));
    renderRow('new-rel-track',  [...MOVIES].filter(m => m.img).reverse().slice(0, 10));

    // FIX: below-fold rows deferred via sfDeferSection (IntersectionObserver in ui.js)
    // This unblocks the main thread and cuts hundreds of ms from time-to-interactive
    const defer = (typeof sfDeferSection === 'function') ? sfDeferSection : (id, fn) => fn();

    // FIX #19: Use the *most recently* watched movie for the BYW label.
    // state.watched is appended in play order, so the last element is the
    // latest watch. state.watched[0] is the oldest watch this session.
    const lastWatchedId = state.watched.length
      ? state.watched[state.watched.length - 1]
      : null;
    const bywMovie = MOVIES.find(m => m.id === (lastWatchedId || 1));
    if (bywMovie) {
      const bywtitle = document.getElementById('byw-title');
      if (bywtitle) bywtitle.textContent = '"' + bywMovie.title + '"';
    }

    // FIX: filter to only items with actual images, cap each row at 10 for performance
    const withImg = arr => arr.filter(m => m.img && !m.img.includes('FALLBACK'));

    defer('action-section',     () => renderRow('action-track',      withImg(MOVIES.filter(m => m.genre.includes('Action')  || m.genre.includes('Thriller'))).slice(0,10)));
    defer('comedy-section',     () => renderRow('comedy-track',      withImg(MOVIES.filter(m => m.genre.includes('Comedy')  || m.genre.includes('Drama') || m.genre.includes('Romance'))).slice(0,10)));
    defer('byw-section',        () => renderRow('byw-track',         withImg(SHUFFLED_MOVIES).slice(3, 13)));
    defer('horror-section',     () => renderRow('horror-track',      withImg(MOVIES.filter(m => m.genre.includes('Horror')  || m.genre.includes('Thriller'))).slice(0,10)));
    defer('originals-section',  () => renderRow('originals-track',   withImg(MOVIES.filter(m => m.tags.some(t => t.includes('Original')) || m.tags.some(t => t.includes('Critically')))).slice(0,10)));
    defer('anime-section',      () => renderRow('anime-track',       withImg(MOVIES.filter(m => m.genre.includes('Anime'))).slice(0,12)));
    defer('intl-section',       () => renderRow('intl-track',        withImg(MOVIES.filter(m => m.lang !== 'English')).slice(0,12)));
    defer('crime-section',      () => renderRow('crime-track',       withImg(MOVIES.filter(m => m.genre.includes('Crime')   || m.genre.includes('Mystery'))).slice(0,10)));
    defer('awards-section',     () => renderRow('awards-track',      withImg(MOVIES.filter(m => m.tags.some(t => t.toLowerCase().includes('award')) || m.match >= 96)).slice(0,10)));
    defer('binge-section',      () => renderRow('binge-track',       withImg(MOVIES.filter(m => { if (m.type !== 'series') return false; const n = parseInt(m.seasons); return Number.isFinite(n) ? n >= 2 : false; })).slice(0,10)));
    defer('scifi-section',      () => renderRow('scifi-track',       withImg(MOVIES.filter(m => m.genre.includes('Sci-Fi')  || m.genre.includes('Fantasy'))).slice(0,10)));
    defer('standup-section',    () => renderRow('standup-track',     withImg(MOVIES.filter(m => m.genre.includes('Comedy')  && (m.type === 'movie' || m.tags.some(t => t.includes('Stand-Up') || t.includes('Special'))))).slice(0,12)));
    defer('docs-section',       () => renderRow('docs-track',        withImg(MOVIES.filter(m => m.genre.includes('Documentary') || m.genre.includes('Nature'))).slice(0,12)));
    defer('romance-section',    () => renderRow('romance-track',     withImg(MOVIES.filter(m => m.genre.includes('Romance') || (m.genre.includes('Drama') && m.tags.some(t => t.includes('Romantic') || t.includes('Love'))))).slice(0,10)));
    defer('mostwatched-section',() => renderRow('mostwatched-track', withImg(SHUFFLED_MOVIES).slice(10, 20)));
    defer('blockbuster-section',() => renderRow('blockbuster-track', withImg(MOVIES.filter(m => m.type === 'movie' && m.match >= 85)).slice(0,10)));
    defer('mindbend-section',   () => renderRow('mindbend-track',    withImg(MOVIES.filter(m => m.tags.some(t => t.includes('Mind-Bending') || t.includes('Psychological') || t.includes('Tense') || t.includes('Twists')))).slice(0,10)));
    defer('critacc-section',    () => renderRow('critacc-track',     withImg(MOVIES.filter(m => m.tags.some(t => t.includes('Critically Acclaimed') || t.includes('Award Winning') || t.includes('Legendary')))).slice(0,10)));
    defer('epic-section',       () => renderRow('epic-track',        withImg(MOVIES.filter(m => m.tags.some(t => t.includes('Epic') || t.includes('Adventure')) || m.genre.includes('Adventure'))).slice(0,10)));

    // FIX Bug#1: Use startHeroRotation() (calls clearInterval first → no duplicate timers)
    // instead of renderHeroDots() alone which updated dots but never cleared old timers.
    renderHeroDots();
    startHeroRotation();
  } catch(err) {
    console.error('StreamFlix: renderHome error', err);
    showToast('⚠️ Some content failed to load. Refresh to try again.');
  }
}

function renderHero() {
  const heroId = HERO_MOVIES[heroIndex];
  const movie = MOVIES.find(m => m.id === heroId) || MOVIES[0];
  const banner = document.getElementById('hero-banner');
  if (!banner) return;
  const bg = movie.backdrop || movie.img || FALLBACK_BACKDROP;

  // Smooth fade between banners
  banner.style.transition = 'opacity 0.6s ease';
  banner.style.opacity = '0';

  const _applyBg = (src) => {
    // Set background image — CSS ::before handles the gradient overlay
    banner.style.backgroundImage = `url('${encodeURI(src).replace(/%25/g,'%')}')`;
    banner.style.backgroundSize = 'cover';
    banner.style.backgroundPosition = 'center top';
    banner.style.backgroundRepeat = 'no-repeat';
    setTimeout(() => { banner.style.opacity = '1'; }, 30);
  };

  const probe = new Image();
  probe.onload  = () => _applyBg(bg);
  probe.onerror = () => _applyBg(movie.img || FALLBACK_BACKDROP);
  probe.src = bg;

  const ratingEl = document.getElementById('hero-rating');
  if (ratingEl) ratingEl.textContent = movie.rating;

  const contentEl = document.getElementById('hero-content');
  if (contentEl) contentEl.innerHTML = `
    <div class="hero-series-badge"><span class="n-badge">N</span> ${movie.type === 'series' ? 'SERIES' : 'FILM'}</div>
    <div class="hero-title">${sanitize(movie.title)}</div>
    <div class="hero-rank">#<span>${heroIndex + 1}</span> in ${movie.type === 'series' ? 'TV Shows' : 'Movies'} Today</div>
    <div class="hero-desc">${sanitize(movie.desc)}</div>
    <div class="hero-btns">
      <button class="btn-play" onclick="openPlayer(${movie.id})">▶ Play</button>
      <button class="btn-more-info" onclick="(window.openModal||openModal)(${movie.id})">ⓘ More Info</button>
    </div>
  `;
  loadHeroTrailer(movie);
}

function renderHeroDots() {
  const dotsEl = document.getElementById('hero-dots');
  if (!dotsEl) return;
  dotsEl.innerHTML = HERO_MOVIES.map((_, i) =>
    `<div class="hero-dot ${i === heroIndex ? 'active' : ''}" onclick="jumpHero(${i})"></div>`
  ).join('');
}

function jumpHero(idx) {
  heroIndex = idx;
  renderHero();
  renderHeroDots();
  startHeroRotation();
}

// ================================================================
// HERO TRAILER
// ================================================================
let heroMuted = true, heroPlayer = null, ytApiReady = false;

function loadHeroTrailer(movie) {
  const wrap = document.getElementById('hero-trailer-wrap');
  const muteBtn = document.getElementById('hero-mute-btn');
  // FIX 4: Hide trailer & mute button if no trailer ID or browser is offline
  if (!movie.trailer || !navigator.onLine) {
    if (wrap) wrap.style.display = 'none';
    if (muteBtn) muteBtn.style.display = 'none';
    return;
  }
  // Mute button only shown after player is actually ready (see createHeroPlayer onReady)
  if (wrap) wrap.style.display = 'block';
  if (muteBtn) muteBtn.style.display = 'none'; // shown only when player ready

  if (!ytApiReady) {
    if (!document.getElementById('yt-api-script')) {
      const tag = document.createElement('script');
      tag.id = 'yt-api-script';
      tag.src = 'https://www.youtube.com/iframe_api';
      // FIX 4: If script fails to load (offline), hide the trailer wrap
      tag.onerror = () => {
        if (wrap) wrap.style.display = 'none';
        if (muteBtn) muteBtn.style.display = 'none';
      };
      document.head.appendChild(tag);
    }
    window.onYouTubeIframeAPIReady = () => { ytApiReady = true; createHeroPlayer(movie.trailer); };
    return;
  }
  createHeroPlayer(movie.trailer);
}

function createHeroPlayer(videoId) {
  const wrap = document.getElementById('hero-trailer-wrap');
  if (!wrap || !videoId) return;
  if (heroPlayer && heroPlayer.destroy) { heroPlayer.destroy(); heroPlayer = null; }
  wrap.innerHTML = '<div id="hero-yt-player"></div>';
  if (typeof YT === 'undefined' || !YT.Player) return;
  try {
    heroPlayer = new YT.Player('hero-yt-player', {
      videoId,
      playerVars: { autoplay:1, mute:1, controls:0, loop:1, playlist:videoId, rel:0, showinfo:0, modestbranding:1 },
      events: { onReady: e => {
          e.target.setVolume(0); e.target.playVideo();
          // FIX 4: Show mute button only when player is actually ready
          const mb = document.getElementById('hero-mute-btn');
          if (mb) mb.style.display = 'flex';
        } }
    });
  } catch(e) { console.warn('YT player error', e); }
}

function toggleHeroMute() {
  heroMuted = !heroMuted;
  const btn = document.getElementById('hero-mute-btn');
  if (heroPlayer && heroPlayer.setVolume) {
    heroPlayer.setVolume(heroMuted ? 0 : 60);
    heroMuted ? heroPlayer.mute?.() : heroPlayer.unMute?.();
  }
  if (btn) btn.textContent = heroMuted ? '🔇' : '🔊';
}

// ================================================================
// HERO CAROUSEL
// ================================================================
let heroIndex = 0, heroTimer;
// FIX #18: Store actual movie IDs (not array positions) so hero order is
// stable regardless of how the MOVIES array is sorted or reordered.
// heroIndex now tracks our position within HERO_MOVIES, and renderHero()
// resolves the current movie via MOVIES.find(m => m.id === ...).
const HERO_MOVIES = (typeof MOVIES !== 'undefined')
  ? MOVIES.slice(0, 5).map(m => m.id)   // grab IDs of first 5 movies at init time
  : [1, 2, 3, 4, 5];                     // safe fallback before data loads

function rotateHero() {
  heroIndex = (heroIndex + 1) % HERO_MOVIES.length;
  renderHero();
  renderHeroDots();
}
function startHeroRotation() {
  clearInterval(heroTimer);
  heroTimer = setInterval(rotateHero, 8000);
}

// ================================================================
// CONTENT ROWS
// ================================================================
function renderContinueWatching() {
  const track = document.getElementById('cw-track');
  if (!track) return;
  const cwMovies = MOVIES.filter(m => state.cwProgress[m.id]);
  track.innerHTML = cwMovies.map(m => `
    <div class="cw-card" style="position:relative;" onclick="openPlayer(${m.id})">
      <div style="position:relative;">
        <img class="cw-thumb" src="${m.backdrop || m.img}" alt="${sanitize(m.title)}" loading="lazy" onerror="this.src='${FALLBACK_BACKDROP}'" decoding="async">
        <div class="cw-overlay"><span class="cw-play-icon">▶</span></div>
        <button class="cw-remove-btn" onclick="event.stopPropagation();removeCW(${m.id})" title="Remove">✕</button>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${state.cwProgress[m.id]}%"></div></div>
      <div class="cw-info">
        <div class="cw-title">${sanitize(m.title)}</div>
        <div class="cw-meta">${state.cwProgress[m.id]}% watched • ${m.rating}</div>
      </div>
    </div>
  `).join('');
}

function removeCW(id) {
  delete state.cwProgress[id];
  saveState();
  renderContinueWatching();
  showToast('Removed from Continue Watching');
}

function renderTop10() {
  const track = document.getElementById('top10-track');
  if (!track) return;
  const top = SHUFFLED_MOVIES.slice(0, 10);
  const placeholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='500' height='750'%3E%3Crect width='100%25' height='100%25' fill='%23222'/%3E%3C/svg%3E";
  track.innerHTML = top.map((m, i) => `
    <div class="top10-card" onclick="(window.openModal||openModal)(${m.id})">
      <div class="big-number">${i + 1}</div>
      <div class="top10-poster-wrap">
        <img class="top10-poster" src="${m.img}"
             alt="${sanitize(m.title)}"
             loading="lazy" referrerpolicy="no-referrer"
             onerror="if(!this.dataset.fe){this.dataset.fe='1';this.src=typeof generateFallbackPoster==='function'?generateFallbackPoster('${sanitize(m.title).replace(/'/g,"\\'")}'):FALLBACK_IMG}"
             decoding="async">
        <div class="top10-overlay">
          <button class="card-btn play" onclick="event.stopPropagation();(window.openPlayer||openPlayer)(${m.id})">▶</button>
        </div>
      </div>
      <div class="top10-info">
        <div class="top10-title">${sanitize(m.title)}</div>
        <div class="top10-meta">
          <span class="match-score">${m.match}% Match</span>
          <span class="age-rating">${m.rating}</span>
          <span style="color:var(--gray2)">${m.year}</span>
        </div>
        <div class="top10-genres">${(m.genre||[]).slice(0,2).join(' • ')}</div>
      </div>
    </div>
  `).join('');
  if (typeof sfObserveLazyImages === 'function') sfObserveLazyImages(track);
}

/**
 * renderRow — now backed by VirtualRow (ui.js) for efficient DOM.
 * Falls back gracefully if ui.js hasn't loaded yet.
 */
function renderRow(trackId, movies) {
  const track = document.getElementById(trackId);
  if (!track) return;
  // FIX: empty-state — show placeholder instead of silent blank row
  if (!movies || movies.length === 0) {
    track.innerHTML = '<div style="padding:20px 8px;color:var(--gray2);font-size:14px;">Nothing here yet</div>';
    return;
  }
  // FIX: error boundary — malformed movie objects won't crash the whole page
  try {
    // Render all cards directly - reliable for both file:// and http://
    track.innerHTML = movies.slice(0, 10).map(m => cardHTML(m)).join('');
    if (typeof sfObserveLazyImages === 'function') sfObserveLazyImages(track);
    requestAnimationFrame(() => { if (typeof sfObserveLazyImages === 'function') sfObserveLazyImages(track); });
  } catch(err) {
    console.warn('StreamFlix: renderRow failed for', trackId, err);
    track.innerHTML = '<div style="padding:20px 8px;color:var(--gray2);font-size:14px;">Content unavailable</div>';
  }
}

function renderGrid(gridId, movies) {
  const grid = document.getElementById(gridId);
  if (!grid) return;
  // FIX: empty-state — show placeholder card rather than blank space
  if (!movies || movies.length === 0) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:60px;color:var(--gray2);"><div style="font-size:48px;margin-bottom:12px;">🎬</div><div style="font-size:1.1rem;">Nothing here yet</div></div>';
    return;
  }
  // FIX: error boundary — skip any malformed objects, show rest
  try {
    const items = movies.filter(m => m && m.id && m.title);
    grid.innerHTML = items.map(m => `
      <div class="search-result-item" onclick="openModal(${m.id})">
        <img src="${m.img}" alt="${sanitize(m.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.src='${FALLBACK_IMG}'">
        <div class="search-result-title">${sanitize(m.title)}</div>
      </div>
    `).join('');
    if (typeof sfObserveLazyImages === 'function') sfObserveLazyImages(grid);
  } catch(err) {
    console.warn('StreamFlix: renderGrid failed for', gridId, err);
    showToast('⚠️ Some content could not be loaded');
  }
}

/**
 * cardHTML — uses data-src (Intersection Observer lazy-load via ui.js).
 * A stable SVG placeholder prevents layout shift before image loads.
 */
function cardHTML(m) {
  const placeholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='500' height='750'%3E%3Crect width='100%25' height='100%25' fill='%23222'/%3E%3C/svg%3E";
  return `
    <div class="movie-card" onclick="openModal(${m.id})">
      <img class="${m.img && m.img.startsWith('images/') ? '' : 'sf-lazy'}" src="${m.img && m.img.startsWith('images/') ? m.img : placeholder}" ${m.img && m.img.startsWith('images/') ? '' : 'data-src="' + m.img + '"'}
           alt="${sanitize(m.title)}" loading="lazy" referrerpolicy="no-referrer"
           onerror="if(!this.dataset.fe){this.dataset.fe='1';this.src=typeof generateFallbackPoster==='function'?generateFallbackPoster('${sanitize(m.title).replace(/'/g,"\\'")}'):FALLBACK_IMG}" decoding="async">
      <div class="movie-card-overlay"></div>
      <div class="movie-card-info">
        <div class="card-btns">
          <button class="card-btn play" aria-label="Play" onclick="event.stopPropagation();openPlayer(${m.id})">▶</button>
          <button class="card-btn" aria-label="Add to My List" onclick="event.stopPropagation();toggleMyListId(${m.id},this)">${state.myList.includes(m.id) ? '✓' : '+'}</button>
          <button class="card-btn card-play-btn" aria-label="More info" onclick="event.stopPropagation();openModal(${m.id})">⌄</button>
        </div>
        <div class="card-title">${sanitize(m.title)}</div>
        <div class="card-meta"><span class="match-score">${m.match}% Match</span><span class="age-rating">${m.rating}</span></div>
      </div>
    </div>
  `;
}

// ================================================================
// SLIDER
// ================================================================
function slide(trackId, forward) {
  const track = document.getElementById(trackId + '-track');
  if (!track) return;
  const w = track.parentElement.offsetWidth * 0.8;
  track.scrollBy({ left: forward ? w : -w, behavior: 'smooth' });
}

// ================================================================
// MODAL — FIX: also searches KIDS_MOVIES
// ================================================================
let currentModalId = null;

function openModal(id) {
  // NOTE: window.openModal may be patched by features-new.js / tmdb-features.js.
  // Those patches capture THIS function as _origOpenModal and call it directly,
  // so we must NOT delegate back to window.openModal here (infinite recursion).
  // All patching is handled externally; this function is the core implementation.
  // FIX: search both MOVIES and KIDS_MOVIES
  const m = MOVIES.find(x => x.id === id) || KIDS_MOVIES.find(x => x.id === id);
  if (!m) return;
  currentModalId = id;
  // FIX: store the element that triggered the modal so we can restore focus on close
  _modalTrigger = document.activeElement;

  const heroImg   = document.getElementById('modal-hero-img');
  const playBtn   = document.getElementById('modal-play-btn');
  const mylistBtn = document.getElementById('modal-mylist-btn');
  const body      = document.getElementById('modal-body');

  if (heroImg) { heroImg.src = m.backdrop || m.img; heroImg.onerror = () => heroImg.src = FALLBACK_BACKDROP; }
  if (playBtn) playBtn.onclick = () => openPlayer(m.id);
  if (mylistBtn) mylistBtn.textContent = state.myList.includes(m.id) ? '✓' : '+';

  const starRating = state.ratings && state.ratings[m.id] ? state.ratings[m.id] : 0;

  if (body) body.innerHTML = `
    <div class="modal-title">${sanitize(m.title)}</div>
    <div class="modal-meta">
      <span class="match">${m.match}% Match</span>
      <span class="year">${m.year}</span>
      <span class="seasons">${m.seasons}</span>
      <span class="rating age-rating">${m.rating}</span>
      <span style="border:1px solid var(--gray2);padding:1px 6px;font-size:12px;">HD</span>
    </div>
    <div class="modal-desc">${sanitize(m.desc)}</div>
    <div class="modal-tags">${m.genre.map(g => `<span class="tag">${sanitize(g)}</span>`).join('')}${m.tags.map(t => `<span class="tag">${sanitize(t)}</span>`).join('')}</div>
    <div class="modal-cast"><span>Cast: </span>${m.cast.map(c => sanitize(c)).join(', ')}</div>
    <div class="modal-rating-row" style="margin-top:12px;">
      <span style="color:var(--gray2);font-size:13px;margin-right:8px;">Rate:</span>
      ${[1,2,3,4,5].map(s => `<button type="button" onclick="rateContent(${m.id},${s})" style="background:none;border:none;font-size:22px;cursor:pointer;color:${starRating>=s?'#f9c74f':'var(--dark4)'};" aria-label="${s} stars">★</button>`).join('')}
    </div>
    <div style="margin-top:14px;">
      ${(function(){
        const alreadyDl = state.downloads.some(d => d.id === m.id);
        return `<button type="button" id="modal-dl-btn-${m.id}"
          onclick="downloadContent(${m.id}, this)"
          style="background:var(--dark3);border:1px solid rgba(255,255,255,0.25);color:#fff;padding:10px 20px;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600;display:inline-flex;align-items:center;gap:8px;transition:all 0.2s;"
          ${alreadyDl ? 'disabled style="opacity:0.6;cursor:default;"' : ''}>
          ${alreadyDl ? '✓ Downloaded' : '⬇ Download'}
        </button>`;
      })()}
    </div>
    ${m.episodes && m.episodes.length > 0 ? `
    <div class="episodes-section"><h3>Episodes</h3>
      ${m.episodes.map((ep, i) => `
        <div class="episode-card" onclick="openPlayer(${m.id})">
          <div class="ep-num">${i + 1}</div>
          <img class="ep-thumb" src="${m.img}" alt="ep" loading="lazy" onerror="this.src='${FALLBACK_IMG}'">
          <div class="ep-info">
            <div class="ep-title-row"><span>${sanitize(ep.title)}</span><span class="ep-duration">${ep.dur}</span></div>
            <div class="ep-desc">${sanitize(ep.desc)}</div>
          </div>
        </div>
      `).join('')}
    </div>` : ''}
    <div class="similar-section"><h3>More Like This</h3>
      <div class="similar-grid">
        ${SHUFFLED_MOVIES.filter(x => x.id !== m.id).slice(0, 3).map(s => `
          <div class="similar-card" onclick="(window.openModal||openModal)(${s.id})">
            <img src="${s.img}" alt="${sanitize(s.title)}" loading="lazy" onerror="this.src='${FALLBACK_IMG}'">
            <div class="similar-card-body">
              <div class="similar-card-meta"><span style="color:var(--green);font-weight:700;">${s.match}%</span><span>${s.year}</span><span class="age-rating">${s.rating}</span></div>
              <div class="similar-card-desc">${sanitize(s.desc)}</div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
  const modal = document.getElementById('movie-modal');
  // FIX: ARIA roles on modal
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', m.title);
  modal.classList.add('open');
  document.body.style.overflow = 'hidden';
  // FIX: trap focus inside modal
  _trapFocus(modal);
  // Move focus to the close button
  const closeBtn = modal.querySelector('.modal-close');
  if (closeBtn) setTimeout(() => closeBtn.focus(), 50);
}

function rateContent(id, stars) {
  if (!state.ratings) state.ratings = {};
  state.ratings[id] = stars;
  saveState();
  showToast('★'.repeat(stars) + ' Rating saved!');
  // Re-render the stars in the modal
  if (currentModalId === id) openModal(id);
}

function closeModal() {
  const modal = document.getElementById('movie-modal');
  modal.classList.remove('open');
  document.body.style.overflow = '';
  currentModalId = null;
  // FIX: release focus trap and restore focus to the element that opened the modal
  _releaseFocusTrap();
  if (_modalTrigger && typeof _modalTrigger.focus === 'function') {
    setTimeout(() => _modalTrigger.focus(), 50);
  }
  _modalTrigger = null;
}
function handleModalClick(e) { if (e.target === document.getElementById('movie-modal')) closeModal(); }
function toggleMyList() { if (currentModalId != null) toggleMyListId(currentModalId, document.getElementById('modal-mylist-btn')); }

function toggleMyListId(id, btn) {
  const idx = state.myList.indexOf(id);
  if (idx > -1) {
    state.myList.splice(idx, 1);
    if (btn) btn.textContent = '+';
    showToast('Removed from My List', '➖');
  } else {
    state.myList.push(id);
    if (btn) btn.textContent = '✓';
    showToast('Added to My List ✓');
  }
  saveState();
  updateMyListBadge();
  const mb = document.getElementById('modal-mylist-btn');
  if (mb && currentModalId === id) mb.textContent = state.myList.includes(id) ? '✓' : '+';
}

// Watch Later feature
function toggleWatchLater(id) {
  if (!state.watchLater) state.watchLater = [];
  const idx = state.watchLater.indexOf(id);
  if (idx > -1) {
    state.watchLater.splice(idx, 1);
    showToast('Removed from Watch Later');
  } else {
    state.watchLater.push(id);
    showToast('🔖 Added to Watch Later!');
  }
  saveState();
}

function toggleLike() {
  if (currentModalId == null) return;
  const idx = state.likes.indexOf(currentModalId);
  if (idx > -1) { state.likes.splice(idx, 1); showToast('Rating removed'); }
  else { state.likes.push(currentModalId); showToast('👍 Liked!'); }
  saveState();  // FIX: likes now saved
}

function toggleLikedById(id) {
  const idx = state.likes.indexOf(id);
  if (idx > -1) { state.likes.splice(idx, 1); showToast('Rating removed'); }
  else { state.likes.push(id); showToast('👍 Liked!'); }
  saveState();
}

// FIX 10: Share button - works on file://, http://, and https://
function shareContent() {
  // Build a shareable URL - on file:// use a placeholder link
  let url;
  if (location.protocol === 'file:') {
    const movie = MOVIES.find(m => m.id === currentModalId);
    url = movie ? `https://streamflix.demo/watch/${movie.id}` : 'https://streamflix.demo';
  } else {
    url = location.origin + location.pathname + (currentModalId ? '?content=' + currentModalId : '');
  }

  // Try Web Share API first (works on mobile and https)
  if (navigator.share && location.protocol !== 'file:') {
    const movie = MOVIES.find(m => m.id === currentModalId);
    navigator.share({
      title: movie ? movie.title + ' — StreamFlix' : 'StreamFlix',
      text: movie ? movie.desc : 'Watch on StreamFlix',
      url
    }).catch(() => copyToClipboard(url));
    return;
  }
  // Fallback: copy to clipboard
  copyToClipboard(url);
}

function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text)
      .then(() => showToast('🔗 Link copied to clipboard!'))
      .catch(() => {
        // clipboard API can fail on file:// without https - use execCommand fallback
        legacyCopy(text);
      });
  } else {
    legacyCopy(text);
  }
}

function legacyCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); showToast('🔗 Link copied to clipboard!'); }
  catch(e) { showToast('🔗 Share: ' + text.replace('https://','').substring(0,40)); }
  document.body.removeChild(ta);
}

// ================================================================
// MY LIST
// ================================================================
function renderMyList() {
  const grid = document.getElementById('mylist-grid');
  if (!grid) return;
  const items = MOVIES.filter(m => state.myList.includes(m.id));
  if (!items.length) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:60px;color:var(--gray2);"><div style="font-size:60px;margin-bottom:16px;">📋</div><div style="font-size:1.2rem;margin-bottom:8px;">Your list is empty</div><div>Browse content and click + to add it here!</div></div>';
  } else {
    grid.innerHTML = items.map(m => `
    <div class="mylist-item" onclick="openModal(${m.id})" style="position:relative;">
      <img src="${m.img}" alt="${sanitize(m.title)}" loading="lazy" onerror="this.src='${FALLBACK_IMG}'">
      <button class="mylist-remove" onclick="event.stopPropagation();toggleMyListId(${m.id},null);renderMyList()" aria-label="Remove from list">✕</button>
    </div>
  `).join('');
  }
  // FIX #4: re-inject the export/import bar after every render — the grid innerHTML
  // replacement wipes it, and the MutationObserver may fire too late or miss it.
  if (typeof window.injectWatchlistImportExport === 'function') {
    window.injectWatchlistImportExport();
  }
}

function renderLiked() {
  const grid = document.getElementById('liked-grid');
  if (!grid) return;
  const items = MOVIES.filter(m => state.likes.includes(m.id));
  if (!items.length) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:60px;color:var(--gray2);"><div style="font-size:60px;margin-bottom:16px;">👍</div><div style="font-size:1.2rem;margin-bottom:8px;">No liked titles yet</div><div>Like movies and shows to see them here!</div></div>';
  } else {
    grid.innerHTML = items.map(m => `
    <div class="mylist-item" onclick="openModal(${m.id})" style="position:relative;">
      <img src="${m.img}" alt="${sanitize(m.title)}" loading="lazy" onerror="this.src='${FALLBACK_IMG}'">
      <button class="mylist-remove" onclick="event.stopPropagation();toggleLikedById(${m.id});renderLiked()" aria-label="Remove like" title="Unlike">👎</button>
    </div>
  `).join('');
  }
}

// ================================================================
// SEARCH — FIX: debounced, actually works, navigates to search section
// ================================================================
let searchQuery = '';
let searchType = 'all';
let searchDebounceTimer = null;

function toggleSearch() {
  const bar = document.getElementById('search-bar');
  bar.classList.toggle('open');
  if (bar.classList.contains('open')) {
    document.getElementById('search-input').focus();
    navTo('search');
  }
}

function closeSearch() {
  const bar = document.getElementById('search-bar');
  bar.classList.remove('open');
}

// FIX: Debounced search — fires 200ms after user stops typing
function doSearch(q) {
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    searchQuery = q;
    if (currentAppSection !== 'search') navTo('search');
    const heading = document.getElementById('search-heading');
    if (heading) heading.textContent = q ? `Results for "${q}"` : 'Popular on StreamFlix';
    applySearchFilters();
  }, 200);
}

function filterSearch(btn, type) {
  searchType = type;
  btn.closest('.search-categories').querySelectorAll('.search-cat-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  applySearchFilters();
}

function filterNewSection(btn, type) {
  btn.closest('div').querySelectorAll('.genre-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  let results = [...MOVIES];
  if (type === 'series') results = MOVIES.filter(m => m.type === 'series');
  else if (type === 'movie') results = MOVIES.filter(m => m.type === 'movie');
  else if (type === 'trending') results = SHUFFLED_MOVIES.slice(0, 10);
  renderGrid('new-grid', results.reverse());
}

function filterBrowseByLang(btn, lang) {
  btn.closest('.genre-tabs').querySelectorAll('.genre-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const results = lang === 'All' ? MOVIES : MOVIES.filter(m => m.lang === lang);
  renderGrid('browse-grid', results.length ? results : MOVIES);
}

function applySearchFilters() {
  const genre  = document.getElementById('search-genre-filter')?.value  || '';
  const year   = document.getElementById('search-year-filter')?.value   || '';
  const rating = document.getElementById('search-rating-filter')?.value || '';

  // FIX: include KIDS_MOVIES (70+ titles were invisible in search)
  // FIX #19: deduplicate by id after merge to prevent any title appearing twice
  const seen = new Set();
  let results = [...MOVIES, ...(typeof KIDS_MOVIES !== 'undefined' ? KIDS_MOVIES : [])].filter(m => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    results = results.filter(m =>
      m.title.toLowerCase().includes(q) ||
      m.genre.some(g => g.toLowerCase().includes(q)) ||
      m.cast.some(c => c.toLowerCase().includes(q)) ||
      m.tags.some(t => t.toLowerCase().includes(q))
    );
  }
  if (searchType === 'series')    results = results.filter(m => m.type === 'series');
  if (searchType === 'movies')    results = results.filter(m => m.type === 'movie');
  if (searchType === 'originals') results = results.filter(m => m.tags.some(t => t.toLowerCase().includes('original')));
  if (genre)  results = results.filter(m => m.genre.includes(genre));
  if (year)   results = results.filter(m => String(m.year) === year);
  if (rating) results = results.filter(m => m.rating === rating);

  const noRes = document.getElementById('search-no-results');
  if (noRes) noRes.style.display = results.length === 0 && searchQuery ? 'block' : 'none';
  renderSearchGrid(results);
}

function renderSearchGrid(movies) { renderGrid('search-grid', movies); }

// ================================================================
// GENRE FILTER TABS
// ================================================================
function setupGenreTabs() {
  const genres = ['All','Action','Comedy','Drama','Horror','Thriller','Sci-Fi','Romance','Crime','Fantasy'];
  ['shows-genre-tabs','movies-genre-tabs'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = genres.map((g, i) =>
      `<button class="genre-tab ${i === 0 ? 'active' : ''}" onclick="filterGenre(this,'${id}','${g}')">${g}</button>`
    ).join('');
  });
}

function filterGenre(btn, containerId, genre) {
  btn.closest('.genre-tabs').querySelectorAll('.genre-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const isShows = containerId.includes('shows');
  let filtered = isShows ? MOVIES.filter(m => m.type === 'series') : MOVIES.filter(m => m.type === 'movie');
  if (genre !== 'All') filtered = filtered.filter(m => m.genre.includes(genre));
  renderGrid(isShows ? 'shows-grid' : 'movies-grid', filtered.length ? filtered : (isShows ? MOVIES.filter(m=>m.type==='series') : MOVIES.filter(m=>m.type==='movie')));
}

// ================================================================
// VIDEO PLAYER
// ================================================================
let playerInterval;
const DEMO_VIDEO = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';

function openPlayer(id) {
  closeModal();
  // Ensure player appears above kids overlay when playing from Kids Mode
  const playerPage = document.getElementById('player-page');
  if (playerPage) playerPage.style.zIndex = '1000';
  // FIX: also check TMDB cache for live content cards (their ids are like 'tmdb-12345')
  const m = MOVIES.find(x => x.id === id)
         || KIDS_MOVIES.find(x => x.id === id)
         || (window._tmdbMovieCache && window._tmdbMovieCache.get(id))
         || (window._tmdbMovieCache && window._tmdbMovieCache.get('tmdb-' + id));
  if (!m) return;

  playerState.currentId = id;
  playerState.playing = true;

  const poster = document.getElementById('player-poster');
  if (poster) { poster.src = m.backdrop || m.img; poster.onerror = () => poster.src = FALLBACK_BACKDROP; }
  const titleEl = document.getElementById('player-title');
  const backEl = document.getElementById('player-back-title');
  if (titleEl) titleEl.textContent = m.title;
  if (backEl) backEl.textContent = m.title;

  document.getElementById('player-page').classList.add('open');
  document.body.style.overflow = 'hidden';

  const videoEl = document.getElementById('real-video');
  const fakeEl  = document.getElementById('player-fake-video');

  if (videoEl) {
    videoEl.src = DEMO_VIDEO;
    videoEl.style.display = 'block';
    if (fakeEl) fakeEl.style.display = 'none';
    videoEl.volume = 0.8;
    videoEl.play().catch(() => {
      videoEl.style.display = 'none';
      if (fakeEl) fakeEl.style.display = 'flex';
      startFakePlayerTimer();
    });
    videoEl.addEventListener('timeupdate', syncRealVideo);
    videoEl.addEventListener('ended', onVideoEnded);
  }

  if (!state.cwProgress[id]) state.cwProgress[id] = 1;

  if (m.episodes && m.episodes.length > 1) {
    setTimeout(() => {
      const bubble = document.getElementById('next-ep-bubble');
      const nextTitle = document.getElementById('next-ep-title');
      if (nextTitle) nextTitle.textContent = m.episodes[1].title;
      if (bubble) bubble.classList.add('show');
    }, 5000);
  }
  showShortcutHint();
}

function closePlayer() {
  document.getElementById('player-page').classList.remove('open');
  const playerPage = document.getElementById('player-page');
  if (playerPage) playerPage.style.zIndex = '';
  document.body.style.overflow = '';
  playerState.playing = false;

  const videoEl = document.getElementById('real-video');
  if (videoEl) {
    videoEl.pause();
    videoEl.src = '';
    videoEl.removeEventListener('timeupdate', syncRealVideo);
    videoEl.removeEventListener('ended', onVideoEnded);
  }
  document.getElementById('next-ep-bubble')?.classList.remove('show');
  clearInterval(playerInterval);

  const seekVal = parseInt(document.getElementById('player-seek')?.value) || 0;
  if (playerState.currentId) {
    state.cwProgress[playerState.currentId] = seekVal;
    saveState();
  }
  showToast('Progress saved ✓');
}

function syncRealVideo() {
  const videoEl = document.getElementById('real-video');
  if (!videoEl || !videoEl.duration) return;
  const pct = (videoEl.currentTime / videoEl.duration) * 100;
  const seekEl = document.getElementById('player-seek');
  if (seekEl) seekEl.value = pct;
  updateTimeDisplay(videoEl.currentTime, videoEl.duration);
}

function onVideoEnded() {
  playerState.playing = false;
  const pb = document.getElementById('player-play-btn');
  const cp = document.getElementById('ctrl-play');
  if (pb) pb.textContent = '▶';
  if (cp) cp.textContent = '▶';
}

function startFakePlayerTimer() {
  clearInterval(playerInterval);
  let progress = parseInt(document.getElementById('player-seek')?.value) || 0;
  const TOTAL_SECS = 88 * 60 + 40;
  playerInterval = setInterval(() => {
    if (!playerState.playing) return;
    progress = Math.min(100, progress + 0.1);
    const seekEl = document.getElementById('player-seek');
    if (seekEl) seekEl.value = progress;
    updateTimeDisplay(progress / 100 * TOTAL_SECS, TOTAL_SECS);
    const stEl = document.getElementById('subtitle-track');
    if (stEl && stEl.style.display !== 'none') {
      const subs = ['Something is wrong in Hawkins...','We have to go back.','She is the key to everything.'];
      const subText = document.getElementById('subtitle-text');
      if (subText) subText.textContent = subs[Math.floor(progress / 34) % subs.length];
    }
    if (playerState.currentId) state.cwProgress[playerState.currentId] = Math.round(progress);
  }, 300);
}

function updateTimeDisplay(cur, total) {
  const fmt = s => {
    const h = Math.floor(s/3600), m = Math.floor((s%3600)/60), sec = Math.floor(s%60);
    return (h > 0 ? h+':' : '') + (m<10&&h>0?'0':'') + m + ':' + (sec<10?'0':'') + sec;
  };
  const ce = document.getElementById('player-current');
  const te = document.getElementById('player-total');
  if (ce) ce.textContent = fmt(cur);
  if (te) te.textContent = fmt(total);
}

function togglePlay() {
  const videoEl = document.getElementById('real-video');
  playerState.playing = !playerState.playing;
  const icon = playerState.playing ? '⏸' : '▶';
  const pb = document.getElementById('player-play-btn');
  const cp = document.getElementById('ctrl-play');
  if (pb) pb.textContent = icon;
  if (cp) cp.textContent = icon;
  if (videoEl && videoEl.src) {
    playerState.playing ? videoEl.play().catch(() => {}) : videoEl.pause();
  }
}

function seekFwd() {
  const v = document.getElementById('real-video');
  if (v && v.src && v.duration) { v.currentTime = Math.min(v.duration, v.currentTime + 10); return; }
  const s = document.getElementById('player-seek');
  if (s) s.value = Math.min(100, parseFloat(s.value) + 2);
}
function seekBack() {
  const v = document.getElementById('real-video');
  if (v && v.src && v.duration) { v.currentTime = Math.max(0, v.currentTime - 10); return; }
  const s = document.getElementById('player-seek');
  if (s) s.value = Math.max(0, parseFloat(s.value) - 2);
}
function updateSeek(val) {
  const v = document.getElementById('real-video');
  if (v && v.src && v.duration) v.currentTime = val / 100 * v.duration;
}
function skipIntro() {
  const s = document.getElementById('player-seek');
  if (s) s.value = Math.min(100, parseFloat(s.value) + 5);
  showToast('Intro skipped ⏭');
}
function playNextEpisode() {
  document.getElementById('next-ep-bubble')?.classList.remove('show');
  const s = document.getElementById('player-seek');
  if (s) s.value = 0;
  const v = document.getElementById('real-video');
  if (v && v.src) { v.currentTime = 0; v.play().catch(() => {}); }
  showToast('Playing next episode...');
}
function setVolume(val) {
  const v = document.getElementById('real-video');
  if (v && v.src) v.volume = val / 100;
  playerState.muted = val == 0;
  const btn = document.getElementById('mute-btn');
  if (btn) btn.textContent = val == 0 ? '🔇' : val < 50 ? '🔉' : '🔊';
}
function toggleMute() {
  playerState.muted = !playerState.muted;
  const v = document.getElementById('real-video');
  const btn = document.getElementById('mute-btn');
  const slider = document.getElementById('vol-slider');
  if (v && v.src) v.muted = playerState.muted;
  if (btn) btn.textContent = playerState.muted ? '🔇' : '🔊';
  if (slider) slider.value = playerState.muted ? 0 : 80;
}
function changeSubtitle(val) {
  const track = document.getElementById('subtitle-track');
  if (!track) return;
  if (val === 'off') { track.style.display = 'none'; }
  else { track.style.display = 'block'; showToast('Subtitles: ' + val.toUpperCase()); }
}
function changeAudio(val) { showToast('Audio track: ' + val.toUpperCase()); }
function changeSpeed(v) {
  const vid = document.getElementById('real-video');
  if (vid && vid.src) vid.playbackRate = parseFloat(v);
  showToast('Speed: ' + v + 'x');
}
function toggleFullscreen() {
  const p = document.getElementById('player-page');
  if (!document.fullscreenElement) { p.requestFullscreen?.() || p.webkitRequestFullscreen?.(); }
  else { document.exitFullscreen?.() || document.webkitExitFullscreen?.(); }
}
function showShortcutHint() {
  const hint = document.getElementById('shortcut-hint');
  if (!hint) return;
  hint.style.display = 'block';
  setTimeout(() => hint.style.display = 'none', 3500);
}
function showPlayerControlsMobile() {
  const overlay = document.getElementById('player-overlay');
  if (!overlay) return;
  overlay.style.opacity = '1';
  clearTimeout(window._mobileCtrlTimer);
  window._mobileCtrlTimer = setTimeout(() => { overlay.style.opacity = ''; }, 3000);
}

// ================================================================
// KEYBOARD SHORTCUTS
// FIX: added to _initGlobalListeners AbortController group via re-init
// ================================================================
function _addKeyboardListeners(sig) {
  document.addEventListener('keydown', e => {
    const playerOpen = document.getElementById('player-page')?.classList.contains('open');
    if (playerOpen) {
      switch(e.key) {
        case ' ':          e.preventDefault(); togglePlay(); break;
        case 'ArrowRight': seekFwd(); break;
        case 'ArrowLeft':  seekBack(); break;
        case 'f': case 'F': toggleFullscreen(); break;
        case 'm': case 'M': toggleMute(); break;
        case 'Escape': closePlayer(); break;
      }
      return;
    }
    if (e.key === 'Escape') { closeModal(); closeNotifPanel(); }
  }, sig);
}

// ================================================================
// OFFLINE DETECTION
// ================================================================
window.addEventListener('offline', () => {
  showToast('📡 You\'re offline. Playback may be affected.');
  const videoEl = document.getElementById('real-video');
  if (videoEl && playerState.playing) { videoEl.pause(); playerState.playing = false; }
});
window.addEventListener('online', () => {
  showToast('✅ Back online!');
});

// ================================================================
// ACCOUNT
// ================================================================
function renderAccount() {
  const emailEl = document.getElementById('acc-email-disp');
  const planEl = document.getElementById('acc-plan');
  if (emailEl) emailEl.textContent = state.currentUser.email;
  if (planEl) planEl.textContent = state.currentUser.plan;
  renderPlansDisplay();
  renderDevices();
  updateUserUI();
}

function switchAccountTab(btn, tab) {
  btn.closest('div').querySelectorAll('.genre-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  ['overview','plans','devices','security','settings'].forEach(t => {
    const el = document.getElementById('account-' + t);
    if (el) el.style.display = t === tab ? 'block' : 'none';
  });
}

function renderPlansDisplay() {
  const c = document.getElementById('plans-display');
  if (!c) return;
  c.innerHTML = PLANS.map(p => `
    <div class="plan-card ${p.id === state.currentUser.planId ? 'current' : ''}">
      ${p.id === state.currentUser.planId ? '<div class="plan-current-badge">Current Plan</div>' : ''}
      <div class="plan-name">${p.name}</div>
      <div class="plan-price">${p.price}<span style="font-size:14px;color:var(--gray2);font-weight:400;">${p.period}</span></div>
      <ul class="plan-features">${p.features.map(f => `<li>${f}</li>`).join('')}</ul>
      ${p.id !== state.currentUser.planId ? `<button class="change-plan-btn" onclick="selectPlan('${p.id}')">Switch to ${p.name}</button>` : ''}
    </div>
  `).join('');
}

function renderDevices() {
  const list = document.getElementById('devices-list');
  if (!list) return;
  const devices = [
    { icon:'💻', name:'Windows PC — Chrome', meta:'Active now • Lahore, PK', current:true },
    { icon:'📱', name:'iPhone 15 — iOS App', meta:'2 days ago • Lahore, PK', current:false },
    { icon:'📺', name:'Samsung Smart TV', meta:'5 days ago • Home', current:false },
  ];
  list.innerHTML = devices.map(d => `
    <div class="device-item">
      <div class="device-icon">${d.icon}</div>
      <div class="device-info"><div class="device-name">${d.name}</div><div class="device-meta">${d.meta}</div></div>
      ${d.current ? '<span style="color:var(--green);font-size:14px;">This device</span>'
                  : `<button class="device-remove" onclick="showToast('Device signed out')">Sign Out</button>`}
    </div>
  `).join('');
}

// ================================================================
// PAYMENT — FIX: validates fields before processing
// ================================================================
function renderPayment() {
  const c = document.getElementById('payment-plans');
  if (!c) return;
  c.innerHTML = PLANS.map(p => `
    <div class="pay-plan ${p.id === state.selectedPlan ? 'selected' : ''}" onclick="selectPlan('${p.id}')">
      ${p.popular ? '<div class="pay-plan-badge">Most Popular</div>' : ''}
      <div class="pay-plan-name">${p.name}</div>
      <div class="pay-plan-price">${p.price}<span>${p.period}</span></div>
      <ul class="pay-plan-features">${p.features.map(f => `<li>${f}</li>`).join('')}</ul>
      <div class="pay-plan-quality">${p.quality.map(q => `<span class="quality-badge">${q}</span>`).join('')}</div>
    </div>
  `).join('');
  updateSummary();
}

function selectPlan(id) {
  state.selectedPlan = id;
  saveState();
  document.querySelectorAll('.pay-plan').forEach(el => el.classList.remove('selected'));
  const idx = PLANS.findIndex(p => p.id === id);
  if (idx >= 0) document.querySelectorAll('.pay-plan')[idx]?.classList.add('selected');
  updateSummary();
}

function updateSummary() {
  const plan = PLANS.find(p => p.id === state.selectedPlan);
  if (!plan) return;
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('sum-plan', plan.name + ' Plan');
  set('sum-price', plan.price);
  set('sum-after', plan.price + '/month');
  set('sum-total', '$0.00');
}

function switchPM(btn, pm) {
  document.querySelectorAll('.pm-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  ['card','paypal','stripe','jazzcash','easypaisa'].forEach(id => {
    const el = document.getElementById('pm-' + id);
    if (el) el.style.display = id === pm ? 'block' : 'none';
  });
}

function formatCard(input) {
  let v = input.value.replace(/\D/g, '').substring(0, 16);
  input.value = v.replace(/(.{4})/g, '$1 ').trim();
}
function formatExpiry(input) {
  let v = input.value.replace(/\D/g, '').substring(0, 4);
  if (v.length > 2) v = v.substring(0, 2) + '/' + v.substring(2);
  input.value = v;
}

// FIX: Payment validation before processing
function processPayment() {
  const activeTab = document.querySelector('.pm-tab.active')?.textContent?.trim() || '';

  if (activeTab.includes('Card') || activeTab.includes('Credit')) {
    const cardInput = document.querySelector('#pm-card input[placeholder*="1234"]');
    const expiryInput = document.querySelector('#pm-card input[placeholder*="MM"]');
    const cvvInput = document.querySelector('#pm-card input[placeholder*="•••"]');
    if (cardInput) {
      const digits = cardInput.value.replace(/\s/g,'');
      if (digits.length !== 16) { showToast('❌ Enter a valid 16-digit card number'); return; }
    }
    if (expiryInput && !/^\d{2}\/\d{2}$/.test(expiryInput.value)) { showToast('❌ Enter expiry as MM/YY'); return; }
    if (cvvInput && (cvvInput.value.length < 3 || cvvInput.value.length > 4)) { showToast('❌ Enter a valid 3-4 digit CVV'); return; }
  }

  if (activeTab.includes('Jazz') || activeTab.includes('Easy')) {
    const mobileInput = document.querySelector('.pm-form:not([style*="none"]) input[type="tel"]');
    const pinInput = document.querySelector('.pm-form:not([style*="none"]) input[type="password"]');
    if (mobileInput && mobileInput.value.replace(/\D/g,'').length !== 11) { showToast('❌ Enter an 11-digit mobile number'); return; }
    if (pinInput && !pinInput.value) { showToast('❌ Please enter your PIN/MPIN'); return; }
  }

  const plan = PLANS.find(p => p.id === state.selectedPlan);
  showToast('🎉 Payment successful! Welcome to StreamFlix ' + plan.name + '!');
  state.currentUser.plan = plan.name;
  state.currentUser.planId = plan.id;
  saveState();
  setTimeout(() => navTo('home'), 1500);
}

// ================================================================
// NOTIFICATIONS
// ================================================================
function toggleNotifications() {
  const panel = document.getElementById('notif-panel');
  panel.classList.toggle('open');
  if (panel.classList.contains('open')) renderNotifications();
}
function closeNotifPanel() { document.getElementById('notif-panel')?.classList.remove('open'); }

function markAllRead() {
  NOTIFICATIONS.forEach(n => n.unread = false);
  // Also mark stored (smart) notifications as read
  if (typeof getStoredNotifications === 'function' && typeof saveStoredNotifications === 'function') {
    const stored = getStoredNotifications();
    stored.forEach(n => n.unread = false);
    saveStoredNotifications(stored);
  }
  renderNotifications();
  if (typeof renderSmartNotifications === 'function') renderSmartNotifications();
  const badge = document.getElementById('notif-badge');
  if (badge) badge.style.display = 'none';
}

function markOneRead(id) {
  const n = NOTIFICATIONS.find(x => x.id === id);
  if (n) n.unread = false;
  renderNotifications();
  const unread = NOTIFICATIONS.filter(n => n.unread).length;
  const badge = document.getElementById('notif-badge');
  if (badge) { badge.textContent = unread; badge.style.display = unread ? '' : 'none'; }
}

function renderNotifications() {
  const list = document.getElementById('notif-list');
  if (!list) return;
  list.innerHTML = NOTIFICATIONS.map(n => `
    <div class="notif-item ${n.unread ? 'unread' : ''}" style="position:relative;">
      <img class="notif-img" src="${n.img}" alt="" onerror="this.src='${FALLBACK_IMG}'">
      <div style="flex:1;">
        <div class="notif-text">${sanitize(n.text)}</div>
        <div class="notif-time">${n.time}</div>
      </div>
      ${n.unread ? `<div class="notif-dot"></div><button class="notif-read-btn" onclick="event.stopPropagation();markOneRead(${n.id})">Mark read</button>` : ''}
    </div>
  `).join('');
}

// ================================================================
// DOWNLOADS
// ================================================================

// ================================================================
// FIX 17: REAL DOWNLOAD SYSTEM
// ================================================================
const PLAN_DOWNLOAD_LIMITS = { basic: 1, standard: 2, premium: 6 };
const PLAN_STORAGE_GB      = { basic: 5, standard: 15, premium: 25 };

function getDownloadSizeGB(planId) {
  // Simulated file size per title based on plan quality
  const sizes = { basic: 0.35, standard: 1.1, premium: 3.8 };
  return sizes[planId] || sizes.premium;
}

function getStorageUsedGB() {
  return state.downloads.reduce((acc, d) => acc + (d.sizeGB || 1.1), 0);
}

function downloadContent(movieId, btnEl) {
  const m = MOVIES.find(x => x.id === movieId) || KIDS_MOVIES.find(x => x.id === movieId);
  if (!m) return;

  const planId = state.currentUser?.planId || state.selectedPlan || 'premium';
  const limit   = PLAN_DOWNLOAD_LIMITS[planId] ?? 6;
  const storageGB = PLAN_STORAGE_GB[planId] ?? 25;
  const sizeGB    = getDownloadSizeGB(planId);

  // Already downloaded?
  if (state.downloads.some(d => d.id === movieId)) {
    showToast('✅ Already in your downloads!');
    return;
  }

  // Check download slot limit
  const completed = state.downloads.filter(d => d.progress === 100).length;
  if (completed >= limit) {
    showToast(`⚠️ Download limit reached (${limit} titles on your ${planId} plan). Remove a download to add more.`);
    return;
  }

  // Check storage
  if (getStorageUsedGB() + sizeGB > storageGB) {
    showToast('⚠️ Not enough storage. Delete some downloads first.');
    return;
  }

  // Add to state with progress 0 — animate to 100 over ~2s
  const entry = {
    id: movieId,
    title: m.title,
    sizeGB,
    size: sizeGB >= 1 ? sizeGB.toFixed(1) + ' GB' : Math.round(sizeGB * 1024) + ' MB',
    progress: 0,
    addedAt: Date.now(),
  };
  state.downloads.push(entry);
  saveState();

  // Update button state immediately
  if (btnEl) {
    btnEl.textContent = '↓ 0%';
    btnEl.disabled = true;
    btnEl.style.opacity = '0.7';
  }

  showToast('⬇️ Downloading ' + m.title + '…');
  // Close modal and navigate to downloads page
  closeModal();
  setTimeout(() => navTo('downloads'), 200);

  // Simulate download progress
  const interval = setInterval(() => {
    const dl = state.downloads.find(d => d.id === movieId);
    if (!dl) { clearInterval(interval); return; }
    dl.progress = Math.min(100, dl.progress + (Math.random() * 18 + 8));
    if (btnEl) btnEl.textContent = dl.progress < 100 ? '↓ ' + Math.round(dl.progress) + '%' : '✓ Downloaded';
    if (dl.progress >= 100) {
      dl.progress = 100;
      clearInterval(interval);
      saveState();
      if (btnEl) { btnEl.textContent = '✓ Downloaded'; btnEl.style.opacity = '1'; }
      showToast('✅ ' + m.title + ' is ready to watch offline!');
      // Refresh downloads page if open
      if (document.getElementById('section-downloads')?.style.display !== 'none') renderDownloads();
    } else {
      saveState();
    }
  }, 220);
}

function renderDownloads() {
  const list = document.getElementById('downloads-list');
  if (!list) return;

  // FIX 17: Update live storage bar
  const planId   = state.currentUser?.planId || state.selectedPlan || 'premium';
  const storageGB = PLAN_STORAGE_GB[planId] ?? 25;
  const usedGB    = getStorageUsedGB();
  const usedPct   = Math.min(100, (usedGB / storageGB) * 100);
  const usedLabel = usedGB >= 1 ? usedGB.toFixed(2) + ' GB' : Math.round(usedGB * 1024) + ' MB';

  const storageBar  = document.querySelector('.storage-bar');
  const storageText = document.querySelector('.storage-info > div:first-child span:last-child');
  if (storageBar)  storageBar.style.width = usedPct + '%';
  if (storageText) storageText.textContent = usedLabel + ' / ' + storageGB + ' GB';

  // Render download items
  if (!state.downloads.length) {
    list.innerHTML = `<div style="text-align:center;padding:64px 24px;color:var(--gray2);">
      <div style="font-size:56px;margin-bottom:16px;">⬇️</div>
      <div style="font-size:1.2rem;font-weight:700;margin-bottom:8px;color:#fff;">No downloads yet</div>
      <div style="font-size:14px;margin-bottom:24px;">Open any title and tap the download button to save it for offline viewing.</div>
      <button onclick="navTo('home')" style="background:var(--red);border:none;color:#fff;padding:12px 28px;border-radius:6px;cursor:pointer;font-weight:700;font-size:14px;">Browse Content</button>
    </div>`;
    return;
  }

  list.innerHTML = state.downloads.map(d => {
    const m = MOVIES.find(x => x.id === d.id) || KIDS_MOVIES.find(x => x.id === d.id);
    if (!m) return '';
    const pct = Math.round(d.progress);
    return `
      <div class="download-item">
        <img class="download-thumb" src="${m.img}" alt="${sanitize(m.title)}" loading="lazy" onerror="this.src='${FALLBACK_IMG}'">
        <div class="download-info">
          <div class="download-title">${sanitize(d.title)}</div>
          <div class="download-meta">${m.rating} • ${d.size}</div>
          ${pct < 100
            ? `<div class="download-progress"><div class="download-bar" style="width:${pct}%;"></div></div><div class="download-status">${pct}% downloaded</div>`
            : `<div class="download-status" style="color:var(--green);">✓ Ready to watch offline</div>`}
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;align-items:center;">
          <button class="download-delete" onclick="removeDownload(${d.id})" title="Delete" aria-label="Delete download">🗑</button>
          ${pct === 100 ? `<button class="card-btn play" onclick="openPlayer(${d.id})" style="width:36px;height:36px;" aria-label="Play">▶</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function removeDownload(id) {
  state.downloads = state.downloads.filter(d => d.id !== id);
  saveState();
  renderDownloads();
  showToast('Download removed 🗑');
}

// ================================================================
// ADMIN DASHBOARD
// ================================================================
function renderAdmin() { showAdminDashboard(); }

function showAdminSection(link, section) {
  document.querySelectorAll('.admin-menu a').forEach(a => a.classList.remove('active'));
  link.classList.add('active');
  const fn = { dashboard:showAdminDashboard, users:showAdminUsers, content:showAdminContent, subscriptions:showAdminSubs, analytics:showAdminAnalytics, notifications:showAdminNotifications, settings:showAdminSettings }[section];
  if (fn) fn();
}

function showAdminDashboard() {
  document.getElementById('admin-content').innerHTML = `
    <div style="font-size:1.5rem;font-weight:700;margin-bottom:24px;">Dashboard Overview</div>
    <div class="admin-stats">
      <div class="stat-card"><div class="stat-label">Total Users</div><div class="stat-value">24,891</div><div class="stat-change">+12.5% this month</div></div>
      <div class="stat-card"><div class="stat-label">Active Subscriptions</div><div class="stat-value">18,204</div><div class="stat-change">+8.2% this month</div></div>
      <div class="stat-card"><div class="stat-label">Monthly Revenue</div><div class="stat-value">$318K</div><div class="stat-change">+15.3% this month</div></div>
      <div class="stat-card"><div class="stat-label">Content Library</div><div class="stat-value">4,200+</div><div class="stat-change">+45 this week</div></div>
      <div class="stat-card"><div class="stat-label">Hours Streamed</div><div class="stat-value">2.4M</div><div class="stat-change">+22% this week</div></div>
    </div>
    <div class="chart-container">
      <div class="chart-title">Monthly Revenue (2026)</div>
      <div class="bar-chart">
        ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((m, i) => {
          const h = [45,55,48,65,72,80,88,75,92,85,96,110][i];
          return `<div class="bar-wrap"><div class="bar-val">$${h}K</div><div class="bar" style="height:${h}px;"></div><div class="bar-label">${m}</div></div>`;
        }).join('')}
      </div>
    </div>
    <div class="admin-table-wrap">
      <div class="admin-table-header"><h3>Recent Activity</h3></div>
      <table class="admin-table">
        <thead><tr><th>User</th><th>Action</th><th>Content</th><th>Time</th><th>Status</th></tr></thead>
        <tbody>
          <tr><td>alex@example.com</td><td>Watched</td><td>Stranger Things S1E3</td><td>2 min ago</td><td><span class="admin-badge badge-green">Active</span></td></tr>
          <tr><td>sarah@email.com</td><td>Subscribed</td><td>Premium Plan</td><td>15 min ago</td><td><span class="admin-badge badge-blue">New</span></td></tr>
          <tr><td>user3@mail.com</td><td>Downloaded</td><td>Extraction</td><td>1 hour ago</td><td><span class="admin-badge badge-green">Active</span></td></tr>
          <tr><td>test@user.com</td><td>Cancelled</td><td>Basic Plan</td><td>3 hours ago</td><td><span class="admin-badge badge-red">Cancelled</span></td></tr>
        </tbody>
      </table>
    </div>
  `;
}

// Admin users data store — persisted to localStorage so edits survive reload
const _adminUsersDefault = [
  {name:'Alex Smith',email:'alex@example.com',plan:'Premium',date:'Jan 15, 2024',status:'active'},
  {name:'Sarah Connor',email:'sarah@email.com',plan:'Standard',date:'Feb 3, 2024',status:'active'},
  {name:'John Doe',email:'john@mail.com',plan:'Basic',date:'Mar 22, 2024',status:'active'},
  {name:'Jane Wilson',email:'jane@test.com',plan:'Premium',date:'Apr 10, 2024',status:'suspended'}
];
function _loadAdminUsers() {
  try { const s = localStorage.getItem('sf_adminUsers'); return s ? JSON.parse(s) : _adminUsersDefault; }
  catch { return _adminUsersDefault; }
}
function _saveAdminUsers() {
  try { localStorage.setItem('sf_adminUsers', JSON.stringify(window.adminUsers)); } catch {}
}
if (!window.adminUsers) window.adminUsers = _loadAdminUsers();

function showAdminUsers(filterQ) {
  const q = (filterQ || '').toLowerCase();
  const filtered = window.adminUsers.filter(u =>
    !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
  );
  document.getElementById('admin-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:24px;">
      <div style="font-size:1.5rem;font-weight:700;">Users <span style="font-size:1rem;color:var(--gray2);font-weight:400;">(${window.adminUsers.length} total)</span></div>
      <div style="display:flex;gap:12px;">
        <input type="text" id="user-search-input" placeholder="Search users..." value="${filterQ||''}" style="background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:8px 16px;border-radius:4px;font-size:14px;" oninput="showAdminUsers(this.value)" aria-label="Search users">
        <button class="admin-add-btn" onclick="openAddUserModal()">+ Add User</button>
        <button class="admin-add-btn" style="background:#222;" onclick="exportUsersCSV()">Export CSV</button>
      </div>
    </div>
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>User</th><th>Email</th><th>Plan</th><th>Joined</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${filtered.map((u,i) => `<tr id="user-row-${window.adminUsers.indexOf(u)}">
            <td style="display:flex;align-items:center;gap:10px;"><div style="width:32px;height:32px;border-radius:50%;background:var(--red);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;flex-shrink:0;">${u.name[0]}</div>${u.name}</td>
            <td>${u.email}</td><td>${u.plan}</td><td>${u.date}</td>
            <td><span class="admin-badge ${u.status==='active'?'badge-green':'badge-red'}">${u.status}</span></td>
            <td style="display:flex;gap:6px;">
              <button class="admin-action-btn" onclick="openEditUserModal(${window.adminUsers.indexOf(u)})">Edit</button>
              <button class="admin-action-btn" onclick="toggleUserStatus(${window.adminUsers.indexOf(u)})">${u.status==='active'?'Suspend':'Activate'}</button>
              <button class="admin-action-btn" style="color:#e50914;" onclick="deleteAdminUser(${window.adminUsers.indexOf(u)})">Delete</button>
            </td>
          </tr>`).join('')}
          ${filtered.length===0?'<tr><td colspan="6" style="text-align:center;color:var(--gray2);padding:32px;">No users found</td></tr>':''}
        </tbody>
      </table>
    </div>
  `;
}

function exportUsersCSV() {
  const rows = [['Name','Email','Plan','Joined','Status']];
  window.adminUsers.forEach(u => rows.push([u.name, u.email, u.plan, u.date, u.status]));
  const csv = rows.map(r => r.map(c => '"'+c+'"').join(',')).join('\n');
  const blob = new Blob([csv], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'streamflix-users.csv';
  a.click();
  showToast('✅ Users CSV downloaded!');
}

function toggleUserStatus(idx) {
  const u = window.adminUsers[idx];
  if (!u) return;
  u.status = u.status === 'active' ? 'suspended' : 'active';
  _saveAdminUsers();
  showToast(u.status === 'active' ? '✅ User activated' : '⚠️ User suspended');
  showAdminUsers();
}

function deleteAdminUser(idx) {
  const u = window.adminUsers[idx];
  if (!u) return;
  if (!confirm('Delete user "' + u.name + '"? This cannot be undone.')) return;
  window.adminUsers.splice(idx, 1);
  _saveAdminUsers();
  showToast('🗑 User deleted');
  showAdminUsers();
}

function openAddUserModal() {
  const div = document.createElement('div');
  div.id = 'add-user-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:9000;display:flex;align-items:center;justify-content:center;';
  div.innerHTML = `
    <div style="background:#222;border-radius:8px;padding:36px;max-width:480px;width:90%;">
      <h2 style="font-size:1.3rem;font-weight:700;margin-bottom:24px;">Add New User</h2>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Full Name</label><input id="nu-name" type="text" placeholder="John Smith" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Email</label><input id="nu-email" type="email" placeholder="john@example.com" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Plan</label><select id="nu-plan" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"><option>Basic</option><option>Standard</option><option selected>Premium</option></select></div>
      <div style="display:flex;gap:12px;margin-top:24px;">
        <button class="admin-add-btn" style="flex:1;padding:12px;" onclick="submitAddUser()">Add User</button>
        <button class="admin-action-btn" style="flex:1;padding:12px;" onclick="document.getElementById('add-user-modal').remove()">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(div);
}

function submitAddUser() {
  const name = document.getElementById('nu-name')?.value?.trim();
  const email = document.getElementById('nu-email')?.value?.trim();
  const plan = document.getElementById('nu-plan')?.value;
  if (!name || !email) { showToast('❌ Name and email are required'); return; }
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const now = new Date();
  window.adminUsers.push({name, email, plan, date: months[now.getMonth()]+' '+now.getDate()+', '+now.getFullYear(), status:'active'});
  _saveAdminUsers();
  document.getElementById('add-user-modal')?.remove();
  showToast('✅ User "'+name+'" added!');
  showAdminUsers();
}

function openEditUserModal(idx) {
  const u = window.adminUsers[idx];
  if (!u) return;
  const div = document.createElement('div');
  div.id = 'edit-user-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:9000;display:flex;align-items:center;justify-content:center;';
  div.innerHTML = `
    <div style="background:#222;border-radius:8px;padding:36px;max-width:480px;width:90%;">
      <h2 style="font-size:1.3rem;font-weight:700;margin-bottom:24px;">Edit User</h2>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Full Name</label><input id="eu-name" type="text" value="${u.name}" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Email</label><input id="eu-email" type="email" value="${u.email}" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Plan</label><select id="eu-plan" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"><option ${u.plan==='Basic'?'selected':''}>Basic</option><option ${u.plan==='Standard'?'selected':''}>Standard</option><option ${u.plan==='Premium'?'selected':''}>Premium</option></select></div>
      <div style="display:flex;gap:12px;margin-top:24px;">
        <button class="admin-add-btn" style="flex:1;padding:12px;" onclick="submitEditUser(${idx})">Save Changes</button>
        <button class="admin-action-btn" style="flex:1;padding:12px;" onclick="document.getElementById('edit-user-modal').remove()">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(div);
}

function submitEditUser(idx) {
  const u = window.adminUsers[idx];
  if (!u) return;
  const name = document.getElementById('eu-name')?.value?.trim();
  const email = document.getElementById('eu-email')?.value?.trim();
  if (!name || !email) { showToast('❌ Name and email are required'); return; }
  u.name = name; u.email = email; u.plan = document.getElementById('eu-plan')?.value;
  _saveAdminUsers();
  document.getElementById('edit-user-modal')?.remove();
  showToast('✅ User updated!');
  showAdminUsers();
}

function showAdminContent(filterQ) {
  const q = (filterQ || '').toLowerCase();
  const filtered = MOVIES.filter(m => !q || m.title.toLowerCase().includes(q) || m.genre.join(' ').toLowerCase().includes(q));
  document.getElementById('admin-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:24px;">
      <div style="font-size:1.5rem;font-weight:700;">Content Library <span style="font-size:1rem;color:var(--gray2);font-weight:400;">(${MOVIES.length} titles)</span></div>
      <div style="display:flex;gap:10px;">
        <input type="text" id="content-search-input" placeholder="Search titles..." value="${filterQ||''}" style="background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:8px 16px;border-radius:4px;font-size:14px;" oninput="showAdminContent(this.value)">
        <button class="admin-add-btn" onclick="exportContentCSV()">Export CSV</button>
        <button class="admin-add-btn" onclick="showAdminUploadModal()">+ Add Movie</button>
      </div>
    </div>
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>Poster</th><th>Title</th><th>Type</th><th>Genre</th><th>Year</th><th>Rating</th><th>Actions</th></tr></thead>
        <tbody>
          ${filtered.map(m => `<tr id="movie-row-${m.id}">
            <td><img src="${m.img}" style="width:40px;height:54px;object-fit:cover;border-radius:2px;" loading="lazy" onerror="this.src='${FALLBACK_IMG}'"></td>
            <td style="font-weight:600;">${sanitize(m.title)}</td>
            <td><span class="admin-badge ${m.type==='series'?'badge-blue':'badge-green'}">${m.type}</span></td>
            <td style="color:var(--gray2);font-size:13px;">${m.genre.slice(0,2).map(g => sanitize(g)).join(', ')}</td>
            <td>${m.year}</td><td>${m.rating}</td>
            <td style="display:flex;gap:6px;">
              <button class="admin-action-btn" onclick="openEditMovieModal(${m.id})">Edit</button>
              <button class="admin-action-btn" style="color:#e50914;" onclick="deleteMovie(${m.id})">Delete</button>
            </td>
          </tr>`).join('')}
          ${filtered.length===0?'<tr><td colspan="7" style="text-align:center;color:var(--gray2);padding:32px;">No content found</td></tr>':''}
        </tbody>
      </table>
    </div>
  `;
}

function exportContentCSV() {
  const rows = [['ID','Title','Type','Genre','Year','Rating','Language']];
  MOVIES.forEach(m => rows.push([m.id, m.title, m.type, m.genre.join('; '), m.year, m.rating, m.lang]));
  const csv = rows.map(r => r.map(c => '"'+String(c).replace(/"/g,'""')+'"').join(',')).join('\n');
  const blob = new Blob([csv], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'streamflix-content.csv';
  a.click();
  showToast('✅ Content library CSV downloaded!');
}

function deleteMovie(id) {
  const idx = MOVIES.findIndex(m => m.id === id);
  if (idx === -1) return;
  if (!confirm('Delete "' + MOVIES[idx].title + '"? This cannot be undone.')) return;
  MOVIES.splice(idx, 1);
  showToast('🗑 Content deleted');
  showAdminContent();
}

function openEditMovieModal(id) {
  const m = MOVIES.find(m => m.id === id);
  if (!m) return;
  const div = document.createElement('div');
  div.id = 'edit-movie-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:9000;display:flex;align-items:center;justify-content:center;overflow-y:auto;';
  div.innerHTML = `
    <div style="background:#222;border-radius:8px;padding:36px;max-width:540px;width:90%;margin:20px auto;">
      <h2 style="font-size:1.3rem;font-weight:700;margin-bottom:24px;">Edit: ${sanitize(m.title)}</h2>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Title</label><input id="em-title" type="text" value="${m.title.replace(/"/g,'&quot;')}" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Type</label><select id="em-type" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"><option ${m.type==='movie'?'selected':''} value="movie">Movie</option><option ${m.type==='series'?'selected':''} value="series">Series</option></select></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Genre (comma-separated)</label><input id="em-genre" type="text" value="${m.genre.join(', ')}" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Year</label><input id="em-year" type="number" value="${m.year}" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Rating</label><select id="em-rating" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"><option ${m.rating==='TV-MA'?'selected':''}>TV-MA</option><option ${m.rating==='TV-14'?'selected':''}>TV-14</option><option ${m.rating==='PG-13'?'selected':''}>PG-13</option><option ${m.rating==='PG'?'selected':''}>PG</option><option ${m.rating==='R'?'selected':''}>R</option></select></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Description</label><textarea id="em-desc" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;min-height:80px;resize:vertical;">${m.desc}</textarea></div>
      <div style="display:flex;gap:12px;margin-top:24px;">
        <button class="admin-add-btn" style="flex:1;padding:12px;" onclick="submitEditMovie(${id})">Save Changes</button>
        <button class="admin-action-btn" style="flex:1;padding:12px;" onclick="document.getElementById('edit-movie-modal').remove()">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(div);
}

function submitEditMovie(id) {
  const m = MOVIES.find(m => m.id === id);
  if (!m) return;
  const title = document.getElementById('em-title')?.value?.trim();
  if (!title) { showToast('❌ Title is required'); return; }
  m.title = title;
  m.type = document.getElementById('em-type')?.value || m.type;
  m.genre = (document.getElementById('em-genre')?.value || '').split(',').map(s => s.trim()).filter(Boolean);
  m.year = parseInt(document.getElementById('em-year')?.value) || m.year;
  m.rating = document.getElementById('em-rating')?.value || m.rating;
  m.desc = document.getElementById('em-desc')?.value || m.desc;
  document.getElementById('edit-movie-modal')?.remove();
  showToast('✅ "' + title + '" updated!');
  showAdminContent();
}

// Feature: Admin content upload modal
function showAdminUploadModal() {
  const div = document.createElement('div');
  div.id = 'admin-upload-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:700;display:flex;align-items:center;justify-content:center;';
  div.innerHTML = `
    <div style="background:var(--dark2);border-radius:8px;padding:40px;max-width:540px;width:90%;max-height:90vh;overflow-y:auto;">
      <h2 style="font-size:1.4rem;font-weight:700;margin-bottom:24px;">Upload New Content</h2>
      <div class="pm-input-group"><label>Title</label><input id="upload-title" type="text" placeholder="e.g. The Last of Us" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:#fff;padding:12px 16px;font-size:15px;border-radius:4px;"></div>
      <div class="pm-input-group"><label>Type</label><select id="upload-type" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:#fff;padding:12px 16px;font-size:15px;border-radius:4px;"><option value="movie">Movie</option><option value="series">Series</option></select></div>
      <div class="pm-input-group"><label>Genre</label><input id="upload-genre" type="text" placeholder="e.g. Action, Drama" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:#fff;padding:12px 16px;font-size:15px;border-radius:4px;"></div>
      <div class="pm-input-group"><label>Year</label><input id="upload-year" type="number" placeholder="2026" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:#fff;padding:12px 16px;font-size:15px;border-radius:4px;"></div>
      <div class="pm-input-group"><label>Rating</label><select id="upload-rating" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:#fff;padding:12px 16px;font-size:15px;border-radius:4px;"><option>TV-MA</option><option>TV-14</option><option>PG-13</option><option>PG</option><option>R</option></select></div>
      <div class="pm-input-group"><label>Description</label><textarea id="upload-desc" placeholder="Short description..." style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:#fff;padding:12px 16px;font-size:15px;border-radius:4px;min-height:80px;resize:vertical;"></textarea></div>
      <div style="display:flex;gap:12px;margin-top:24px;">
        <button class="admin-add-btn" style="flex:1;padding:12px;" onclick="submitAdminUpload()">Add to Library</button>
        <button class="admin-action-btn" style="flex:1;padding:12px;" onclick="document.getElementById('admin-upload-modal').remove()">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(div);
}

function submitAdminUpload() {
  const title = document.getElementById('upload-title')?.value?.trim();
  if (!title) { showToast('❌ Please enter a title'); return; }
  const newId = Math.max(...MOVIES.map(m => m.id)) + 1;
  const newMovie = {
    id: newId,
    title,
    type: document.getElementById('upload-type')?.value || 'movie',
    genre: (document.getElementById('upload-genre')?.value || 'Drama').split(',').map(s => s.trim()),
    year: parseInt(document.getElementById('upload-year')?.value) || 2026,
    lang: 'English',
    seasons: 'Movie',
    rating: document.getElementById('upload-rating')?.value || 'TV-MA',
    match: Math.floor(Math.random() * 20) + 80,
    desc: document.getElementById('upload-desc')?.value || 'A new StreamFlix original.',
    cast: ['StreamFlix Cast'],
    tags: ['StreamFlix Original'],
    img: FALLBACK_IMG,
    backdrop: FALLBACK_BACKDROP,
    trailer: '',
    episodes: [],
  };
  MOVIES.push(newMovie);
  document.getElementById('admin-upload-modal')?.remove();
  showToast('✅ "' + title + '" added to library!');
  showAdminContent();
}

function showAdminSubs() {
  document.getElementById('admin-content').innerHTML = `
    <div style="font-size:1.5rem;font-weight:700;margin-bottom:24px;">Subscriptions & Plans</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-bottom:32px;">
      ${PLANS.map(p => `<div style="background:var(--dark3);border-radius:8px;padding:20px;border:1px solid var(--dark4);"><div style="font-weight:700;font-size:1.1rem;margin-bottom:8px;">${p.name}</div><div id="plan-price-display-${p.id}" style="font-size:2rem;font-weight:900;color:var(--red);margin-bottom:4px;">${p.price}<span style="font-size:0.9rem;color:var(--gray2);font-weight:400;">/mo</span></div><div style="font-size:12px;color:var(--gray2);margin-bottom:12px;">${p.features ? p.features[0] : ''}</div><button class="admin-action-btn" onclick="openEditPlanModal('${p.id}')">Edit Plan</button></div>`).join('')}
    </div>
    <div class="admin-table-wrap">
      <div class="admin-table-header"><h3>Recent Transactions</h3><button class="admin-add-btn" onclick="exportTransactionsCSV()">Export CSV</button></div>
      <table class="admin-table">
        <thead><tr><th>Transaction ID</th><th>User</th><th>Plan</th><th>Amount</th><th>Method</th><th>Date</th><th>Status</th></tr></thead>
        <tbody>
          ${[{id:'TXN-001',user:'alex@example.com',plan:'Premium',amt:'$22.99',method:'Card',date:'May 1, 2026',status:'paid'},{id:'TXN-002',user:'sarah@email.com',plan:'Standard',amt:'$15.49',method:'PayPal',date:'Apr 28, 2026',status:'paid'},{id:'TXN-003',user:'john@mail.com',plan:'Basic',amt:'$6.99',method:'JazzCash',date:'Apr 25, 2026',status:'paid'},{id:'TXN-004',user:'jane@test.com',plan:'Premium',amt:'$22.99',method:'Card',date:'Apr 20, 2026',status:'failed'}]
          .map(t => `<tr><td style="font-family:monospace;font-size:13px;">${t.id}</td><td>${t.user}</td><td>${t.plan}</td><td style="font-weight:700;">${t.amt}</td><td>${t.method}</td><td>${t.date}</td><td><span class="admin-badge ${t.status==='paid'?'badge-green':'badge-red'}">${t.status}</span></td></tr>`).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function showAdminAnalytics() {
  document.getElementById('admin-content').innerHTML = `
    <div style="font-size:1.5rem;font-weight:700;margin-bottom:24px;">Analytics</div>
    <div class="admin-stats">
      <div class="stat-card"><div class="stat-label">Total Watch Hours</div><div class="stat-value">2.4M</div><div class="stat-change">+22% vs last month</div></div>
      <div class="stat-card"><div class="stat-label">Avg Session Length</div><div class="stat-value">1h 45m</div><div class="stat-change">+5 min vs last month</div></div>
      <div class="stat-card"><div class="stat-label">Churn Rate</div><div class="stat-value">3.2%</div><div class="stat-change">-0.5% improvement</div></div>
      <div class="stat-card"><div class="stat-label">New Signups</div><div class="stat-value">1,204</div><div class="stat-change">+18% vs last month</div></div>
    </div>
    <div class="chart-container">
      <div class="chart-title">Top 5 Most Watched</div>
      ${MOVIES.slice(0,5).map((m, i) => `
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
          <span style="font-size:1.2rem;font-weight:700;color:var(--gray2);min-width:20px;">${i+1}</span>
          <img src="${m.img}" style="width:40px;height:54px;object-fit:cover;border-radius:4px;" loading="lazy" onerror="this.src='${FALLBACK_IMG}'">
          <div style="flex:1;"><div style="font-weight:600;margin-bottom:4px;">${sanitize(m.title)}</div>
            <div style="height:8px;background:var(--dark4);border-radius:4px;overflow:hidden;"><div style="width:${95-i*15}%;height:100%;background:var(--red);border-radius:4px;"></div></div>
          </div>
          <span style="font-size:13px;color:var(--gray2);">${(50-i*8).toFixed(1)}K hrs</span>
        </div>
      `).join('')}
    </div>
  `;
}

function showAdminNotifications() {
  document.getElementById('admin-content').innerHTML = `
    <div style="font-size:1.5rem;font-weight:700;margin-bottom:24px;">Send Notifications</div>
    <div style="background:var(--dark2);border-radius:8px;padding:24px;max-width:600px;">
      <div class="pm-input-group"><label>Notification Type</label><select id="admin-notif-type" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:12px 16px;font-size:15px;border-radius:4px;" aria-label="Notification type"><option>New Release Announcement</option><option>New Episode Alert</option><option>Billing Reminder</option><option>Custom Message</option></select></div>
      <div class="pm-input-group"><label>Send To</label><select id="admin-notif-recipients" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:12px 16px;font-size:15px;border-radius:4px;" aria-label="Recipients"><option>All Users (24,891)</option><option>Premium Users</option><option>Standard Users</option><option>Basic Users</option></select></div>
      <div class="pm-input-group"><label>Title</label><input id="admin-notif-title" type="text" placeholder="Notification title" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:12px 16px;font-size:15px;border-radius:4px;" aria-label="Notification title"></div>
      <div class="pm-input-group"><label>Message</label><textarea id="admin-notif-message" placeholder="Your notification message..." style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:12px 16px;font-size:15px;border-radius:4px;min-height:100px;resize:vertical;" aria-label="Message"></textarea></div>
      <div style="display:flex;gap:12px;">
        <button class="admin-add-btn" style="flex:1;padding:12px;" onclick="sendAdminNotification()">Send Now</button>
        <button class="admin-action-btn" style="flex:1;padding:12px;" onclick="scheduleAdminNotification()">Schedule</button>
      </div>
    </div>
  `;
}

function showAdminSettings() {
  document.getElementById('admin-content').innerHTML = `
    <div style="font-size:1.5rem;font-weight:700;margin-bottom:24px;">Platform Settings</div>
    <div style="background:var(--dark2);border-radius:8px;padding:24px;max-width:600px;">
      <div class="pm-input-group"><label>Platform Name</label><input type="text" value="StreamFlix" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:12px 16px;font-size:15px;border-radius:4px;" aria-label="Platform name"></div>
      <div class="pm-input-group"><label>Support Email</label><input type="email" value="support@streamflix.com" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:12px 16px;font-size:15px;border-radius:4px;" aria-label="Support email"></div>
      <button class="admin-add-btn" style="padding:12px 32px;" onclick="saveAdminSettings()">Save Settings</button>
    </div>
  `;
}

// ================================================================
// FAQ
// ================================================================
function renderFAQ() {
  const list = document.getElementById('faq-list');
  if (!list) return;
  list.innerHTML = FAQS.map((f, i) => `
    <div class="faq-item">
      <button class="faq-q" onclick="toggleFAQ(${i})" aria-expanded="false" id="faq-btn-${i}"><span>${sanitize(f.q)}</span><span class="faq-toggle" id="faq-toggle-${i}">+</span></button>
      <div class="faq-a" id="faq-a-${i}">${sanitize(f.a)}</div>
    </div>
  `).join('');
}
function toggleFAQ(i) {
  document.getElementById('faq-a-' + i)?.classList.toggle('open');
  document.getElementById('faq-toggle-' + i)?.classList.toggle('open');
}

// ================================================================
// TOAST
// ================================================================
let toastTimer;
function showToast(msg, icon) {
  const t = document.getElementById('toast');
  const m = document.getElementById('toast-msg');
  const ic = document.getElementById('toast-icon');
  if (m) m.textContent = msg;
  if (ic) ic.textContent = icon || '✓';
  if (t) t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t?.classList.remove('show'), 2800);
}

function toggleProfileMenu() {
  const dd = document.getElementById('profile-dropdown');
  if (dd) dd.style.display = dd.style.display === 'block' ? 'none' : 'block';
}

// ================================================================
// NAV / SCROLL
// FIX: Global listeners wrapped in AbortController to prevent memory leaks.
// Call _initGlobalListeners() once; call _destroyGlobalListeners() before re-init.
// ================================================================
let _globalListenersAbort = null;

function _destroyGlobalListeners() {
  if (_globalListenersAbort) { _globalListenersAbort.abort(); _globalListenersAbort = null; }
}

function _initGlobalListeners() {
  _destroyGlobalListeners();
  const ctrl = new AbortController();
  _globalListenersAbort = ctrl;
  const sig = { signal: ctrl.signal };

  window.addEventListener('scroll', () => {
    const nav = document.getElementById('top-nav');
    if (nav) { nav.classList.toggle('scrolled', window.scrollY > 80); nav.classList.toggle('transparent', window.scrollY <= 80); }
    const btn = document.getElementById('scroll-top-btn');
    if (btn) btn.classList.toggle('visible', window.scrollY > 400);
  }, sig);

  document.addEventListener('click', e => {
    if (!e.target.closest('.profile-menu')) {
      const dd = document.getElementById('profile-dropdown');
      if (dd) dd.style.display = 'none';
    }
    if (!e.target.closest('.notif-btn') && !e.target.closest('.notif-panel')) closeNotifPanel();
  }, sig);

  _addKeyboardListeners(sig);
}
// Bootstrap global listeners once on load
_initGlobalListeners();

// ── EXPLORE ALL — map row titles to nav sections ─────────────────────
(function setupExploreAll() {
  // Map keywords in row title text → navTo() page id
  // FIX #21: The correct nav target for TV content is 'shows' (resolves to
  // #section-shows). 'tv-shows' resolves to #section-tv-shows which does not
  // exist, so Explore All clicks on TV rows silently did nothing.
  const rowMap = [
    { keys: ['anime'],              page: 'shows',    genre: 'Anime'         },
    { keys: ['international','foreign'], page: 'shows', genre: 'International'},
    { keys: ['crime','mystery'],    page: 'shows',    genre: 'Crime'         },
    { keys: ['sci-fi','fantasy'],   page: 'movies',   genre: 'Sci-Fi'        },
    { keys: ['stand-up','comedy special'], page: 'shows', genre: 'Comedy'   },
    { keys: ['documentar'],         page: 'shows',    genre: 'Documentary'   },
    { keys: ['romance','drama'],    page: 'shows',    genre: 'Romance'       },
    { keys: ['blockbuster','movie'], page: 'movies',  genre: null            },
    { keys: ['action','adventure'], page: 'movies',   genre: 'Action'        },
    { keys: ['horror'],             page: 'shows',    genre: 'Horror'        },
    { keys: ['trending'],           page: 'shows',    genre: null            },
    { keys: ['popular'],            page: 'movies',   genre: null            },
    { keys: ['new release'],        page: 'movies',   genre: null            },
    { keys: ['top 10'],             page: 'shows',    genre: null            },
    { keys: ['originals'],          page: 'shows',    genre: null            },
    { keys: ['continue watching'],  page: 'shows',    genre: null            },
  ];

  document.addEventListener('click', function(e) {
    const btn = e.target.closest('.row-explore');
    if (!btn) return;
    e.stopPropagation();

    // Find the row title text
    const header = btn.closest('.row-header');
    if (!header) { navTo('movies'); return; }
    const titleEl = header.querySelector('.row-title');
    const titleText = titleEl ? titleEl.textContent.toLowerCase() : '';

    let targetPage = 'movies'; // default fallback
    for (const entry of rowMap) {
      if (entry.keys.some(k => titleText.includes(k))) {
        targetPage = entry.page;
        break;
      }
    }
    navTo(targetPage);
  });
})();

function toggleMobileNav() {
  const nav = document.getElementById('mobile-nav-drawer');
  const overlay = document.getElementById('mobile-nav-overlay');
  const isOpen = nav.style.left === '0px';
  nav.style.left = isOpen ? '-280px' : '0px';
  if (overlay) overlay.style.display = isOpen ? 'none' : 'block';
}
function closeMobileNav() {
  const nav = document.getElementById('mobile-nav-drawer');
  const overlay = document.getElementById('mobile-nav-overlay');
  if (nav) nav.style.left = '-280px';
  if (overlay) overlay.style.display = 'none';
}

// ================================================================
// KIDS MODE — FIX: element exists in HTML, modal searches both arrays
// ================================================================
function openKidsMode() {
  const overlay = document.getElementById('kids-overlay');
  if (!overlay) return;
  overlay.style.display = 'block';

  const content = document.getElementById('kids-content');
  if (!content) return;

  const kidsWithImg = arr => arr.filter(m => m.img && !m.img.includes('FALLBACK'));
  const categories = [
    { label: '🌟 Popular with Kids', items: kidsWithImg(shuffle(KIDS_MOVIES)).slice(0, 14) },
    { label: '🎬 Kids Movies', items: kidsWithImg(KIDS_MOVIES.filter(m => m.type === 'movie')).slice(0,14) },
    { label: '📺 Kids Shows & Series', items: kidsWithImg(KIDS_MOVIES.filter(m => m.type === 'series')).slice(0,14) },
    { label: '🎵 Music & Songs', items: kidsWithImg(KIDS_MOVIES.filter(m => m.genre.includes('Musical') || m.genre.includes('Music'))).slice(0,12) },
    { label: '🦁 Animals & Nature', items: kidsWithImg(KIDS_MOVIES.filter(m => m.tags.some(t => ['Animals','Horses','Dinosaurs','Pokémon','Ocean'].includes(t)))).slice(0,12) },
    { label: '🦸 Superheroes', items: kidsWithImg(KIDS_MOVIES.filter(m => m.tags.some(t => t.includes('Superhero') || t.includes('Marvel')))).slice(0,12) },
    { label: '🧙 Fantasy & Magic', items: kidsWithImg(KIDS_MOVIES.filter(m => m.genre.includes('Fantasy') || m.tags.some(t => t.includes('Magic') || t.includes('Fantasy')))).slice(0,12) },
    { label: '👶 For Toddlers', items: kidsWithImg(KIDS_MOVIES.filter(m => m.tags.some(t => t === 'Toddler' || t === 'Educational'))).slice(0,12) },
    { label: '🎮 Action & Adventure', items: kidsWithImg(KIDS_MOVIES.filter(m => m.genre.includes('Action') || m.genre.includes('Adventure'))).slice(0,14) },
    { label: '😂 Funny & Comedy', items: kidsWithImg(KIDS_MOVIES.filter(m => m.genre.includes('Comedy'))).slice(0,14) },
    { label: '❤️ Heartwarming Picks', items: kidsWithImg(KIDS_MOVIES.filter(m => m.tags.some(t => ['Wholesome','Heartwarming','Feel-Good','Family','Emotional','Sweet'].includes(t)))).slice(0,12) },
    { label: '🏆 All-Time Classics', items: kidsWithImg(KIDS_MOVIES.filter(m => m.match >= 90)).slice(0,14) },
  ];

  content.innerHTML = categories.map(cat => `
    <div style="margin-bottom:40px;">
      <h2 style="font-size:1.5rem;font-weight:700;margin-bottom:16px;color:#fff;">${cat.label}</h2>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:16px;">
        ${cat.items.map(m => `
          <div class="kids-card" onclick="openPlayer(${m.id})" style="border-radius:12px;overflow:hidden;cursor:pointer;transition:transform 0.25s;background:rgba(255,255,255,0.1);" onmouseover="this.style.transform='scale(1.07) rotate(-1deg)'" onmouseout="this.style.transform=''">
            <img src="${m.img}" alt="${sanitize(m.title)}" style="width:100%;aspect-ratio:2/3;object-fit:cover;display:block;" loading="lazy" onerror="this.src='${FALLBACK_IMG}'">
            <div style="padding:10px;text-align:center;font-weight:700;font-size:13px;color:#fff;">${sanitize(m.title)}</div>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');
}

function closeKidsMode() {
  const overlay = document.getElementById('kids-overlay');
  if (overlay) overlay.style.display = 'none';
}

// ================================================================
// PROFILE EDITOR
// ================================================================
function openProfileEditor() {
  const existing = document.getElementById('profile-edit-modal');
  if (existing) { existing.style.display = 'flex'; return; }
  const div = document.createElement('div');
  div.id = 'profile-edit-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:600;display:flex;align-items:center;justify-content:center;';
  div.setAttribute('role', 'dialog');
  div.setAttribute('aria-modal', 'true');
  div.innerHTML = `
    <div style="background:var(--dark2);border-radius:8px;padding:40px;max-width:500px;width:90%;">
      <h2 style="font-size:1.5rem;font-weight:700;margin-bottom:24px;">Edit Profile</h2>
      <div style="display:flex;align-items:center;gap:20px;margin-bottom:24px;">
        <div style="width:80px;height:80px;border-radius:6px;background:var(--red);display:flex;align-items:center;justify-content:center;font-size:40px;font-weight:700;cursor:pointer;" id="profile-avatar-display" onclick="showToast('Avatar picker coming soon!')">A</div>
        <div><div style="font-weight:600;margin-bottom:4px;">Change avatar</div><div style="font-size:13px;color:var(--gray2);">Choose from our collection</div></div>
      </div>
      <div class="pm-input-group"><label>Profile Name</label><input type="text" id="edit-profile-name" value="${sanitize(state.currentUser.name)}" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:12px 16px;font-size:15px;border-radius:4px;" aria-label="Profile name"></div>
      <div style="display:flex;gap:12px;margin-top:24px;">
        <button onclick="saveProfile()" style="background:var(--white);color:var(--black);border:none;padding:12px 28px;border-radius:4px;font-weight:700;cursor:pointer;">Save</button>
        <button onclick="document.getElementById('profile-edit-modal').style.display='none'" style="background:transparent;border:1px solid var(--gray);color:var(--gray2);padding:12px 28px;border-radius:4px;cursor:pointer;">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(div);
}

function saveProfile() {
  const name = document.getElementById('edit-profile-name')?.value || state.currentUser.name;
  state.currentUser.name = sanitize(name);
  saveState();
  document.getElementById('profile-edit-modal').style.display = 'none';
  updateUserUI();
  showToast('Profile saved! ✓');
}

// ================================================================
// FORGOT PASSWORD
// ================================================================
function showForgotPassword() {
  const div = document.createElement('div');
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.9);z-index:700;display:flex;align-items:center;justify-content:center;';
  div.innerHTML = `
    <div style="background:var(--dark2);border-radius:8px;padding:48px;max-width:450px;width:90%;text-align:center;">
      <h2 style="font-size:1.5rem;font-weight:700;margin-bottom:12px;">Forgot Password</h2>
      <p style="color:var(--gray2);margin-bottom:24px;font-size:14px;">Enter your email and we'll send you a reset link.</p>
      <input type="email" id="forgot-email" placeholder="you@example.com" style="width:100%;background:var(--dark3);border:1px solid var(--dark4);color:var(--white);padding:12px 16px;font-size:15px;border-radius:4px;margin-bottom:16px;" aria-label="Email address">
      <button onclick="sendResetEmail(this.closest('div').parentElement)" style="width:100%;background:var(--red);color:#fff;border:none;padding:14px;font-size:16px;font-weight:700;border-radius:4px;cursor:pointer;margin-bottom:12px;">Send Reset Email</button>
      <button onclick="this.closest('div').parentElement.remove()" style="background:none;border:none;color:var(--gray2);font-size:14px;cursor:pointer;">Go back to Sign In</button>
    </div>
  `;
  document.body.appendChild(div);
}
function sendResetEmail(overlay) {
  overlay.remove();
  showToast('📧 Reset link sent! Check your email.');
}

// ================================================================
// UTILS — shuffle defined in data.js
// ================================================================

// ================================================================
// INIT — FIX: profile page shown once per session, then home forever
// ================================================================
document.addEventListener('DOMContentLoaded', () => {
  renderFAQ();
  setupGenreTabs();
  renderNotifications();
  // Initialize language (apply saved or default)
  applyLanguage(_sfActiveLang);
  // FIX Bug#1: startHeroRotation() is called inside renderHome() → startHeroRotation().
  // Calling it here too caused a double-start every time the home section loaded.
  // Removed from here; renderHome() is the single owner of hero rotation.
  updateUserUI();

  // Responsive hamburger with resize fallback
  const mq = window.matchMedia('(max-width:768px)');
  const toggleHamburger = e => {
    const hb = document.getElementById('hamburger-btn');
    if (hb) hb.style.display = e.matches ? 'block' : 'none';
  };
  // FIX: use AbortController to avoid re-attaching resize/change listeners
  const resizeCtrl = new AbortController();
  mq.addEventListener('change', toggleHamburger, { signal: resizeCtrl.signal });
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => toggleHamburger(window.matchMedia('(max-width:768px)')), 150);
  }, { signal: resizeCtrl.signal });
  toggleHamburger(mq);

  // FIX: If logged in but profile not selected this session → show profiles
  // If logged in AND profile already selected → go straight to app (never show profiles again mid-session)
  if (state.loggedIn) {
    if (state.profileSelected) {
      showApp();
    } else {
      showPage('profiles');
    }
  } else {
    showPage('landing');
  }

  // Update footer year dynamically
  const yearEl = document.getElementById('footer-year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  console.log('🎬 StreamFlix initialized. Keyboard shortcuts: Space=play/pause, ←→=seek, F=fullscreen, M=mute, Esc=close');
});

// ================================================================
// ADMIN HELPER FUNCTIONS — CSV Export, Plan Editor, Notifications, Settings
// ================================================================

function exportTransactionsCSV() {
  const transactions = [
    {id:'TXN-001',user:'alex@example.com',plan:'Premium',amt:'$22.99',method:'Card',date:'May 1, 2026',status:'paid'},
    {id:'TXN-002',user:'sarah@email.com',plan:'Standard',amt:'$15.49',method:'PayPal',date:'Apr 28, 2026',status:'paid'},
    {id:'TXN-003',user:'john@mail.com',plan:'Basic',amt:'$6.99',method:'JazzCash',date:'Apr 25, 2026',status:'paid'},
    {id:'TXN-004',user:'jane@test.com',plan:'Premium',amt:'$22.99',method:'Card',date:'Apr 20, 2026',status:'failed'}
  ];
  const rows = [['Transaction ID','User','Plan','Amount','Method','Date','Status']];
  transactions.forEach(t => rows.push([t.id, t.user, t.plan, t.amt, t.method, t.date, t.status]));
  const csv = rows.map(r => r.map(c => '"'+c+'"').join(',')).join('\n');
  const blob = new Blob([csv], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'streamflix-transactions.csv';
  a.click();
  showToast('✅ Transactions CSV downloaded!');
}

function openEditPlanModal(planId) {
  const p = PLANS.find(x => x.id === planId);
  if (!p) return;
  const div = document.createElement('div');
  div.id = 'edit-plan-modal';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:9000;display:flex;align-items:center;justify-content:center;';
  const qualityOpts = ['SD','HD','Full HD','4K Ultra HD'];
  const curQuality = p.quality && p.quality.includes('4K') ? '4K Ultra HD' : p.quality && p.quality.includes('FHD') ? 'Full HD' : p.quality && p.quality.includes('HD') ? 'HD' : 'SD';
  div.innerHTML = `
    <div style="background:#222;border-radius:8px;padding:36px;max-width:440px;width:90%;">
      <h2 style="font-size:1.3rem;font-weight:700;margin-bottom:6px;">Edit Plan: ${p.name}</h2>
      <p style="font-size:13px;color:#aaa;margin-bottom:24px;">Changes update live across the platform</p>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Plan Name</label><input id="ep-name" type="text" value="${p.name}" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Monthly Price</label>
        <div style="display:flex;align-items:center;gap:8px;">
          <span style="color:#aaa;font-size:18px;">$</span>
          <input id="ep-price" type="number" min="0" step="0.01" value="${p.priceNum != null ? p.priceNum : parseFloat((p.price || '0').replace(/[^0-9.]/g, ''))}" style="flex:1;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;">
        </div>
      </div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Max Simultaneous Streams</label><input id="ep-screens" type="number" min="1" max="10" value="${p.screens}" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Video Quality</label>
        <select id="ep-quality" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;">
          ${qualityOpts.map(q => `<option ${q===curQuality?'selected':''}>${q}</option>`).join('')}
        </select>
      </div>
      <div style="margin-bottom:14px;"><label style="font-size:13px;color:#aaa;display:block;margin-bottom:6px;">Max Downloads</label><input id="ep-downloads" type="number" min="0" max="20" value="${p.downloads}" style="width:100%;background:#333;border:1px solid #444;color:#fff;padding:10px 14px;border-radius:4px;font-size:15px;"></div>
      <div style="display:flex;gap:12px;margin-top:24px;">
        <button class="admin-add-btn" style="flex:1;padding:12px;" onclick="submitPlanEdit('${planId}')">Save Changes</button>
        <button class="admin-action-btn" style="flex:1;padding:12px;" onclick="document.getElementById('edit-plan-modal').remove()">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(div);
}

function submitPlanEdit(planId) {
  const p = PLANS.find(x => x.id === planId);
  if (!p) return;
  const name = document.getElementById('ep-name')?.value?.trim();
  const priceVal = parseFloat(document.getElementById('ep-price')?.value);
  const screens = parseInt(document.getElementById('ep-screens')?.value);
  const downloads = parseInt(document.getElementById('ep-downloads')?.value);
  const quality = document.getElementById('ep-quality')?.value;
  if (!name) { showToast('❌ Plan name cannot be empty'); return; }
  if (isNaN(priceVal) || priceVal < 0) { showToast('❌ Enter a valid price'); return; }
  // Update the actual PLANS array
  p.name = name;
  p.priceNum = priceVal;
  p.price = '\$' + priceVal.toFixed(2);
  p.screens = screens || p.screens;
  p.downloads = downloads || p.downloads;
  if (quality === '4K Ultra HD') p.quality = ['4K','HDR'];
  else if (quality === 'Full HD') p.quality = ['FHD'];
  else if (quality === 'HD') p.quality = ['HD'];
  else p.quality = ['SD'];
  document.getElementById('edit-plan-modal')?.remove();
  showToast('✅ Plan "' + name + '" updated to \$' + priceVal.toFixed(2) + '/mo');
  showAdminSubs();
}

function sendAdminNotification() {
  const title = document.getElementById('admin-notif-title')?.value?.trim();
  const msg = document.getElementById('admin-notif-message')?.value?.trim();
  const sendTo = document.getElementById('admin-notif-recipients')?.value || 'All Users';
  if (!title) { showToast('❌ Please enter a notification title'); return; }
  if (!msg) { showToast('❌ Please enter a message'); return; }
  // Add to notifications panel
  const notifList = document.getElementById('notif-list');
  if (notifList) {
    const item = document.createElement('div');
    item.className = 'notif-item';
    item.innerHTML = '<div class="notif-dot new"></div><div class="notif-text"><div class="notif-title">📢 ' + title + '</div><div class="notif-sub">' + msg.substring(0,60) + (msg.length>60?'...':'') + ' • Just now</div></div>';
    notifList.prepend(item);
    const badge = document.getElementById('notif-badge');
    if (badge) badge.textContent = parseInt(badge.textContent||0) + 1;
  }
  showToast('✅ Notification sent to ' + sendTo + '!');
}

function scheduleAdminNotification() {
  const title = document.getElementById('admin-notif-title')?.value?.trim();
  if (!title) { showToast('❌ Please enter a notification title first'); return; }
  showToast('🕐 Notification "' + title + '" scheduled for tomorrow 9:00 AM');
}

function saveAdminSettings() {
  const name = document.querySelector('[aria-label="Platform name"]')?.value?.trim();
  const email = document.querySelector('[aria-label="Support email"]')?.value?.trim();
  if (!name) { showToast('❌ Platform name cannot be empty'); return; }
  if (!email || !/\S+@\S+\.\S+/.test(email)) { showToast('❌ Enter a valid support email'); return; }
  // Update page title
  document.title = name + ' — Watch Anywhere';
  showToast('✅ Settings saved! Platform: ' + name);
}

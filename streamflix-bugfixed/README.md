# 🎬 StreamFlix — Netflix Clone

A feature-rich Netflix-inspired streaming platform UI built with vanilla HTML, CSS, and JavaScript.

## 📁 Project Structure

```
streamflix/
├── index.html        # Main HTML (all pages & sections)
├── style.css         # All styles (variables, layout, components, responsive)
├── script.js         # All logic (state, routing, player, search, localStorage)
├── assets/
│   ├── images/       # Local images (optional)
│   └── icons/        # Local icons (optional)
└── README.md         # This file
```

## ✨ Features

### Core Pages
- **Landing page** — hero banner, feature rows, FAQ accordion, footer
- **Login / Register** — form validation, Google/Facebook social buttons
- **Profile selection** — multi-profile picker with Kids mode
- **Main app** — Home, TV Shows, Movies, New & Popular, My List, Browse by Language
- **Video player** — full-screen overlay with real `<video>` element support
- **Movie detail modal** — episodes list, More Like This, cast info
- **My List** — persistent across sessions via localStorage
- **Search** — live filtering by title, genre, year, and rating
- **Account & Settings** — plans, devices, security, preferences
- **Payment** — Credit card, PayPal, Stripe, JazzCash, Easypaisa
- **Downloads** — progress tracking
- **Admin Dashboard** — users, content, subscriptions, analytics

### New Features (vs. original)
| Feature | Details |
|---|---|
| **localStorage persistence** | My List, Continue Watching progress, profile name, selected plan |
| **Real `<video>` element** | Swap `demoSrc` in `openPlayer()` for a real stream URL |
| **YouTube hero trailer** | Muted autoplay via YouTube IFrame API; toggle with 🔇/🔊 button |
| **Live search filters** | Filter by title, genre, year, rating simultaneously |
| **Keyboard shortcuts** | `Space` play/pause · `← →` seek 10s · `F` fullscreen · `M` mute · `Esc` close |
| **Working genre tabs** | TV Shows and Movies pages filter by genre instantly |
| **Subtitle selector** | CC Off / English / Español / Français |
| **Audio track selector** | Switch dubbed audio tracks |
| **Volume control + mute** | Real slider + keyboard `M` |
| **Input validation** | Login and register forms validate before proceeding |
| **Touch scroll / scroll-snap** | Card rows support swipe on mobile |
| **Scroll-to-top button** | Appears after scrolling 400px |

## 🚀 How to Run

### Option 1 — Open directly
Just open `index.html` in any modern browser. No build step required.

### Option 2 — Local server (recommended for YouTube trailer API)
```bash
# Python 3
python -m http.server 8080

# Node.js
npx serve .
```
Then visit `http://localhost:8080`

## 🎮 Keyboard Shortcuts (in Player)

| Key | Action |
|---|---|
| `Space` | Play / Pause |
| `←` | Rewind 10 seconds |
| `→` | Fast-forward 10 seconds |
| `F` | Toggle fullscreen |
| `M` | Toggle mute |
| `Esc` | Close player |

## 🔧 Customisation

### Connect a real video
In `script.js` → `openPlayer()`, set:
```js
const demoSrc = 'https://your-stream-url/video.mp4';
```

### Connect TMDB API
Replace the `MOVIES` array in `script.js` with live data:
```js
const res = await fetch(`https://api.themoviedb.org/3/trending/all/week?api_key=YOUR_KEY`);
const data = await res.json();
```

### Add Stripe payments
Replace `processPayment()` in `script.js` with Stripe.js:
```js
const stripe = Stripe('pk_test_...');
const { error } = await stripe.confirmCardPayment(clientSecret, { ... });
```

## 📱 Responsive Breakpoints

| Breakpoint | Layout |
|---|---|
| `> 1024px` | Full desktop layout |
| `768–1024px` | Condensed cards (25% width) |
| `< 768px` | Hamburger nav, 33% cards, hidden sidebar |
| `< 480px` | 50% cards, stacked payment form |

## 🛠 Tech Stack

- **HTML5** — semantic markup, `<video>` element, IFrame embed
- **CSS3** — custom properties, grid, flexbox, scroll-snap, animations
- **Vanilla JS** — no frameworks, localStorage, YouTube IFrame API
- **TMDB** — poster and backdrop images (free tier)
- **YouTube IFrame API** — muted hero trailer autoplay

## 📄 License

MIT — free for personal and commercial use.

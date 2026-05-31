# StreamFlix — Backend Setup Guide

Everything lives in **`backend.js`**. Open it, fill in `SF_CONFIG`, and you're done. No build step. No CLI. No framework.

---

## 1 · Firebase (Auth + Firestore)

> **Time: ~8 minutes** · Free tier is more than enough for development

### Step 1 — Create a project
1. Go to **[console.firebase.google.com](https://console.firebase.google.com)**
2. Click **Add project** → give it a name → Continue (disable Analytics if you want) → Create project

### Step 2 — Register a Web app
1. On the project overview, click the **`</>`** (Web) icon
2. Name it "StreamFlix" → Register app
3. Copy the `firebaseConfig` object shown. It looks like:
```js
const firebaseConfig = {
  apiKey: "AIzaSy...",
  authDomain: "your-project.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project.appspot.com",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abc..."
};
```
4. Paste those values into `SF_CONFIG.firebase` in **`backend.js`**

### Step 3 — Enable Authentication
1. Left sidebar → **Build → Authentication** → Get started
2. **Sign-in method** tab → Enable **Email/Password**
3. Also enable **Google** (add a support email when prompted)

### Step 4 — Create Firestore Database
1. Left sidebar → **Build → Firestore Database** → Create database
2. Start in **production mode** → choose a region close to your users → Done

### Step 5 — Set Security Rules
In Firestore → **Rules** tab, replace the default with:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Users can only read/write their own data
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }

    // Catalog: anyone can read; only admins can write
    match /catalog/{id} {
      allow read: if true;
      allow write: if request.auth != null
        && get(/databases/$(database)/documents/users/$(request.auth.uid)/profile/info).data.isAdmin == true;
    }
  }
}
```

Click **Publish**.

---

## 2 · Stripe (Real Subscriptions)

> **Time: ~10 minutes** · Use test mode until you're ready to go live

### Step 1 — Get your keys
1. Go to **[dashboard.stripe.com](https://dashboard.stripe.com)** → create a free account
2. Top left toggle: make sure you're in **Test mode**
3. **Developers → API keys** → copy the **Publishable key** (starts with `pk_test_...`)
4. Paste it into `SF_CONFIG.stripe.publishableKey` in **`backend.js`**

### Step 2 — Create subscription products
For each plan (Basic, Standard, Premium):
1. Dashboard → **Products → Add product**
2. Name it (e.g. "StreamFlix Basic")
3. **Pricing**: Recurring → Monthly → set price (e.g. $6.99)
4. Save — copy the **Price ID** (starts with `price_...`)
5. Paste into `SF_CONFIG.stripe.priceIds` in **`backend.js`**:
```js
priceIds: {
  basic:    "price_abc123",     // your real Price IDs
  standard: "price_def456",
  premium:  "price_ghi789",
},
```

### Step 3 — Deploy a checkout endpoint

Stripe requires a server to create Checkout Sessions. The simplest option:

#### Option A — Firebase Cloud Functions (recommended if you already have Firebase)

```bash
npm install -g firebase-tools
firebase login
cd your-streamflix-dir
firebase init functions
```

Then in `functions/index.js`:

```js
const functions = require('firebase-functions');
const stripe = require('stripe')(functions.config().stripe.secret);

exports.createCheckoutSession = functions.https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') { res.status(204).send(''); return; }

  const { priceId, userId, userEmail, successUrl, cancelUrl } = req.body;

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    payment_method_types: ['card'],
    line_items: [{ price: priceId, quantity: 1 }],
    customer_email: userEmail,
    metadata: { userId },
    success_url: successUrl,
    cancel_url:  cancelUrl,
  });

  res.json({ sessionId: session.id, url: session.url });
});
```

Deploy:
```bash
firebase functions:config:set stripe.secret="sk_test_YOUR_SECRET_KEY"
firebase deploy --only functions
```

Copy the function URL → paste into `SF_CONFIG.stripe.checkoutEndpoint` in **`backend.js`**.

#### Option B — Vercel Serverless (even simpler)

Create `api/checkout.js` in any Vercel project:

```js
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

export default async function handler(req, res) {
  const { priceId, userId, userEmail, successUrl, cancelUrl } = req.body;
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    payment_method_types: ['card'],
    line_items: [{ price: priceId, quantity: 1 }],
    customer_email: userEmail,
    metadata: { userId },
    success_url: successUrl,
    cancel_url: cancelUrl,
  });
  res.json({ url: session.url });
}
```

Add `STRIPE_SECRET_KEY` as an environment variable in Vercel dashboard, then deploy.

---

## 3 · Verify everything works

| Test | Expected result |
|------|----------------|
| Register new account | Toast + verification email arrives |
| Click email link | Redirected back to StreamFlix login |
| Sign in | Personalised data loads from Firestore |
| Add to My List | Persists after clearing localStorage |
| Admin → Content → Add Title | Title appears in Firestore console |
| Choose plan → Start Membership | Stripe Checkout opens |
| Complete Stripe test payment (`4242 4242 4242 4242`) | Returns to app, plan activated |

---

## 4 · Going to production

1. In Stripe Dashboard, toggle off **Test mode**
2. Replace `pk_test_...` with `pk_live_...` in `SF_CONFIG.stripe.publishableKey`
3. Update your server's secret key environment variable to `sk_live_...`
4. In Firebase Console → Authentication → Sign-in method → add your production domain under **Authorised domains**
5. Update Firestore rules if needed

---

## Feature flags

You can disable any feature without deleting code:

```js
features: {
  firebaseAuth:   false,   // falls back to localStorage login
  firestoreSync:  false,   // falls back to localStorage data
  stripePayments: false,   // falls back to mock payment flow
  enhancedAdmin:  false,   // falls back to original admin panel
},
```

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| "Firebase not initialised" | Check `apiKey` and `authDomain` in `SF_CONFIG` |
| "Email not verified" error on login | Click the link in the verification email; check spam |
| Google sign-in popup blocked | Allow popups for localhost in browser settings |
| Stripe redirects to wrong URL | Set `successUrl`/`cancelUrl` to your actual domain |
| Firestore permission denied | Double-check the security rules in Step 5 above |
| Admin can't write to catalog | Make sure `isAdmin: true` is set in the user's Firestore profile doc |

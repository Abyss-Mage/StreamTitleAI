# 🧠 StreamTitle.AI

**Version:** 3.0 (V4 Roadmap Planning)
**Status:** Actively in Development

## 📘 Overview

**StreamTitle.AI** is a full-stack, AI-driven application designed to empower content creators across **YouTube, Twitch, and Kick**.

Self-hosted, built with **Next.js**, **Go**, **PostgreSQL**, and AI models through **OpenRouter**, the platform has evolved from a simple generator into a secure, data-connected ecosystem. It provides AI-powered tools for SEO, content generation, and analytics, allowing creators to optimize their content, discover new trends, and analyze their performance.

### 🚀 Core Differentiators

While our primary competitor (VidIq) focuses only on YouTube, StreamTitle.AI is being built for the modern, multi-platform creator.

1.  **Multi-Platform Support:** All AI tools are being designed from the ground up to support **YouTube, Twitch, and Kick**, allowing creators to manage their entire content strategy from one dashboard.
2.  **Predictive & Niche Analytics:** By integrating a universal game database (V4 goal) instead of just Steam, our AI can track pre-release hype, find low-competition indie games, and identify cross-platform content gaps.
3.  **True AI Personalization:** The "Creator Profile" system ensures every AI-generated title, description, and idea is perfectly matched to the user's unique brand, tone, and voice.
4.  **Automated Growth Loop:** Our V4 roadmap includes a self-learning AI that fine-tunes itself on each creator's *actual channel performance* (CTR, retention) to provide suggestions that are proven to work for *their* specific audience.

-----

## 🧩 Tech Stack Summary

| Component | Technology |
| :--- | :--- |
| **Frontend** | Next.js (App Router) + React 19, Tailwind CSS, Axios, Recharts |
| **Backend** | Go (standard library web server), one program that also serves the website |
| **AI Engine** | OpenRouter, models set with `AI_MODELS` |
| **Database** | PostgreSQL 16 |
| **Authentication** | Email and password (Argon2id) or Google, session cookies |
| **External APIs** | Google (YouTube Data, YouTube Analytics), Twitch, Steam, Modrinth, CurseForge |
| **Payments** | Stripe subscriptions |
| **Security** | AES-256-GCM token encryption, HttpOnly cookies, content security policy |
| **Hosting** | Docker Compose or Podman, optional Caddy for HTTPS |

-----

## 🏗️ Architecture

```plaintext
browser ── HTTPS ── Caddy ── app (Go: website + /api/v1) ── PostgreSQL ── nightly backup
                              └── OpenRouter, YouTube, Twitch, Stripe, mail
```

### Signing in

1.  New accounts confirm their email address with a mailed link. Google accounts are confirmed by Google.
2.  A session is a random value in an `HttpOnly`, `SameSite=Lax` cookie, valid for 30 days. The database stores only its hash.
3.  Changes sent from other websites are refused. Login attempts are limited per visitor and per account.
4.  Resetting the password or "Sign out on all devices" ends every session.

-----

## 🗺️ Feature Roadmap

### ✅ V1: Core Foundation (MVP)

  * [x] **Core Tech Stack:**
      * [x] Frontend: React + Vite
      * [x] Backend: Node.js + Express
      * [x] AI Engine: Google Gemini 2.5 Flash
  * [x] **User Authentication:**
      * [x] Firebase Email/Password & Google Sign-In
      * [x] Protected routes and auth state management
  * [x] **Core AI Generator:**
      * [x] Main generator page
      * [x] Backend AI prompt (`systemPrompt`) to generate title, description, tags, and thumbnail recipe
      * [x] Basic game database integration (Steam, Modrinth)
      * [x] Basic user preferences (language, description length)
  * [x] **History:**
      * [x] Save all generations to Firestore per-user
      * [x] History page to view, reload, and clear past generations

-----

### ✅ V2: Secure Integration & Personalization

  * [x] **Secure Backend API:**
      * [x] "Two-Token" auth system: Firebase ID Token is exchanged for a custom API JWT
      * [x] All backend API routes are protected by `verifyApiToken` middleware
  * [x] **YouTube Channel Integration:**
      * [x] Google OAuth 2.0 flow to connect a user's YouTube channel
      * [x] Secure, server-side encryption (AES-256) of YouTube refresh tokens
      * [x] Backend utility to create an authenticated YouTube client for any user
  * [x] **Creator Profiles (V1):**
      * [x] Settings page for users to define their brand: `tone`, `voiceGuidelines`, `bannedWords`, `defaultCTAs`, `logoUrl`
      * [x] Backend API to save/load this profile from Firestore
      * [x] AI prompt now dynamically includes the `creatorProfile` for personalized, on-brand results

-----

### ✅ V3: The Dashboard (VidIq Competitor)

  * [x] **New Dashboard UI:**
      * [x] New persistent sidebar layout to house all tools
      * [x] New `HomePage.jsx` with "Quick Actions"
  * [x] **Live YouTube Analytics:**
      * [x] `HomePage.jsx` widget showing live 30-day Views & Net Subscribers
      * [x] Backend endpoint for total 30-day analytics (`/api/v1/youtube/analytics`)
  * [x] **Optimize Suite:**
      * [x] `OptimizePage.jsx` to fetch and display a user's recent videos
      * [x] `OptimizeModal.jsx` for AI-powered suggestions (new title, description, tags) on existing videos
      * [x] New AI backend endpoint (`/api/v1/ai/optimize`) and prompt (`optimizePrompt`) for this feature
  * [x] **Discover Suite:**
      * [x] Main `DiscoverPage.jsx` tabbed interface
      * [x] `OutliersTab.jsx`: AI ideas for non-obvious videos
      * [x] `KeywordsTab.jsx`: AI analysis for topic SEO, search intent, and related keywords
      * [x] `CompetitorsTab.jsx`: AI analysis of competitors to find "content gaps"
      * [x] `SubscribersTab.jsx`: Recharts graph of 30-day net subscriber growth (from `/api/v1/youtube/analytics/growth`)
  * [x] **Multi-Platform & Profile Management:**
      * [x] Upgraded `SettingsPage.jsx` to support *multiple* Creator Profiles (Create, Read, Update, Delete)
      * [x] `GeneratorPage.jsx` UI includes dropdown for **YouTube, Twitch, and Kick** (This is the strategic differentiator)
      * [x] **AI Coach (V1 - Chatbot):** Implement the conversational AI coach route

-----

### ✅ V3.5: Self-Hosting

  * [x] Go backend and PostgreSQL replace Node.js and Firebase
  * [x] Own accounts: email confirmation, password reset, Google sign-in, sign out on all devices
  * [x] One Compose file with HTTPS, backups and an app container without root rights

-----

### 🟡 V4: Strategic Differentiation (Multi-Platform & Predictive AI)

  * [ ] **4.1. Universal Data Integration:**
      * [ ] **Integrate Universal Game Database (IGDB/RAWG):** Replace the PC-only game logic with a master API to find *any* game (console, mobile, upcoming).
      * [ ] **Full Twitch/Kick Integration:** Build backend support for Twitch/Kick connections, analytics, and VOD processing.
  * [ ] **4.2. Predictive & Niche-Finding Tools (Leveraging 4.1):**
      * [ ] **Predictive "Hype Cycle" Tracker:** New dashboard module to analyze pre-release hype for upcoming games.
      * [ ] **Cross-Platform Trend Analysis:** A tool to find YouTube content gaps by analyzing what's popular on Twitch/Kick.
      * [ ] **"Indie & Nichefinder" AI:** An AI tool that uses the new game database to suggest low-competition "hidden gems" that match a user's Creator Profile.
      * [ ] **AI-Powered Content Calendar:** A tool that uses game/DLC release dates from the universal database to generate a long-term, strategic content schedule.
  * [ ] **4.3. Proactive & Generative AI:**
      * [ ] **"Auto-Profile" Creator:** An AI feature that scans a user's existing channel (titles, descriptions, transcripts) to automatically fill out their Creator Profile fields on the `SettingsPage.jsx`.
      * [ ] **Proactive "AI Coach" (V2):** Evolve the AI Coach from a chatbot to a *proactive alert system* on the `HomePage.jsx` that delivers analytics-driven and competitor-driven opportunities.
      * [ ] **True Generative AI Thumbnails:** Integrate an image generation model (Gemini 2.5) to produce ready-to-use thumbnails, automatically compositing the AI-generated title and the user's logo.
      * [ ] **"Twitch/Kick Smart Clipper":** A VOD-to-Shorts pipeline that auto-finds highlights in long streams and generates a unique, optimized title/description for each clip.
  * [ ] **4.4. AI Training "Growth Loop" (Gemini 2.5):**
      * [ ] **Implement Creator-Specific Fine-Tuning Loop:** Create an automated system to train a custom AI model for *each user* based on their channel's *actual* performance data.
      * [ ] **Step 1. Data Collection:** Periodically fetch all video performance metrics (CTR, Retention, Sub Gain) for a user's channel.
      * [ ] **Step 2. "Golden Dataset" Creation:** Automatically categorize videos into "Winners" (high-performing) and "Losers" (low-performing).
      * [ ] **Step 3. AI Training (Two Options):**
          * [ ] **Option A (Fine-Tuning):** Use the Gemini 2.5 fine-tuning API to create a custom, personalized model (e.g., `gemini-2.5-flash-user-[UID]`) for each user.
          * [ ] **Option B (Dynamic Prompting):** Dynamically inject the user's top "Winner" and "Loser" examples into the `systemPrompt` at request time.
  * [ ] **4.5. Platform Expansion:**
      * [ ] **Chrome Extension (V1):** Begin development of the Chrome Extension for in-platform optimization.

-----

## 🛠️ Self-hosting

### 1\. Install

You need a machine with Docker (or Podman) and Compose, and a domain that points to it.

```sh
cp .env.example .env      # then fill it in, each value is explained in the file
mkdir -p backups
docker compose --profile https up -d --build
```

This starts the app, PostgreSQL, the backup and Caddy, which gets the HTTPS certificate by itself. If the machine already has a web server, leave out `--profile https` and forward the domain to `127.0.0.1:3001`. That server must set `X-Forwarded-For`.

Features whose keys are missing answer "not configured". Without mail settings, confirmation and reset links are only written to the log (`docker compose logs app`): fine for a first try, not for real users.

**Stripe:** create a monthly price and put its id in `STRIPE_PRICE_ID`. Add a webhook to `https://your-domain/api/v1/stripe/webhook` with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`, and put its signing secret in `STRIPE_WEBHOOK_SECRET`.

### 2\. Update

```sh
git pull && docker compose build --pull && docker compose up -d
```

### 3\. Backup and restore

`backups/` gets a new file every 24 hours and keeps two weeks. Copy it to another machine, together with `.env`: without `TOKEN_ENCRYPTION_KEY` the YouTube and Twitch connections in it are unreadable. To restore, which **replaces the current data**:

```sh
docker compose stop app
docker compose exec -T db pg_restore -U streamtitle -d streamtitle --clean --if-exists < backups/FILE.dump
docker compose start app
```

### 4\. Development

You need Go 1.26.12+, Node.js 22+ and a PostgreSQL, for example:

```sh
docker run -d --name st-dev -e POSTGRES_PASSWORD=dev -p 127.0.0.1:5432:5432 postgres:16-alpine

cd backend
export DATABASE_URL='postgres://postgres:dev@127.0.0.1:5432/postgres?sslmode=disable'
export TOKEN_ENCRYPTION_KEY=$(openssl rand -hex 32) CLIENT_URL=http://localhost:3000
go run .

cd frontend
npm ci
npm run dev               # http://localhost:3000, forwards /api to the Go server on port 3001
```

### 5\. Tests

```sh
cd backend && TEST_DATABASE_URL="$DATABASE_URL" go test ./...    # fills the database with test data
cd frontend && npm run typecheck && npm run lint && npm run build
```

The backend tests use a real PostgreSQL and fakes for everything else, so they call no live service.

-----

## 📡 API Endpoints Overview

All routes are prefixed with `/api/v1` and need a session cookie, except signing in and the Stripe webhook.

| Method | Endpoint | Description | File |
| :--- | :--- | :--- | :--- |
| **POST** | `/auth/register`, `/auth/verify` | Create an account and confirm its address. | `auth.go` |
| **POST** | `/auth/login`, `/auth/logout`, `/auth/logout-all` | Start and end sessions. | `auth.go` |
| **POST** | `/auth/forgot`, `/auth/reset` | Reset the password by mail. | `auth.go` |
| **GET** | `/auth/google` | Sign in with Google. | `auth.go` |
| **GET** | `/auth/me` | Who is signed in. | `auth.go` |
| **POST** | `/auth/connect/:platform/start` | Get the consent page address for `youtube` or `twitch`. | `connections.go` |
| **POST** | `/auth/connect/:platform` | Finish the connection with the `code` and `state` that came back. | `connections.go` |
| **DELETE** | `/auth/connect/:platform` | Disconnect the account and withdraw its permission. | `connections.go` |
| **GET** | `/youtube/connections` | Get the connection status for YouTube, Twitch, etc. | `connections.go` |
| **GET** | `/youtube/analytics` | Fetch 30-day total analytics for the connected channel. | `connections.go` |
| **GET** | `/youtube/analytics/growth` | Fetch 30-day *daily* subscriber growth for charts. | `connections.go` |
| **GET** | `/youtube/videos` | Get a list of the user's most recent 25 videos. | `connections.go` |
| **GET** | `/profile` | Get all Creator Profiles for the user. | `plan.go` |
| **POST** | `/profile` | Create a new, blank Creator Profile. | `plan.go` |
| **PUT** | `/profile/:id` | Update a specific Creator Profile. | `plan.go` |
| **DELETE** | `/profile/:id` | Delete a specific Creator Profile. | `plan.go` |
| **GET** | `/history` | The user's last 200 generations, saved by `/generate`. | `plan.go` |
| **DELETE** | `/history` | Delete all of them. | `plan.go` |
| **GET** | `/twitch/analytics` | Followers and live status of the connected Twitch channel. | `connections.go` |
| **GET** | `/stripe/plan` | The user's plan and today's usage. | `plan.go` |
| **POST** | `/stripe/create-checkout-session` | Start a Pro subscription. | `stripe.go` |
| **POST** | `/stripe/bypass` | Redeem the beta access code. | `stripe.go` |
| **POST** | `/stripe/webhook` | Called by Stripe, checked by signature instead of a session. | `stripe.go` |
| **POST** | `/feedback` | Mail a message to the owner. | `mail.go` |
| **POST** | `/generate` | **Core AI:** Generate content for a new game. | `ai.go` |
| **POST** | `/ai/optimize` | **Optimize AI:** Get suggestions for an existing video. | `ai.go` |
| **POST** | `/ai/discover/outliers` | **Discover AI:** Get "outlier" video ideas for a topic. | `ai.go` |
| **POST** | `/ai/discover/keywords` | **Discover AI:** Get SEO keywords and intent for a topic. | `ai.go` |
| **POST** | `/ai/discover/competitor` | **Discover AI:** Find content gaps for a competitor (Pro). | `ai.go` |
| **POST** | `/ai/coach` | Conversational AI mentor (Pro). | `ai.go` |
| **GET** | `/ai/models` | The AI models users can choose. | `ai.go` |
| **GET** | `/ai/daily-idea` | One video idea per day, shared by all users. | `ai.go` |

**Free plan:** 5 AI generations per day (generate, optimize, outliers and keywords count together, reset at midnight UTC) and 1 creator profile. **Pro:** no daily limit, any number of profiles, AI Coach and competitor analysis.

-----

## 🗄️ Data

The tables are described in [`backend/schema.sql`](backend/schema.sql), which runs at every start.

-----

## 🤝 Contribution Guidelines

1.  **Branch Naming:**
    `feature/<module_name>` or `fix/<bug_name>`
2.  **Commit Format:**
    `feat(dashboard): added stats widget`
    `fix(auth): token refresh issue`
3.  **Code Reviews:**
    PRs must be reviewed by one lead dev before merging.
4.  **Environment:**
    Copy `.env.example` to `.env`, never commit it. Commit `package-lock.json` and `go.sum` changes.
5.  **Testing:**
    Run the backend and frontend tests above before PR submission.

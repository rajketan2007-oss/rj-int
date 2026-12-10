# RJ International Travels — Frontend

Frontend website and internal lead-creation interface for **RJ International Travels** (IATA-accredited, Canada-based travel agency).

## Setup & Scripts

```bash
cp .env.example .env   # then edit if needed
npm install
npm run dev
```

To build static production files into `dist/`:

```bash
npm run build
```

## Environment

| Variable | What it is |
|---|---|
| `VITE_API_BASE_URL` | CRM API base URL, e.g. `https://crm.rjit.ca` |
| `VITE_TURNSTILE_SITE_KEY` | Cloudflare Turnstile **site** key (public). Empty = captcha off |

Vite builds these into the public JavaScript, so they are read at **build** time and must never hold secrets. The Turnstile **secret** key lives only in the CRM backend.

## Deploying (Coolify)

Use the **Nixpacks** build pack with **Is it a static site?** ticked, publish directory `/dist`, and **Is it a SPA?** ticked so routes like `/enquiry` load directly. Add both variables above with **Build Variable** ticked. Changing a variable needs a redeploy.

## Routes

- `/` — Public landing page (`Home`) with hero, floating quote request form, services, clickable destinations, trust overview, contact details, and footer.
- `/enquiry` — Standalone **enquiry** form (`Agent Portal` link in the footer; `/create-lead` redirects here) with the fields of the CRM's `POST /api/v1/public/enquiries` route, searchable country-code phone input, and `localStorage` draft persistence.

## Editing Static Content

All copy, phone numbers, email addresses, office locations, service descriptions, destination cards, image paths/URLs, and form select options live in:

- `src/data/content.js`

Hero carousel images are stored locally under `public/images/hero/` and configured via `SITE_CONTENT.hero.backgroundImages` and `SITE_CONTENT.hero.carouselIntervalMs` (`1600` ms) in `src/data/content.js`. Update `SITE_CONTENT` to change text, links, or images without touching component code.

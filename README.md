# Friedmans print-ordering portal

The ordering website for the Friedmans restaurant group. Restaurant staff sign
in, order print (menus, flyers, posters, banners, labels) from an agreed price
list, and follow each order. Every order becomes jobs on Shulman's production
board; status, tracking and the invoice come back here automatically.

```
Restaurant browser ──▶ this site (Netlify) ──/api/portal/*──▶ Shulman backend ──▶ production board
```

This site holds no data and no prices. People, locations, products, prices and
orders all live in the Shulman backend (`lib/portal.mjs` in
`etjnyc/shulman-backend`), so the same backend can serve other restaurant
groups, each with its own copy of this site.

## Run and build

```bash
npm install
```

```bash
npm run build
```

```bash
npm test
```

`npm run dev` shows the pages, but sign-in needs a backend (see below).

## Netlify settings

- Build command `npm run build`, publish directory `dist` (both in `netlify.toml`).
- Environment variable **`PORTAL_BACKEND_ORIGIN`**: the Shulman backend's
  address, for example `https://shulman-staging.eddie-9ec.workers.dev` for the
  test system. Without it the portal says it is not connected.
- The site's own address must be listed in the group's settings on the backend
  (its `origins`), or sign-in is refused.

## What is where

| File | What it does |
| --- | --- |
| `src/Portal.tsx` | The whole portal: sign-in, ordering, my orders, account |
| `src/api.ts` | Calls to the backend, and the price rule shown in the cart |
| `src/components/ui.tsx` | Buttons, cards, tabs and other building blocks |
| `netlify/functions/portal-proxy.mjs` | Forwards `/api/portal/*` to the backend |

People, locations and the price list are managed by Shulman administrators on
the Shulman site under **Customer portals**.

## Not built yet

- Emails (order received, proof ready, ready or shipped). The portal shows
  these on screen; sending email needs a mail service on the Shulman backend.

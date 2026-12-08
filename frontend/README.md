# Support Ticketing Frontend

React (Vite) + Tailwind CSS v4 client for the support ticketing API in `../backend`.

```bash
cd frontend
npm install
cp .env.example .env      # VITE_API_URL=http://localhost:4000
npm run dev               # http://localhost:5173
npm run build             # production build in dist/
```

Start the backend first (`cd ../backend && npm run seed && npm run dev`). The login page has one-click
buttons for the seeded supervisor and three agents (password `Password123!`).

| Route | Page |
|---|---|
| `/login` | Sign in, demo account buttons |
| `/` | Dashboard: summary cards, tickets by status and agent, resolved per week |
| `/tickets` | Queue: search, filters, sort, paging, create, bulk close/reassign, CSV export |
| `/tickets/:id` | Ticket: edit, status changes, simulated customer reply, SLA, assignment, collaborators, replies, timeline |
| `/alerts` | SLA alerts with acknowledge |

Filters on the queue live in the URL, so a filtered view can be bookmarked or shared. The server enforces
every permission and lifecycle rule; the UI shows its reason whenever it refuses something.

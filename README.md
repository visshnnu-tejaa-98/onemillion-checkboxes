# 1 Million Checkboxes

A real-time, multiplayer checkbox grid inspired by the viral "One Million Checkboxes" experiment. Anyone who opens the page sees the same grid — toggle a box, and every connected client sees it flip instantly. State is persisted in Redis and broadcast across server instances via Redis Pub/Sub, so the app can scale horizontally behind a load balancer.

## Features

- **Real-time sync** — checkbox toggles propagate to every connected client over WebSockets (Socket.IO).
- **Horizontally scalable** — Redis Pub/Sub fans out updates between Node processes, so you can run multiple server instances.
- **Persistent state** — the grid lives in a Redis key (`checkbox:db`), so the state survives server restarts.
- **Per-socket rate limiting** — each socket is limited to one toggle per second to prevent spam.
- **Optimistic UI rollback** — if the server rejects a click (e.g. rate-limited), the client snaps back to the last known good state and shows a toast.
- **Zero build step on the frontend** — vanilla HTML/JS served as a static file, styled with [SnapCSS](https://www.npmjs.com/package/@visshnnu-tejaa/snapcss) via CDN.

## Tech stack

| Layer           | Choice                                                                     |
| --------------- | -------------------------------------------------------------------------- |
| Runtime         | Node.js (ES modules)                                                       |
| HTTP server     | [Express 5](https://expressjs.com/)                                        |
| Realtime        | [Socket.IO 4](https://socket.io/)                                          |
| State + Pub/Sub | [Redis](https://redis.io/) via [ioredis](https://github.com/redis/ioredis) |
| Styling         | [SnapCSS](https://www.npmjs.com/package/@visshnnu-tejaa/snapcss) (CDN)     |
| Dev loop        | `node --watch`                                                             |

## Project structure

```
onemillion-checkboxes/
├── index.js                # Express + Socket.IO bootstrap, wires up handlers
├── src/
│   ├── redis-config.js     # ioredis clients: shared, publisher, subscriber
│   └── utils.js            # Event names, Redis keys, rate limiting, toggle logic
├── public/
│   └── index.html          # Single-page client (markup, styles, socket logic)
├── package.json
└── .env                    # PORT (and optional REDIS_URL)
```

## Prerequisites

- **Node.js 20+** (uses the built-in `node --watch` flag and ES modules)
- **Redis** running locally on `localhost:6359`, or a remote instance reachable via `REDIS_URL`

> Note the non-default port: `src/redis-config.js` connects to `localhost:6359`, **not** the Redis default of `6379`. Either run Redis on `6359` or set `REDIS_URL`.

## Getting started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Start Redis** (one option: Docker)

   ```bash
   docker run -d --name omc-redis -p 6359:6379 redis:7-alpine
   ```

3. **Configure environment** — `.env` at the repo root:

   ```env
   PORT=9000
   # Optional: overrides the default localhost:6359 connection
   # REDIS_URL=redis://localhost:6379
   ```

4. **Run the dev server**

   ```bash
   npm run dev
   ```

5. **Open the app** at [http://localhost:9000](http://localhost:9000). Open a second browser/tab and watch the boxes sync.

## How it works

### Client → server

1. The client connects via Socket.IO. On `connection`, the server reads `checkbox:db` from Redis and emits the full array of checked indexes as `db:data`.
2. When the user clicks a checkbox, the client emits `user:click` with the checkbox index, then locks the UI for 1s to mirror server-side rate limiting.

### Server processing

1. `isRateLimited(socketId)` checks `rate-limiting:<socketId>` in Redis. If the user clicked within the last `RATE_LIMIT_TIME` (1s), the server emits `click:error` back to that socket and stops.
2. Otherwise it reads the current array from `checkbox:db`, toggles the index via `toggleCheckboxState`, and writes it back.
3. The updated array is published to the `internal-server:checkbox:change` Redis channel.

### Fan-out

- Every server instance subscribes to `internal-server:checkbox:change`. When a message arrives, `syncRedisUpdatesToSockets` broadcasts the new state to every locally-connected socket as `db:data`. This is how horizontal scaling works — any instance can write, all instances receive.

### Client rendering

- On `db:data`, the client re-renders the grid from the authoritative array and recomputes the "Checked / Total / Progress" stats.
- On `click:error`, the client re-renders from `lastKnownData` (undoing the optimistic state) and surfaces a toast.

## Socket.IO event reference

| Direction       | Event                             | Payload                      | Purpose                             |
| --------------- | --------------------------------- | ---------------------------- | ----------------------------------- |
| Client → Server | `user:click`                      | `{ id: number }`             | Request to toggle a checkbox        |
| Server → Client | `db:data`                         | `number[]` (checked indexes) | Full authoritative grid state       |
| Server → Client | `click:error`                     | `{ error: string }`          | Toggle rejected (e.g. rate-limited) |
| Redis Pub/Sub   | `internal-server:checkbox:change` | JSON-stringified `number[]`  | Cross-instance broadcast            |

## Redis key reference

| Key                        | Type   | Purpose                                   |
| -------------------------- | ------ | ----------------------------------------- |
| `checkbox:db`              | string | JSON array of currently-checked indexes   |
| `rate-limiting:<socketId>` | string | Timestamp (ms) of the socket's last click |

## Configuration

| Variable    | Default   | Description                                                   |
| ----------- | --------- | ------------------------------------------------------------- |
| `PORT`      | `9000`    | HTTP port for Express + Socket.IO                             |
| `REDIS_URL` | _(unset)_ | If set, used directly; otherwise connects to `localhost:6359` |

Tunable in code:

- `RATE_LIMIT_TIME` in `src/utils.js` (default `1000` ms)
- `TOTAL` in `public/index.html` (default `1000` — the rendered grid size)

## Scripts

| Script        | Action                                               |
| ------------- | ---------------------------------------------------- |
| `npm run dev` | Starts the server with `node --watch` (auto-restart) |

## Scaling notes

The architecture is already shaped for multiple instances — three ioredis clients (shared, publisher, subscriber) and a dedicated Pub/Sub channel let you put any number of Node processes behind a sticky-session load balancer. A few things you'll want to revisit before going wide:

- **Storage model** — a single JSON string in `checkbox:db` is fine for 1,000 boxes; it doesn't scale to a million. Consider a Redis bitmap (`SETBIT`/`GETBIT`) or a chunked representation.
- **Wire format** — sending the full array on every change is O(N) per update. With a bitmap you'd diff and broadcast only changed bits.
- **Rate limiting** — the current scheme is per-socket. For abusive clients, layer in IP-based limits or a token bucket.

## License

ISC — see `package.json`.

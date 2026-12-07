# group-travel-planner

Collaborative group trip planner: participants propose activities, vote in organizer-run polls, and approved plans land on a shared itinerary automatically. NYU CS-GY 6063, Team 10.

## Project information

- **Project:** Group Travel Planner
- **Group:** Team 10
- **Course:** Software Engineering I (CS-GY 6063)
- **Section:** I2
- **Semester:** Fall 2026
- **Instructor:** Dr. Raz Saremi
- **Repository:** <https://github.com/SisvanthkumarS/group-travel-planner>
- **Deployment:** <https://group-travel-planner.cloud/>
- **Releases:** [GitHub Releases](https://github.com/SisvanthkumarS/group-travel-planner/releases)

### Team members

| Full name                  | GitHub username |
| -------------------------- | --------------- |
| Ken Chen                   | KC13579         |
| Hubert Chang               | hubertchang417  |
| Ruixin Xu                  | xrx1            |
| Ningyuan Huang             | LogicDX342      |
| Sisvanthkumar Sathivadivel | SisvanthkumarS  |

### AI-use disclosure

AI tools, including ChatGPT/Codex, were used to assist with development,
debugging, and drafting and reviewing project documentation. The team is
responsible for reviewing and verifying the submitted implementation and
its documentation.

## Product features

The React frontend includes registration and sign-in, trip lists and creation,
invitations, activity proposals, voting, and the shared itinerary. It uses the
backend's HttpOnly JWT cookie, sends credentials and the required CSRF header,
and synchronizes sign-out across tabs. See the integration gaps below before
testing the complete flow.

The FastAPI backend supports:

- Registration with a minimum password length of eight characters, email/username
  login, and logout.
- SMTP email sending (including Hostinger) and an opt-in test notification to the
  signed-in user.
- Persistent in-app notifications, independent in-app/email preferences, and a
  durable email queue for invitation, voting, itinerary, and trip updates.
- Trip creation with an organizer membership, member-only trip details, listing,
  organizer-only partial updates (US-18), and organizer-only deletion.
- Invitations to registered users, acceptance/decline, and an eight-participant
  limit including the organizer. Invitation responses include trip details and
  the inviter's username.
- Activity proposals with description, estimated cost, and timezone-aware times;
  a maximum of 100 proposals per trip; and author-only withdrawal while pending
  or open before the poll deadline.
- Organizer-opened polls that snapshot eligible voters, including the organizer
  and proposal author. Each eligible participant can cast or update one YES/NO vote.
- Automatic deadline processing: more YES than NO approves, more NO or zero votes
  rejects, and equal nonzero counts require an organizer tie decision. There is
  no public poll-closing endpoint.
- Curated attractions with coordinates and introductions, loaded from a data
  file, with map marker queries by visible area and proposals started from an
  attraction.
- Automatic addition of approved activities to the itinerary exactly once,
  chronological retrieval, and organizer-only cancellation. Canceled proposals
  retain their poll outcome, vote history, and any tie decision.
- Shared trip chat with AI-assisted answers and proposal or itinerary drafts.
  Accepted drafts become pending proposals and follow the ordinary voting process.
- Destination suggestions, geocoding, place search, and itinerary maps with
  numbered stops and daily map connections.
- Calendar export of approved itinerary activities in iCalendar (`.ics`) format.
- Editing pending proposals before polls open, and leaving a trip or removing
  members subject to authorization rules.

Request and response contracts are in [docs/openapi.yaml](docs/openapi.yaml);
implementation details are in [docs/architecture.md](docs/architecture.md).

## Quick start (Docker only)

This is the recommended setup for grading from a clean clone. Install Git and
Docker with Docker Compose v2 (with `include` support), and make sure Docker is
running. Node.js, pnpm, uv, and Python do not need to be installed on the host
for this container-based setup. With the supplied Docker settings, host ports
3000, 8000, 5432, and 6379 must be available.
The PostgreSQL/PostGIS service uses a Linux AMD64 image; non-AMD64 hosts may
require Docker's AMD64 emulation support.

### 1. Clone the repository

```sh
git clone https://github.com/SisvanthkumarS/group-travel-planner.git
cd group-travel-planner
```

For final grading, check out the final release tag listed on the
[Releases page](https://github.com/SisvanthkumarS/group-travel-planner/releases)
before proceeding.

### 2. Configure Docker Compose

From the repository root, copy the Docker environment template if you do not already have `docker/.env`:

```sh
cp docker/.env.example docker/.env
```

In Windows PowerShell, use `Copy-Item docker/.env.example docker/.env`.
For this localhost setup, set the following values in `docker/.env`:

```dotenv
POSTGRES_PORT=5432
VITE_API_URL=https://localhost:8000/api/v1
```

The frontend uses this API URL in the browser. The Compose backend allows
`https://localhost:3000` as the frontend origin. Keep credentials in the ignored
environment file. The core trip and voting workflows can run without SMTP or AI credentials.

### 3. Start the HTTPS application

```sh
docker compose --env-file docker/.env -f docker/compose.production.yml up -d
docker compose --env-file docker/.env -f docker/compose.production.yml ps -a
```

[Production Compose](docker/compose.production.yml) uses published frontend and backend
images and includes the [database and Redis services](docker/compose.base.yml).
The one-shot `localhost-tls` service generates a self-signed localhost certificate in
`docker/certs/`. An exit code of 0 for that service is expected. The backend runs
migrations and imports curated attractions before serving the API.

| Service            | Address from the Docker host               | Address inside the Compose network |
| ------------------ | ------------------------------------------ | ---------------------------------- |
| Frontend           | <https://localhost:3000>                   | `frontend:3000` (HTTPS)            |
| FastAPI            | <https://localhost:8000/docs> (Swagger UI) | `backend:8000` (HTTPS)             |
| PostgreSQL/PostGIS | `localhost:5432`                           | `postgres:5432` (PostgreSQL)       |
| Redis              | `localhost:6379`                           | `redis:6379` (Redis)               |

Keep `POSTGRES_PORT=5432` for this stack. The base file publishes
`${POSTGRES_PORT:-5432}:5432`, but the production backend also uses
`POSTGRES_PORT` to connect to the database inside the network.

### 4. Open the application

Open <https://localhost:8000/docs> and <https://localhost:3000> in the browser.
For this local self-signed certificate, you may need to acknowledge the browser
warning on both origins before sign-in works. Register a traveler account to try
the app. This Compose file sets `APP_ENV=production`, so startup skips the
development demo accounts.

If the API is still starting or sign-in fails, check the container logs:

```sh
docker compose --env-file docker/.env -f docker/compose.production.yml logs --tail=100 localhost-tls backend frontend
```

### 5. Stop the application

```sh
docker compose --env-file docker/.env -f docker/compose.production.yml down
```

The database and Redis volumes persist unless explicitly removed.

## Setup

Install Node.js 26+, [pnpm](https://pnpm.io/installation), and
[uv](https://docs.astral.sh/uv/getting-started/installation/) 0.13.5 or later.
The repository pins pnpm 12.15.0 in `package.json`; Corepack can select this version.
uv installs Python 3.15 when needed. Docker Compose v2 with support for `include`
is needed for the container setup.

```sh
pnpm install --frozen-lockfile
uv sync --project backend --python 3.15 --frozen
cp .env.example .env
cp docker/.env.example docker/.env
```

On PowerShell, use `Copy-Item .env.example .env`. Keep existing local environment
values if you already have `.env`. Use the explicit Compose commands in the Docker quick start for the HTTPS stack.
`pnpm install --frozen-lockfile` installs Husky hooks.
Ensure `uv` and Node are on PATH in the terminal or Git client used for commits.

## Redis and refresh sessions

Login sets an `access_token` JWT and an opaque HttpOnly `refresh_token` cookie.
Redis stores only a hash of the refresh credential. Protected endpoints renew
cookies automatically when access expires or is within 60 seconds of expiry;
`POST /api/v1/auth/refresh` also supports explicit renewal. Defaults are a 30-minute
access token, 7-day sliding idle timeout, and 30-day absolute session deadline.
Logout clears both cookies and deletes the current refresh session. A copied
access JWT remains valid until expiry; it is not blacklisted. An existing user
must log in once after upgrading to obtain both new cookies.

The Docker backend connects to `redis:6379` using `REDIS_PASSWORD` from
`docker/.env`. Host processes use `REDIS_URL` from the root `.env`. To start
only Redis for host development:

```sh
docker compose --env-file docker/.env -f docker/compose.base.yml up -d redis
```

## Environment

`.env.example` documents all variables; `.env` is ignored by Git. The supplied
values are disposable local defaults, not deployment credentials.

| Variable                                                             | Purpose                                                                        |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `APP_NAME`, `APP_ENV`                                                | API title and application environment                                          |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | Local database configuration and published port                                |
| `DATABASE_URL`                                                       | SQLAlchemy/psycopg connection URL for host processes                           |
| `JWT_SECRET`, `JWT_ALGORITHM`, `JWT_ACCESS_TOKEN_EXPIRE_MINUTES`     | JWT signing key, permitted algorithm, and access-token lifetime                |
| `JWT_COOKIE_NAME`, `JWT_COOKIE_SECURE`                               | Cookie name and HTTPS-only flag; enable Secure for HTTPS deployments           |
| `CORS_ORIGINS`                                                       | JSON array of explicit trusted browser origins for CORS and CSRF               |
| `POLL_SCHEDULER_ENABLED`                                             | Enable automatic poll closure; defaults to `true`                              |
| `POLL_SCHEDULER_INTERVAL_SECONDS`                                    | Deadline scan interval; defaults to `5` seconds                                |
| `VITE_API_URL`                                                       | Public frontend API base URL, `https://localhost:8000/api/v1` for Docker HTTPS |

Additional settings: `REDIS_URL`, `REDIS_KEY_PREFIX`,
`REDIS_TIMEOUT_SECONDS`, `JWT_REFRESH_COOKIE_NAME`, `JWT_REFRESH_TOKEN_EXPIRE_DAYS`,
`JWT_SESSION_MAX_DAYS`, and `JWT_REFRESH_WINDOW_SECONDS`. See `.env.example`.

The frontend entrypoint writes `VITE_API_URL` to `dist/runtime-config.js` when
the container starts. After editing the URL in `docker/.env`, apply it with:

```sh
docker compose --env-file docker/.env -f docker/compose.production.yml up -d --force-recreate frontend
```

Use a browser-reachable HTTPS API URL including `/api/v1`. For a public deployment,
configure a certificate for the public hostname and set the backend's
`CORS_ORIGINS` to the actual frontend origin. Keep secrets out of `VITE_*` values.

## Development

Cookie-authenticated API requests use custom-header CSRF protection. Every request
except `GET`, `HEAD`, and `OPTIONS` must send `X-CSRF-Protection: 1`, including
registration, login, and logout; missing or incorrect headers return `403` before
the handler runs. Browser requests with an `Origin` must match `CORS_ORIGINS`
exactly. List only trusted frontend origins (including a same-origin deployment's
origin); wildcard and `null` origins are rejected. The header forces cross-origin
browser requests through CORS preflight and is not a secret token.

The shared frontend `apiRequest(path, options?)` sends cookies and adds the
header automatically for mutations. For example:

```ts
await apiRequest('/auth/logout', { method: 'POST', auth: false });
```

CLI clients must also send the header. Safe requests and CORS preflights do not
need it. The HttpOnly session cookie retains its `SameSite=Lax` protection.

### Run the development servers on the host

For hot reload, start the database services in Docker and run FastAPI and Vite on
the host. Use the root `.env.example` for host settings and match its database
and Redis credentials to `docker/.env`.

```sh
docker compose --env-file docker/.env -f docker/compose.base.yml up -d
pnpm run db:migrate
```

Run `pnpm run dev:backend` and `pnpm run dev:frontend` in separate terminals.
The host development servers use HTTP: Vite at <http://localhost:5173> and
FastAPI at <http://localhost:8000/docs>. For the Docker HTTPS setup, use the
[Docker quick start](#quick-start-docker-only).

The development demo seed provides the teacher account `demo.traveler` and
companion accounts `maya.chen`, `leo.martin`, and `nina.patel`, all with
the disposable password `TravelDemo2026!`. To load the demo for host development,
run the following from the repository root against a migrated development
database with `APP_ENV=development`:

```sh
uv run --project backend python backend/scripts/seed_attractions.py
uv run --project backend python backend/scripts/seed_demo_data.py
```

The teacher organizes **New York City Getaway** and is a member of **Montreal
Food and Arts Weekend**, organized by Maya.

The API imports and serves documentation without a database connection, but
authenticated features and the enabled deadline scheduler require a migrated
PostgreSQL database. An error such as `relation "proposals" does not exist`
means migrations must be applied to the database in `DATABASE_URL`.

## Email notifications

Apply migration `0008` before running the updated backend. In-app notifications
default to on; each user must opt in to automatic email through notification
preferences. The operator must also enable `EMAIL_ENABLED` and configure SMTP.
Business events persist notifications and queue email in the same transaction.
An internal worker handles retries and checks opt-outs before sending.

See the [notification API guide](docs/notifications.md), the short
[frontend handoff](docs/frontend-notifications.md), and the
[Hostinger/test email setup](docs/email-notifications.md). Notification UI is left
for the frontend implementation. The explicit `POST /notifications/test-email`
diagnostic requires `EMAIL_TEST_ENABLED` and bypasses channel preferences.

## Trip timezones and poll deadlines

`POST /api/v1/trips` requires an IANA timezone alongside its calendar dates:

```json
{
  "name": "New York weekend",
  "destination": "New York",
  "start_date": "2027-07-01",
  "end_date": "2027-07-03",
  "timezone": "America/New_York"
}
```

Trip create, list, and detail responses include `timezone`. Proposal `starts_at`
and `ends_at` require explicit offsets, such as `2027-07-03T21:00:00-04:00`.
The backend checks both dates in the trip's timezone, so a late evening on the
final day is valid even when its UTC date is the following day. The start must
be in the future, and the end must follow the start. Stored timestamps, deadline
checks, and itinerary ordering compare instants rather than local clock readings.

A poll deadline must be after now and before the proposed activity starts.
Votes stop at the deadline even if the scheduler has not processed the poll yet.
The scheduler scans every five seconds by default, recovers overdue polls after
restart, and retries failed scans. Trip row locks and unique itinerary records
prevent duplicate approvals across workers.

## Migrations

Revision `0002` creates `users`, `trips`, `trip_members`, and `invitations` from
the team's Database Setup document, including its constraints and indexes.
Revision `0003` adds `users.user_name`, also adopting an existing column created
manually. Existing names are preserved; missing names use the account email.
Revision `0004` requires unique usernames of 1–10 characters. Before upgrading an
existing database, correct duplicate, blank, or overlong usernames explicitly;
the migration does not rename accounts automatically. Username lookup is case-sensitive.
Revision `0005` expands the username limit to 30 characters, matching registration
and login validation. Downgrading to `0004` requires names longer than 10 characters
to be corrected first; the migration never truncates names.
Revision `0006` adds proposals, polls, eligible voter snapshots, current votes,
vote history, and itinerary items.
Revision `0007` adds trip timezones and assigns `America/New_York` to existing
trips, as agreed for legacy data. New API requests must provide a valid timezone;
legacy direct database inserts default to UTC. Review existing trips in other
timezones before relying on their local-date validation.
Revision `0008` adds notification history, independent per-user channel preferences
(in-app on, email off), and a durable SMTP outbox with retries and recoverable claims.
Register future models in `backend/app/models/__init__.py` so Alembic sees their metadata.
Use `travel_test` for development; keep the production database separate.
When reusing an existing Docker volume, create `travel_test` before switching
`POSTGRES_DB` and `DATABASE_URL`: changing `POSTGRES_DB` only initializes a database
on a new volume.

```sh
uv run --project backend alembic -c backend/alembic.ini revision --autogenerate -m "describe change"
pnpm run db:migrate
uv run --project backend alembic -c backend/alembic.ini downgrade -1
```

Review generated migrations before applying them. In Compose, run
`docker compose --env-file docker/.env -f docker/compose.production.yml exec backend alembic -c /opt/app/backend/alembic.ini upgrade head` to apply additional migrations.

## API documentation

- Docker HTTPS Swagger UI: <https://localhost:8000/docs>
- Docker HTTPS schema: <https://localhost:8000/api/v1/openapi.json>
- Checked-in schema: [docs/openapi.yaml](docs/openapi.yaml)

The router is mounted under `/api/v1` and exposes 26 operations:

| Area             | Operations (paths relative to `/api/v1`)                                                                                                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication   | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `POST /auth/refresh`                                                                                                                           |
| Notifications    | `GET /notifications`, `GET /notifications/unread-count`, `GET/PUT /notifications/preferences`, `PATCH /notifications/{notification_id}/read`, `POST /notifications/read-all`, `POST /notifications/test-email` |
| Trips            | `POST /trips`, `GET /trips`, `GET /trips/{trip_id}`, `DELETE /trips/{trip_id}`                                                                                                                                 |
| Invitations      | `POST /trips/{trip_id}/invitations`, `GET /invitations`, `PATCH /invitations`                                                                                                                                  |
| Proposals        | `POST /trips/{trip_id}/proposals`, `GET /trips/{trip_id}/proposals`, `POST /proposals/{proposal_id}/withdraw`                                                                                                  |
| Polls and voting | `POST /proposals/{proposal_id}/poll`, `PUT /polls/{poll_id}/vote`, `POST /polls/{poll_id}/resolve`                                                                                                             |
| Itinerary        | `GET /trips/{trip_id}/itinerary`, `DELETE /trips/{trip_id}/itinerary/{item_id}`                                                                                                                                |

Run
`pnpm run openapi` after changing API contracts, using the default `APP_NAME` when
exporting the shared schema. `pnpm run openapi:check` detects schema drift and runs
in CI. Run `pnpm run openapi:types` to regenerate frontend API types, then update
affected callers and run the frontend build. Swagger mutation requests must also
include `X-CSRF-Protection: 1`.

## Quality checks

```sh
pnpm run lint
pnpm run format
pnpm test
pnpm run build
```

Linting runs ESLint, Prettier, and Ruff lint/format checks. Tests use Vitest for the
API client, authentication, and frontend workflow helpers, plus pytest for backend
authentication, CSRF, authorization, validation, and workflow behavior. Tests live under
`tests/frontend` and `tests/backend`. Database integration tests are skipped unless
`TEST_DATABASE_URL` points to a migrated PostgreSQL test database. They check actual
constraints, transaction rollback, concurrent limits, poll outcomes, history,
and local-date validation. Fixtures roll back or remove their test records. For example, after
running migrations with the host `DATABASE_URL` exported:

```sh
TEST_DATABASE_URL="$DATABASE_URL" uv run --project backend pytest -c backend/pyproject.toml tests/backend
```

PowerShell equivalent:

```powershell
$env:TEST_DATABASE_URL = $env:DATABASE_URL
uv run --project backend pytest -c backend/pyproject.toml tests/backend
```

These examples assume `DATABASE_URL` has been exported in the shell and points to
a migrated test database. A value present only in `.env` is not a shell variable.

The [Husky](https://typicode.github.io/husky/get-started.html) pre-commit hook runs
lint-staged: ESLint and Prettier for staged frontend code, Prettier for frontend
assets, and Ruff lint/format checks for staged Python. It then runs the full
frontend build, including TypeScript checks, followed by `pnpm test` for frontend
tests, backend tests, and OpenAPI consistency before allowing the commit.
Python formatting failures can be fixed with `pnpm run format`, then restaged.
CI checks lint, tests, OpenAPI
consistency, the frontend build, PostgreSQL constraints, model/migration consistency,
and migration upgrade/downgrade on PostgreSQL.
CI runs the full backend suite against PostgreSQL and Redis, including activity
and notification integration tests.

## Layout

```text
frontend/           React + TypeScript + Vite, routing, API client, auth context
backend/app/        Controllers -> Services -> Repositories -> Models
backend/migrations/ Alembic revision chain
docker/             Compose configurations, Dockerfiles, container startup
docs/               OpenAPI contract and architecture notes
tests/              Frontend and backend tests
.github/workflows/  CI
```

See [docs/architecture.md](docs/architecture.md) for layer responsibilities.

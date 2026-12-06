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
for this container-based setup. Ensure ports 5173, 8000, 5432, and 6379 are free.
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

### 2. Create local environment files

On macOS/Linux (or Git Bash):

```sh
cp .env.example .env
cp docker/.env.example docker/.env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
Copy-Item docker/.env.example docker/.env
```

These commands assume a clean clone. Do not overwrite existing local environment
files. The templates provide disposable development settings; keep `APP_ENV=development`
in `docker/.env` to enable demo data. No real API or SMTP credentials are required
for the core trip, proposal, voting, and itinerary workflows. Optional provider
credentials belong only in the ignored local environment files, never in Git.

### 3. Start the application

Run from the repository root (same commands on Windows, macOS, and Linux):

```sh
docker compose --env-file docker/.env -f docker/compose.dev.yml up -d --build
docker compose --env-file docker/.env -f docker/compose.dev.yml ps
```

The development configuration starts PostgreSQL and Redis, builds the backend,
applies Alembic migrations, initializes curated attractions and development demo
data, and starts FastAPI and the Vite frontend. Wait until the backend is healthy
and the frontend is ready. The first build requires internet access to download
images and dependencies.

- Application: <http://localhost:5173>
- API documentation: <http://localhost:8000/docs>

If a service fails to start, inspect its logs:

```sh
docker compose --env-file docker/.env -f docker/compose.dev.yml logs --tail=100 backend frontend
```

### 4. Explore the demo data

Sign in with username `demo.traveler` and the disposable development password
`TravelDemo2026!`. See the Development section below for the companion accounts
and a grader walkthrough. These accounts are for local development only.

### 5. Stop the application

```sh
docker compose --env-file docker/.env -f docker/compose.dev.yml down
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
values if you already have `.env`. The first `pnpm run dev` creates
`docker/.env` from `docker/.env.example` if needed; existing values are preserved.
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

Set `REDIS_URL` for processes on the host and `REDIS_URL_DOCKER` for the backend
container. For a remote server, both can use the same URL. Keep credentials in
ignored `.env` files, never documentation or Git. Use `rediss://` if the server
provides TLS. Redis errors return 503 for login/renewal; valid access JWTs continue
working. Logout clears cookies even if Redis is unavailable, but returns 503
because server-side revocation could not be confirmed.

The development Compose files under `docker/` include a local Redis service.
Compose reads `docker/.env`; host processes read the root `.env`. Keep database
credentials consistent between them. For an existing local setup, preserve the
current credentials rather than overwriting either file. To start Redis only:

```sh
docker compose --env-file docker/.env -f docker/compose.dev.yml up -d redis
```

Set `REDIS_URL_DOCKER` in `docker/.env` to use a remote Redis for authentication. After dependency or
environment changes, rebuild/recreate the backend; source changes still reload.
Refresh credentials stay stable within a browser session to support parallel
requests, while Redis TTL renewals use WATCH/MULTI to avoid recreating a session
revoked concurrently. Each browser login has an independent refresh session.

## Environment

`.env.example` documents all variables; `.env` is ignored by Git. The supplied
values are disposable local defaults, not deployment credentials.

| Variable                                                             | Purpose                                                               |
| -------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `APP_NAME`, `APP_ENV`                                                | API title and application environment                                 |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | Local database configuration and published port                       |
| `DATABASE_URL`                                                       | SQLAlchemy/psycopg connection URL for host processes                  |
| `JWT_SECRET`, `JWT_ALGORITHM`, `JWT_ACCESS_TOKEN_EXPIRE_MINUTES`     | JWT signing key, permitted algorithm, and access-token lifetime       |
| `JWT_COOKIE_NAME`, `JWT_COOKIE_SECURE`                               | Cookie name and HTTPS-only flag; enable Secure for HTTPS deployments  |
| `CORS_ORIGINS`                                                       | JSON array of explicit trusted browser origins for CORS and CSRF      |
| `POLL_SCHEDULER_ENABLED`                                             | Enable automatic poll closure; defaults to `true`                     |
| `POLL_SCHEDULER_INTERVAL_SECONDS`                                    | Deadline scan interval; defaults to `5` seconds                       |
| `VITE_API_URL`                                                       | Public frontend API base URL, normally `http://localhost:8000/api/v1` |

Additional settings: `REDIS_URL`, `REDIS_URL_DOCKER`, `REDIS_KEY_PREFIX`,
`REDIS_TIMEOUT_SECONDS`, `JWT_REFRESH_COOKIE_NAME`, `JWT_REFRESH_TOKEN_EXPIRE_DAYS`,
`JWT_SESSION_MAX_DAYS`, and `JWT_REFRESH_WINDOW_SECONDS`. See `.env.example`.

The production frontend image reads `VITE_API_URL` when the container starts,
so the same image can be reused across environments without rebuilding:

```bash
docker run --rm -p 3000:3000 \
  -e VITE_API_URL=http://3.12.166.194:8000/api/v1 \
  hubertchang/course:frontend-latest
```

With production Compose, set `VITE_API_URL` in the file passed to `--env-file`,
then recreate the frontend container. The entrypoint generates
`dist/runtime-config.js` before serving the app, and that file is served with
`Cache-Control: no-store`. Only this public API URL is exposed. If omitted,
the container defaults to `http://localhost:8000/api/v1`. Local Vite development
continues to use `import.meta.env.VITE_API_URL`. The backend's `CORS_ORIGINS`
must allow the actual frontend origin, including its scheme and port.

Compose sets the backend database hostname to `postgres` and internal port to `5432`. If you change the database
credentials or port, update the host `DATABASE_URL` too. URL-encode special
characters in connection URL credentials. Never put secrets in `VITE_*` values.
Use independently generated secrets and a deployment-specific configuration for
any deployed environment; the Compose setup is for development.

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

For local application development, start PostgreSQL separately, configure the
root `.env`, and apply migrations before starting FastAPI. Then run the backend
and frontend in separate terminals:

```sh
pnpm run db:migrate
pnpm run dev:backend
pnpm run dev:frontend
```

For Docker development, run:

```sh
pnpm run dev
```

After migrations, the development backend synchronizes demo accounts and trips.
Sign in at <http://localhost:5173> with the teacher account:

| Username        | Password          |
| --------------- | ----------------- |
| `demo.traveler` | `TravelDemo2026!` |

The three companion accounts are `maya.chen`, `leo.martin`, and `nina.patel`;
they use the same demo password. The teacher organizes **New York City Getaway**
and is a member of **Montreal Food and Arts Weekend**, which Maya organizes.
Both trips have several members, proposals at different stages, and shared chat
messages. Approved activities appear on their itineraries. Demo data is only
created or updated when `APP_ENV=development`; backend startup skips it in other
environments. Restart the backend to synchronize seed changes with an existing
development database. The backend image is built on first use; rebuild it after
dependency or startup-script changes.
This starts PostgreSQL and Redis, runs Alembic migrations once the database is
healthy, then starts FastAPI and Vite with hot reload. Open the frontend at
<http://localhost:5173>. Source edits under `frontend/src` and `backend/app` reload
automatically. Rebuild the backend after dependency changes. Stop with
`docker compose --env-file docker/.env -f docker/compose.dev.yml stop`;
the database volume persists. Use the same Compose file, environment file, and
project name for subsequent commands; removing database volumes deletes their data.

The local PyCharm `Docker - Full Stack` launcher must use
`docker/compose.dev.yml` and `docker/.env`, not the removed root `compose.yaml`.
Start with the same Compose project name on every run to reuse the database volume.
The backend now runs the image's migration/Uvicorn startup script instead of
`sleep infinity`. Frontend dependencies use container volumes so Linux binaries
do not overwrite the host's node_modules. Rebuild backend dependencies with:

```sh
docker compose --env-file docker/.env -f docker/compose.dev.yml build backend
```

To run application processes directly, start PostgreSQL separately (or run
`docker compose --env-file docker/.env -f docker/compose.dev.yml up -d postgres`), then use separate terminals:

```sh
cp docker/.env.example docker/.env
docker compose --env-file docker/.env -f docker/compose.base.yml up -d
```

On PowerShell, use `Copy-Item docker/.env.example docker/.env`. Preserve existing
values if the file already exists. The base configuration starts PostgreSQL and
Redis; the current FastAPI activity workflow does not require Redis.

`pnpm run dev` uses `docker/compose.dev.yml` and `docker/.env` to start the
development containers in the background. The backend runs migrations and starts
FastAPI automatically. The frontend waits for the API health check to pass.
The Docker frontend occupies port 5173. Stop the development containers
with `docker compose --env-file docker/.env -f docker/compose.dev.yml down`;
volumes persist unless explicitly removed.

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
`docker compose --env-file docker/.env -f docker/compose.dev.yml exec backend alembic -c /opt/app/backend/alembic.ini upgrade head` to apply additional migrations.

## API documentation

- Swagger UI: <http://localhost:8000/docs>
- Generated schema: <http://localhost:8000/api/v1/openapi.json>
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

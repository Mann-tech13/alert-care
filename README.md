# CareCircle

CareCircle helps families coordinate medication reminders remotely, with Parents controlling medical sharing and reporting their own doses. It is a reminder and coordination product, not a clinical monitoring or emergency service.

## Development

Use Node.js 24 and npm 11 or later.

### Install

```sh
npm install
```

Copy the application environment examples before starting locally:

```sh
copy apps\frontend\.env.example apps\frontend\.env
copy apps\backend\.env.example apps\backend\.env
copy .env.example .env
```

Actual `.env` files are ignored by Git. The backend currently uses its scaffolded port configuration, and the frontend environment example defines its API base URL and application name placeholders.

### Backend environment configuration

Create the backend environment file locally before starting the backend:

```sh
copy apps\backend\.env.example apps\backend\.env
```

Replace the placeholder database URL with the local development value. The root `.env` used by Docker Compose is separate and should not be used as the backend application environment file.

Backend configuration variables:

- `NODE_ENV`: `development`, `test`, or `production`; defaults to `development`.
- `PORT`: integer from `1` through `65535`; defaults to `3000`.
- `DATABASE_URL`: required PostgreSQL connection URL using `postgresql://` or `postgres://`.
- `CORS_ORIGINS`: comma-separated HTTP or HTTPS origins. Local development defaults to `http://localhost:5173`; production requires an explicit list.

Externally supplied environment variables take precedence over `apps/backend/.env`. The backend validates configuration at startup and exits before listening if values are missing or invalid. Validation errors identify variable names and safe descriptions without printing database URLs or password values.

### Docker PostgreSQL prerequisites

Install Docker Desktop and confirm that Docker Compose is available:

```sh
docker compose version
```

The local PostgreSQL infrastructure requires Docker on the host. React and NestJS continue to run natively through npm.

Create the root `.env` from `.env.example`, then replace the placeholder password with a local-only password. Do not commit the resulting `.env`.

### Start PostgreSQL

```sh
npm run db:up
npm run db:status
```

To follow database logs:

```sh
npm run db:logs
```

To stop the database while preserving its data:

```sh
npm run db:down
```

Local database details:

- Host: `127.0.0.1`
- Port: `5432` by default, configurable with `POSTGRES_PORT`
- Database: `carecircle`
- User: `carecircle`
- Container: `carecircle-postgres`

For example, connect from a host tool with `psql -h 127.0.0.1 -p 5432 -U carecircle -d carecircle`.

PostgreSQL data is stored in the named Docker volume `carecircle_postgres_data`. `npm run db:down` stops and removes the Compose containers but retains this volume and all data. Do not manually remove the volume unless you intentionally want to destroy local database state.

If port 5432 is already in use, set `POSTGRES_PORT` to another available local port in the root `.env`, for example `5433`, then run `npm run db:down` and `npm run db:up`. Update host connection commands to use the selected port. If Docker reports that the container name is already in use, stop the existing container or Compose project rather than deleting the data volume.

### Run

Start both the React and NestJS applications:

```sh
npm run dev
```

Start one application at a time:

```sh
npm run dev:frontend
npm run dev:backend
```

The frontend runs at `http://localhost:5173`; the backend runs at `http://localhost:3000`.

### Verify frontend/backend connectivity

Start both applications with `npm run dev`, then open `http://localhost:5173`. The placeholder page checks `GET /api/v1/health` and shows one of these states:

- **Checking connection**
- **Backend connected**
- **Backend unavailable**

Stop the backend briefly to verify the unavailable state, then use **Retry** after restarting it. HTTP failures and network failures are both shown as unavailable.

The frontend API URL is configured with `VITE_API_BASE_URL`. The local example uses `/api/v1`, which is handled by the Vite development proxy. Set a suitable full API base URL for future web or Android deployments. The Vite proxy applies only during frontend development and will not be used by a packaged Android application.

This check verifies API liveness only. It does not establish PostgreSQL or notification-service health.

### Build

```sh
npm run build
```

This delegates builds to all configured npm workspaces.

### Lint and format

```sh
npm run lint
npm run format:check
npm run format
```

`format` writes Prettier formatting to the workspace. `format:check` reports files that are not formatted.

### Test

```sh
npm run test
```

The root test command runs the NestJS backend Jest suite. The React frontend does not currently include a test runner or frontend test scripts, so this repository does not claim that frontend tests are configured or passing.

## Repository structure

```text
apps/       Frontend and backend application workspaces
packages/   Shared package workspaces
docs/       Finalized project specifications and engineering guidance
```

Read the [PRD](docs/prd.md), [architecture](docs/system-architecture.md), [database design](docs/db-design.md), [API design](docs/api-design.md), [UI specification](docs/ui-ux-specification.md), [decisions](docs/DECISIONS.md), and [engineering instructions](docs/AGENTS.md) before implementation.

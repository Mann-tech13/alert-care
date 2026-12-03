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
```

Actual `.env` files are ignored by Git. The backend currently uses its scaffolded port configuration, and the frontend environment example defines its API base URL and application name placeholders.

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
apps/       Application workspaces (not yet scaffolded)
packages/   Shared package workspaces (not yet scaffolded)
docs/       Finalized project specifications and engineering guidance
```

Read the [PRD](docs/prd.md), [architecture](docs/system-architecture.md), [database design](docs/db-design.md), [API design](docs/api-design.md), [UI specification](docs/ui-ux-specification.md), [decisions](docs/DECISIONS.md), and [engineering instructions](docs/AGENTS.md) before implementation.

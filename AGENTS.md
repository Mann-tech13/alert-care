# CareCircle engineering instructions

Read prd.md, system-architecture.md, db-design.md, api-design.md and DECISIONS.md in docs before changes. v2.0 replaces older drafts; if conflicts remain, stop and report. Work only on assigned milestone, keep diffs small and testable. TypeScript strict, npm workspaces, feature-based React, modular NestJS, Postgres/Prisma. No unapproved dependencies or business scope. Backend is scheduling authority; push is best effort. No snooze, offline queue, browser push or local alarms. Only Parent reports own dose; consent + membership + roles enforced server-side. Never log secrets or medication details in general logs. Preserve immutable response history; validate and test concurrency, idempotency and tenant boundaries. Do not claim tests passed unless run. Document changes and remaining blockers. Stitch is visual reference only; PRD governs functionality.

## Approved frontend design references

Before implementing an approved frontend feature, read [DESIGN.md](docs/design/DESIGN.md) and [SCREEN_MAPPING.md](docs/design/SCREEN_MAPPING.md), then inspect the mapped Stitch screenshot and HTML under `docs/design/stitch/`. Use the approved CareCircle Stitch designs as the visual source of truth. Apply the finalized PRD, UI/UX specification, decisions, and backend contracts for workflow, permissions, states, and API behavior.

Build feature-based React components from these references. Treat generated HTML as a prototype artifact. Resolve design gaps and conflicting prototype controls using the documented approved scope. Obtain explicit approval before redesigning an existing screen or changing the upstream Stitch project.

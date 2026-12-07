# Architecture and design decisions

Required by [`TD_strategy.md`](../TD_strategy.md): _"After the refactor of the codebase to make it SOLID and clean architecture compliant write a documentation to describe architecture and the design decisions."_

This document is the reference every pull request is checked against before it is merged. It describes:

- the layers of the system and the dependency rules that hold them apart (and how CI enforces them);
- how each SOLID principle is applied, with the files that show it;
- the design decisions taken during and after the Clean Architecture refactor (PR #26, `refactor/clean-architecture`), with their alternatives;
- the quality gates (SonarCloud, coverage, architecture rules) and the state of the codebase today.

---

## 1. System overview

npm workspaces monorepo, Node ≥ 24, TypeScript everywhere.

| Workspace         | Name                   | Role                                                                 |
| ----------------- | ---------------------- | -------------------------------------------------------------------- |
| `apps/api`        | `@mountain-hut/api`    | NestJS + Prisma HTTP API; in production it also serves the built SPA |
| `apps/web`        | `@mountain-hut/web`    | React 19 SPA (Vite, React Router, TanStack Query, BEM CSS)           |
| `packages/shared` | `@mountain-hut/shared` | Zod schemas, DTO types and pure helpers shared by API and web        |
| `e2e`             | `@mountain-hut/e2e`    | Playwright API and browser tests against the Docker Compose stack    |

Runtime topology: browser → `/api/*` on the same origin (Vite proxies to `localhost:3000` in development) → NestJS → PostgreSQL 18. Mail goes out through nodemailer; sessions are HTTP-only cookies.

Dependency direction between workspaces: `apps/api → packages/shared ← apps/web`. The two apps never import each other; they only agree on the contracts in `packages/shared` (rule `apps-are-independent`, and `shared-does-not-depend-on-apps`).

```
apps/web ──┐                         ┌── Prisma ──> PostgreSQL
            ├─ HTTP /api ─> apps/api ─┤
packages/shared (schemas, DTOs) ─────┘    └── nodemailer ──> SMTP
```

---

## 2. Clean Architecture in the API

### 2.1 The four layers

Every feature module in `apps/api/src/<feature>/` is split into concentric layers. The dependency rule is one-way: **outer layers depend on inner ones, never the reverse.**

| Layer          | Folder            | Holds                                                                            | May import                                          |
| -------------- | ----------------- | -------------------------------------------------------------------------------- | --------------------------------------------------- |
| Domain         | `domain/`         | Business rules as pure functions and types (policies, calculators, value types)  | `packages/shared` types, other domain files         |
| Application    | `application/`    | Use cases (one class, one `execute`) and **ports** (abstract classes)            | domain, ports, `@nestjs/common`, `AppConfig`        |
| Infrastructure | `infrastructure/` | Adapters implementing the ports (Prisma repositories, bcrypt, JWT, crypto, mail) | application ports, domain, Prisma client, libraries |
| Presentation   | `presentation/`   | Controllers, guards, pipes, decorators, exception filter                         | application use cases, shared schemas, Nest HTTP    |

Cross-cutting pieces sit outside the feature modules:

- `shared-kernel/` — `DomainError` (framework-free business error) and the `UnitOfWork` abstraction.
- `infrastructure/prisma/` — `PrismaService`, `TransactionContext`, `PrismaUnitOfWork`, `prisma-errors.ts`, `db-time.ts`.
- `presentation/` (top level) — `ZodValidationPipe`, `ApiZodBody`, `CurrentUser`, `DomainExceptionFilter`.
- `config/app-config.ts` — one Zod-validated `AppConfig`, provided globally by `ConfigModule`.

Feature modules: `auth`, `bookings`, `slots`, `menus`, `meals`, `hikes`, `hikers`, `notifications`, `health`. Modules with real business rules have a `domain/` folder (`bookings`, `slots`, `menus`, `meals`, `hikes`); modules that only orchestrate storage or framework concerns (`auth`, `hikers`, `notifications`) do not invent one — an empty layer is noise, not architecture.

### 2.2 The dependency rule is executable

The layer rules are not a convention in a wiki: they are checked in CI by `npm run depcruise` ([`.dependency-cruiser.cjs`](../.dependency-cruiser.cjs)), which fails the build on any violation.

| Rule                                   | What it forbids                                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `domain-is-pure`                       | Domain importing `@nestjs/*`, Prisma, express, nodemailer, bcrypt, `crypto`, `config/`, or any outer layer                     |
| `application-not-to-infra`             | Use cases importing `infrastructure/`, `presentation/`, Prisma, express, nodemailer, bcrypt, `crypto`, or Nest beyond `common` |
| `presentation-not-to-infra`            | Controllers and guards reaching an adapter directly instead of a use case                                                      |
| `bookings-not-to-notifications`        | `bookings` importing the notifications module (only `bookings.module.ts` may, to wire DI)                                      |
| `apps-are-independent`                 | `apps/api` ↔ `apps/web` imports                                                                                                |
| `shared-does-not-depend-on-apps`       | `packages/shared` importing from `apps/` or `e2e/`                                                                             |
| `no-circular`                          | Import cycles anywhere                                                                                                         |
| `no-production-code-to-tests`          | Production code importing specs or test helpers                                                                                |
| `no-dev-dependency-in-production-code` | `src/` relying on a devDependency that is absent from the Docker image                                                         |
| `no-undeclared-dependency`             | Importing a package not declared in that workspace's `package.json`                                                            |

`node_modules` and the generated Prisma client are _not followed_ but also not excluded, so the layer rules can still see (and reject) imports of them from `domain/` and `application/`.

### 2.3 A request end to end

`POST /api/hikes/:id/check-in` (MH-21) shows every layer doing exactly its own job:

1. **Presentation** — `HikesController.checkInHike` (`hikes/presentation/hikes.controller.ts`): `AuthGuard` + `RolesGuard` with `@Roles('HIKER','EMPLOYEE','WARDEN')`, `ParseIntPipe` on the id, `@CurrentUser()` for the session user. It passes `new Date()` in and returns whatever the use case returns — no business rule, no SQL.
2. **Application** — `CheckInHike.execute` (`hikes/application/check-in-hike.ts`): opens one `UnitOfWork.run`, loads the hike through the `HikesRepository` port, checks ownership, asks the domain whether a check-in is allowed, writes through the port, reads again so that a concurrent check-in keeps the first time, maps to the `RegisteredHike` DTO. Failures are `DomainError('NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT', …)` — no HTTP, no Prisma.
3. **Domain** — `decideHikeCheckIn` (`hikes/domain/hike-check-in-policy.ts`): a pure function over hut-local moments returning `{ ok: true } | { ok: false, reason }`. Unit-testable without Nest, without a database, without a clock.
4. **Infrastructure** — `PrismaHikesRepository`: the only place that knows SQL; `markCheckedIn` uses `updateMany … where checkedInAt is null` so the first check-in wins in the database too.
5. **Back to presentation** — `DomainExceptionFilter` (global `APP_FILTER`) turns `DomainError` codes into the exact responses Nest's `NotFoundException`, `ForbiddenException`, `ConflictException`, `UnprocessableEntityException` and `UnauthorizedException` produce.

The inner layers never learn that HTTP exists; the outer layers never learn when a hike may be checked in.

### 2.4 Transactions: Unit of Work, not a leaking Prisma client

A use case needs several repository calls to commit or roll back together, but it must not hold a Prisma transaction object — that would drag the database into the application layer.

- `UnitOfWork` (`shared-kernel/unit-of-work.ts`) is an abstract class with a single `run(work)`.
- `PrismaUnitOfWork` opens one interactive transaction and stores it in `TransactionContext`, an `AsyncLocalStorage`. A nested `run` joins the outer transaction instead of opening a second one that could not see the outer writes and locks.
- Every Prisma repository asks `TransactionContext.client()` for the client to use: the open transaction when there is one, the plain client otherwise.

So `CheckInHike` writes `await this.uow.run(async () => { … })` and stays free of Prisma, while concurrent requests never see each other's transaction.

---

## 3. SOLID, with the code that shows it

### Single responsibility

- Use cases are one class with one `execute`: `CheckInHike`, `RegisterHike`, `ListMyHikes`, `ListHikesForStaff`, `ListPredefinedHikes`, `ListBookableSlots`, `ListMyBookings`, `CreateStaffBooking`, `Login`, `RegisterUser`, `RefreshSession`, `Logout`, `ChangePassword`, `RequestPasswordReset`, `ConfirmPasswordReset`.
- Business decisions live in their own named rule: `seat-allocation.ts`, `booking-policy.ts`, `booking-cancellation-policy.ts`, `booking-change-cutoff.ts`, `change-seat-allocation.ts`, `floor-plan.ts`, `repeat-schedule-calculator.ts`, `menu-policy.ts`, `meal-filter.ts`, `hike-registration-policy.ts`, `hike-check-in-policy.ts`.
- Retrying a confirmation email is a job of its own: `ConfirmationSender` (send, retry with backoff, then confirm the booking) is separate from `NotificationService` (record what was sent) and from the templates.
- The remaining multi-method services (`BookingsService`, `SlotsService`, `MenusService`, `AvailabilityService`) group operations on one aggregate; they are the places to split further if they keep growing.

### Open/closed

- A new behaviour arrives as a new implementation of a port, wired in the module, with no edit to the use case: `BookingConfirmationNotifier`, `PasswordResetNotifier`, `AccessTokenIssuer`, `PasswordHasher`, `PasswordGenerator`, `RefreshTokenGenerator`, `Sleeper`.
- `DomainExceptionFilter` maps codes through a `Record<DomainErrorCode, …>` table: a new error code is one entry, and TypeScript makes the table exhaustive.
- Validation is declarative: a Zod schema from `packages/shared` plus `ZodValidationPipe` and `@ApiZodBody`, so a new endpoint adds a schema rather than another `if` in a controller.

### Liskov substitution

Ports are abstract classes with the contract written next to each method (what `null` means, what it throws, what happens on a concurrent call: see `hikes.repository.port.ts` and `auth/application/ports.ts`). Tests substitute in-memory fakes and the production code behaves the same: the integration tests (`apps/api/test/*.int-spec.ts`) replay the same use cases against real PostgreSQL to prove the Prisma adapters honour those contracts — including `PasswordHasher.compare(password, null)`, which still compares against a dummy hash so timing never reveals whether an account exists.

### Interface segregation

- One port per capability instead of one fat "repository": `UsersRepository`, `RefreshTokenRepository`, `PasswordResetTokenRepository`, `PasswordHasher`, `AccessTokenIssuer`, `RefreshTokenGenerator`, `PasswordGenerator`, `PasswordResetNotifier` — a use case depends only on what it calls.
- `BookingConfirmationNotifier` exposes `notify` / `notifyChange` only, and loads recipients and templates itself, so `bookings` never learns about e-mail at all.
- On the web side the same idea: `api/*.ts` modules hold one call each, `api/use*.ts` one hook each.

### Dependency inversion

- Ports are declared in `application/` and **implemented** in `infrastructure/`; dependencies point inwards.
- Abstract classes double as Nest DI tokens, so wiring stays type-safe and string tokens disappear: `{ provide: HikesRepository, useClass: PrismaHikesRepository }` in `hikes.module.ts` (same pattern in every module).
- Time is injected, never read inside a rule: controllers pass `new Date()` and domain policies take `now`, which is why boundary cases (07:59 vs 08:00, DST, year change) are plain unit tests.

---

## 4. Shared contracts

`packages/shared/src` is the single source of truth for everything crossing the wire: `primitives.ts` (`MAX_DB_INT`, `localDateSchema`, `localTimeSchema`), `auth.ts`, `bookings.ts`, `slots.ts`, `floor.ts`, `menus.ts`, `menu-format.ts`, `meals.ts`, `hikers.ts`, `hikes.ts`, exported from `index.ts`.

Each schema is used three times: the API validates the request with it, the SPA builds and validates the payload with it, and Swagger documents it (`@ApiZodBody`). A contract change therefore breaks the build of both apps instead of surfacing as a runtime 400.

The package is pure: no Nest, no React, no Prisma, no imports from `apps/` — which is also what makes it 100 % covered by fast unit tests.

---

## 5. Web app layering

| Layer            | Folder                    | Rule                                                                                     |
| ---------------- | ------------------------- | ---------------------------------------------------------------------------------------- |
| HTTP client      | `src/api/client.ts`       | The **only** `fetch` in the app: `apiGet/Post/Put/Patch/Delete` and `ApiError`           |
| Endpoint modules | `src/api/*.ts`            | One function per endpoint, typed with the shared DTOs                                    |
| Server state     | `src/api/use*.ts`         | TanStack Query hooks: query keys, `staleTime`, `refetchInterval`, cache invalidation     |
| Pure logic       | `src/lib/*.ts`            | Framework-free helpers and small hooks (`hikeState`, `bookingChange`, `dates`, `useNow`) |
| Components       | `src/components/*.tsx`    | Presentational and dialog components, BEM CSS, no direct HTTP                            |
| Pages / routing  | `src/pages`, `router.tsx` | Compose hooks and components per route                                                   |

Consequences: business-ish decisions (is a hike active, what may still be changed, how a menu is formatted) are pure functions tested without rendering; components are tested with React Testing Library against fakes; nothing in `components/` or `pages/` talks HTTP by itself (verified: no `fetch(` outside `src/api/`).

---

## 6. Cross-cutting decisions

| Concern         | Decision                                                                                                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configuration   | One Zod-validated `AppConfig` provided globally; `process.env` is read only in `config.module.ts`, `app.module.ts` (`WEB_DIST_PATH`) and `main.ts` (`PORT`) — the app fails at startup, not at the first request |
| Errors          | `DomainError(code, message)` thrown inwards, mapped to HTTP once by `DomainExceptionFilter`; Nest HTTP exceptions never appear in a use case                                                                     |
| Validation      | Shared Zod schemas at the boundary (`ZodValidationPipe`), so inner layers can trust their inputs                                                                                                                 |
| Authentication  | HTTP-only cookies, JWT access token + hashed rotating refresh token; `AuthGuard`/`RolesGuard`/`@Roles` in presentation only                                                                                      |
| Secrets         | Only hashes are stored (bcrypt for passwords, hashes for refresh and reset tokens); `.env` is gitignored, `.env.example` is tracked                                                                              |
| Concurrency     | Decided in SQL, not in the process: row locks (`lockHiker`), conditional `updateMany`, unique constraints with `isUniqueViolation`                                                                               |
| Time zone       | Hut-local moments (`LocalMoment`, `db-time.ts`, `bookingTimeZone`); `now` is always passed in                                                                                                                    |
| E-mail          | Fire-and-forget with retries and a `Notification` row per attempt: an SMTP outage never fails a booking                                                                                                          |
| Serving the SPA | In production the API serves `apps/web/dist` on the same origin, so there is no CORS configuration to get wrong                                                                                                  |

---

## 7. Quality gates (TD_strategy compliance)

### 7.1 What runs, and where

`.github/workflows/ci.yml` runs on every push to `master` and `validation` and on every pull request:

| Job          | Steps                                                                                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `check`      | `format:check`, `lint`, `hygiene` (conflict markers, `.only`, `.skip` without `TODO(<ticket>)`), `typecheck`, `knip` (dead code), **`depcruise` (architecture rules)**, `test`, `test:int` (PostgreSQL service), `build` |
| `e2e`        | Playwright API + browser suites against `docker compose up --build`                                                                                                                                                      |
| `sonarcloud` | `test:cov` in the three workspaces, lcov paths rewritten repo-relative, then the SonarCloud scan (`sonar-project.properties`)                                                                                            |
| `cd`         | Only on `master` after `check` and `e2e`                                                                                                                                                                                 |

Local equivalent before opening a pull request:

```bash
npm run format && npm run typecheck && npm run lint
npm run hygiene && npm run depcruise && npm run knip
npm run test && npm run test:cov
docker compose up -d db && npm run test:int
docker compose up --build -d --wait && npm run test:e2e
```

### 7.2 The order TD_strategy prescribes

1. **Severity first:** critical → major → medium → minor SonarCloud issues.
2. Then **code coverage**, then **SOLID**, then **Clean Architecture**.
3. **Security hotspots and assertions** are reviewed with the critical issues, not after them.
4. **Duplication** is treated as a SOLID finding: the duplicated decision moves into a domain rule, a shared schema in `packages/shared`, or a shared component/helper — it is not suppressed.
5. **Before a pull request is accepted, its author resolves every SonarCloud issue the pull request raises**, and the reviewer checks the change against this document (layer rules, port direction, `DomainError`, injected time).
6. After a merge into `validation`, the open issues are fixed and re-checked against this document.

### 7.3 Where the codebase stands (`npm run test:cov`, 2026-12-06)

| Workspace         | Test files | Tests | Statements | Branches | Gaps                                                                                                                      |
| ----------------- | ---------- | ----- | ---------- | -------- | ------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared` | 11         | 602   | **100 %**  | 98.46 %  | one branch in `menu-format.ts:113`                                                                                        |
| `apps/api`        | 91         | 1531  | 92.71 %    | 91.16 %  | `src/seed.ts` (846 lines, 0 %); one statement in `check-in-hike.ts:37`; one branch in `hike-registration-policy.ts:15`     |
| `apps/web`        | 74         | 1129  | 98.60 %    | 95.40 %  | small branch gaps, mostly in form controls and dialogs (`TimeField`, `StaffBookingPage`, `ModifyBookingDialog`)           |

Beyond unit tests: 14 PostgreSQL integration suites (`apps/api/test/*.int-spec.ts`) and 31 Playwright suites (17 API, 14 browser).

The API figure needs reading with care: every line outside `src/seed.ts` is covered (1115 of 1115), and only one statement is missed (1248 of 1249): the check-in of an already completed hike in `check-in-hike.ts:37`, covered by `hike-complete-check-in.int-spec.ts` but not by a unit test. 45 of the 47 uncovered branches are in the seed script. `seed.ts` is demo data, not production behaviour, and it is covered end to end by the e2e stack, which boots from it.

### 7.4 Known debt

| #   | Item                                                                                                                                                                                       | Priority  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| 1   | `apps/api/src/seed.ts` is missing from `sonar.coverage.exclusions`, so SonarCloud reports ~92 % for the API instead of the real ~100 %; either exclude it or split it into tested builders | High      |
| 2   | `TD_strategy.md` says "after a merge on validation branch" while the SonarCloud job keys off `master` and pull requests; align the wording with the workflow                               | Medium    |
| 3   | No coverage **threshold** is configured in the vitest configs: a regression is visible in SonarCloud but does not fail `npm run test:cov` locally                                          | Medium    |
| 4   | Story documents (`docs/stories/MH-*.md`) carry no quality section, so the per-story Sonar/coverage/layer check leaves no trace in the repository                                           | Medium    |
| 5   | `BookingsService`, `SlotsService` and `MenusService` still hold several operations each: the first candidates for a split into one-use-case-per-class                                      | Low       |
| 6   | Retries of a confirmation e-mail live in-process only and are lost on restart; a durable outbox would fix it                                                                               | Low       |
| 7   | The architecture context used by the team (`guides/`) is gitignored: this document is the tracked replacement and must stay the one that is updated                                        | Done here |

---

## 8. Decision log

| #   | Decision                                                         | Why                                                                                   | Alternatives rejected                                                          |
| --- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | Four layers per feature module, not per layer at the top level   | A story touches one folder; module boundaries stay visible                            | Global `domain/`, `application/` folders: every change spreads across the tree |
| 2   | Layer rules enforced by dependency-cruiser in CI                 | A rule nobody can break beats a rule in a document                                    | Code review only; ESLint `no-restricted-imports` (weaker on transitive paths)  |
| 3   | Ports as **abstract classes**, not interfaces                    | They survive compilation, so they work as Nest DI tokens and keep wiring type-safe    | `interface` + `Symbol` tokens: more boilerplate, easy to mistype               |
| 4   | `DomainError` + one global filter                                | Use cases stay framework-free and HTTP mapping is in one place                        | Throwing Nest exceptions from services: ties business rules to HTTP            |
| 5   | Business rules as **pure functions** taking `now`                | Boundary and time-zone cases become plain unit tests                                  | Rules inside services reading `new Date()`: untestable, flaky                  |
| 6   | `UnitOfWork` + `AsyncLocalStorage` transaction context           | Atomic use cases without passing a Prisma client through the application layer        | `@Transactional` decorators; passing `tx` as a parameter everywhere            |
| 7   | Concurrency handled in the database                              | Locks, conditional updates and unique constraints are correct under parallel requests | In-process mutexes: wrong as soon as there are two API instances               |
| 8   | Notifications behind a port, `bookings` forbidden to import them | Booking rules do not depend on e-mail; the rule is enforced, not trusted              | Calling the mailer from the booking service                                    |
| 9   | Zod schemas shared by API, SPA and Swagger                       | One contract, three uses: drift becomes a compile error                               | Nest DTO classes + separate front-end types                                    |
| 10  | Apps talk only over HTTP, shared code in `packages/shared`       | Keeps the SPA deployable and the API testable on its own                              | Direct imports between apps                                                    |
| 11  | Clock, hashing, token generation, sleeping all behind ports      | Deterministic tests, swappable implementations                                        | Calling `bcrypt`, `jwt`, `crypto`, `setTimeout` inside use cases               |
| 12  | Coverage as the first quality priority, per TD_strategy          | Coverage is what protects the next refactor; SOLID and layering come after it         | Chasing Sonar smells before the tests that make them safe to fix               |

---

## 9. How to keep this document true

- A pull request that adds a layer, a port, a module or a cross-cutting rule updates this file in the same pull request.
- A pull request that changes the quality gates updates §7; the coverage table is refreshed from `npm run test:cov` whenever it is quoted in a review.
- If CI (`depcruise`, `knip`, `hygiene`, SonarCloud) and this document disagree, CI wins and the document is the bug.

Related: [`TD_strategy.md`](../TD_strategy.md) · [`.dependency-cruiser.cjs`](../.dependency-cruiser.cjs) · [`sonar-project.properties`](../sonar-project.properties) · [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) · [`docs/stories/`](./stories) · [`README.md`](../README.md)

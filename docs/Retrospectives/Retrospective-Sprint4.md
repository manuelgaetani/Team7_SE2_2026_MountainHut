TEMPLATE FOR RETROSPECTIVE (Team 07)
=====================================

The retrospective should include _at least_ the following
sections:

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES

### Macro statistics

- Number of stories committed vs done : 5/5
- Total points committed vs done : 25/25
- Nr of hours planned vs spent (as a team) : 80h/80h 40m

**Remember** a story is done ONLY if it fits the Definition of Done:

- Unit Tests passing
- Code review completed
- Code present on Git
- End-to-End tests performed
- UI testing performed
- Deployment ready

### Detailed statistics

| Story | # Tasks | Points | Hours est. | Hours actual |
| ----- | ------- | ------ | ---------- | ------------ |
| _#0_  | 10      | -      | 36h 30m    | 37h 30m      |
| 24    | 6       | 8      | 9h         | 8h 35m       |
| 23    | 6       | 3      | 9h         | 9h 55m       |
| 13    | 6       | 8      | 8h 30m     | 8h 10m       |
| 14    | 6       | 3      | 9h         | 9h 15m       |
| 25    | 6       | 3      | 9h         | 8h 45m       |

> place technical tasks corresponding to story `#0` and leave out story points (not applicable in this case)

- Hours per task <span style="color:red">per person</span> (average, standard deviation:s = √( Σ (xᵢ − x̄)² / (n − 1) ))

  | Team Member          | # Tasks | Total Hours | Avg: Hours/Task | Std Dev |
  | -------------------- | ------- | ----------- | --------------- | ------- |
  | Giuseppe A. Calvello | 9       | 16h 05m     | 1.79h           | 0.37h   |
  | Fabiana Fimiani      | 10      | 16h 15m     | 1.63h           | 0.48h   |
  | Manuel Gaetani       | 10      | 15h 55m     | 1.59h           | 0.48h   |
  | Kiara Kapllani       | 12      | 16h 25m     | 1.37h           | 0.46h   |
  | Peyman Rivandi       | 11      | 16h 00m     | 1.45h           | 0.58h   |

- Total task estimation error ratio: sum of total hours estimation / sum of total hours spent -1 = 80h / 80h 40m - 1 = -0.0083 (-0.83%)

## QUALITY MEASURES

- Unit Testing:
  - Total hours estimated: 5h
  - Total hours spent: 5h 25m
  - Nr of automated unit test cases: 4033 (API 1842, web 1457, shared 734)
  - Coverage (if available): 97.0% of lines (API 93.0%, web 98.8%, shared 100%); the only API file without unit tests is the demo seed script `seed.ts`
- Integration testing:
  - Total hours estimated: 5h
  - Total hours spent: 5h 5m
- E2E testing:
  - Total hours estimated: 5h
  - Total hours spent: 4h 55m
- Code review:
  - Total hours estimated: 16h
  - Total hours spent: 16h 30m
- Technical Debt management:
  - Strategy adopted (summary): SonarCloud has run in our GitHub CI workflow since sprint 1, on every pull request and every merge on master. Until the sprint 3 we had no precise strategy: whoever had the Codebase Hygiene task fixed the issues SonarCloud reported and we wrote the rules down in [TD_strategy.md](../../TD_strategy.md):
    - order of work: first the SonarCloud issues by severity (critical, major, medium, minor), then test coverage, then SOLID principles, then clean architecture;
    - before a PR is accepted, its author resolves the SonarCloud issues the PR raises;
    - after each merge on validation, the remaining issues are fixed and the code is checked against the architecture documentation;
    - the Codebase Hygiene task covers what SonarCloud reports on security, duplicated code and test coverage;
    - the architecture and the design decisions are documented in [architecture.md](../architecture.md); its layer rules are also checked in CI by dependency-cruiser.
  - Total hours estimated at sprint planning: 2h (Codebase Hygiene task)
  - Total hours spent: 2h 5m
  - Note: the SonarCloud issues raised by a PR are fixed by its author within the task that produced the code, so that time is logged in the story tasks and is not counted here.

## ASSESSMENT

- What caused your errors in estimation (if any)?

Most tasks stayed close to their estimates. The overruns came from clarifications that arrived after work had started. MH-23 changed in the middle of the sprint and we had to rework the model, the integration tests and the UI, so the story took 9h 55m against an estimate of 9h. MH-13 also changed: staff no longer choose the tables, so we had to remove the manual table assignment we had already built and update its tests. MH-25 and MH-24 finished slightly under their estimates, because they reused components and patterns from earlier sprints.

- What lessons did you learn (both positive and negative) in this sprint?

Positive: building shared UI components (the HutHero header, the editable guest stepper) and doing a dedicated UI refinement task made the pages consistent and made later stories faster. Splitting the testing work also worked well: each on their own test/ branch, in parallel with development. 

Negative: most of the merges happened in the last three days of the sprint, due to the shorter duration compared to previous sprints.

- Which improvement goals set in the previous retrospective were you able to achieve?

Better use of issues to spot problems inside the team. We reviewed them at the scrum meetings and the fixes were grouped in a dedicated branch. But minor problems were still often reported in chat instead of as issues, because it was faster during the busy last days of the sprint.

- Which ones you were not able to achieve? Why?

None: the only goal we set in the previous retrospective was achieved.

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.)

> Propose one or two

Merge earlier and more evenly. Feature branches should take in master more often, so conflicts stay small and this also makes it less likely that errors will arise during the final stages leading up to the demo.

- One thing you are proud of as a Team!!

We delivered all 5 stories (25/25 points), even though two of them changed in the middle of the sprint and the sprint itself was a few days shorter than usual. That came from the team, not from luck. Every member is now mature and autonomous enough to absorb the PO's clarifications on the fly. Code, tests and documentation were back in line within a day or two, and the other stories were never delayed. Everyone's code follows the guidelines we set for ourselves, so it reads as one codebase, not five. We are proud of each of us, and of how we work together.

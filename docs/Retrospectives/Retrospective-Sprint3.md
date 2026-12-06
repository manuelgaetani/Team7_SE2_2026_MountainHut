TEMPLATE FOR RETROSPECTIVE (Team 07)
=====================================

The retrospective should include _at least_ the following
sections:

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES

### Macro statistics

- Number of stories committed vs done : 6/6
- Total points committed vs done : 31/31
- Nr of hours planned vs spent (as a team) : 80h/ xx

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
| _#0_  | 9       | -      | 33h 30m    |              |
| 10    | 6       | 5      | 8h 30m     | 9h 30m       |
| 11    | 6       | 5      | 8h         | 8h30m        |
| 12    | 5       | 5      | 4h 30m     | 4h 10m       |
| 20    | 6       | 8      | 9h         | 9h           |
| 21    | 6       | 5      | 8h 30m     |              |
| 22    | 6       | 3      | 8h         | 8h 20m       |

> place technical tasks corresponding to story `#0` and leave out story points (not applicable in this case)

- Hours per task <span style="color:red">per person</span> (average, standard deviation:s = √( Σ (xᵢ − x̄)² / (n − 1) ))

  | Team Member          | # Tasks | Total Hours | Avg: Hours/Task | Std Dev |
  | -------------------- | ------- | ----------- | --------------- | ------- |
  | Giuseppe A. Calvello | 9       |             |                 |         |
  | Fabiana Fimiani      | 12      | 16h 15m     | 1.35h           | 0.53h   |
  | Manuel Gaetani       | 11      | 15h 45m     | 1.43h           | 0.48h   |
  | Kiara Kapllani       | 12      | 16h 45m     | 1.40h           | 0.64h   |
  | Peyman Rivandi       | 12      | 16h 35m     | 1.38h           | 0.66h   |

- Total task estimation error ratio: sum of total hours estimation / sum of total hours spent -1 = 80h / xxxxxxxxx - 1 = -0.00xx (-0.xx%)

## QUALITY MEASURES

- Unit Testing:
  - Total hours estimated: 5h 30m
  - Total hours spent: 6h
  - Nr of automated unit test cases: 3262 (API 1531, web 1129, shared 602)
  - Coverage (if available): 97.0% of lines (API 92.5%, web 99.1%, shared 100%); the only API file without unit tests is the demo seed script `seed.ts`
- Integration testing:
  - Total hours estimated: 5h 30m
  - Total hours spent: 5h 30m
- E2E testing:
  - Total hours estimated: 5h 30m
  - Total hours spent: 5h 30m
- Code review:
  - Total hours estimated: 0h (no dedicated task in this sprint)
  - Total hours spent: 0h (changes were checked on each PR by its author through the CI pipeline and SonarCloud, within the story tasks)
- Technical Debt management:
  - Strategy adopted (summary): SonarCloud has run in our GitHub CI workflow since sprint 1, on every pull request and every merge on master. Until this sprint we had no precise strategy: whoever had the Codebase Hygiene task fixed the issues SonarCloud reported. In this sprint we wrote the rules down in [TD_strategy.md](../../TD_strategy.md):
    - order of work: first the SonarCloud issues by severity (critical, major, medium, minor), then test coverage, then SOLID principles, then clean architecture;
    - before a PR is accepted, its author resolves the SonarCloud issues the PR raises;
    - after each merge on validation, the remaining issues are fixed and the code is checked against the architecture documentation;
    - the Codebase Hygiene task covers what SonarCloud reports on security, duplicated code and test coverage;
    - the architecture and the design decisions are documented in [architecture.md](../architecture.md); its layer rules are also checked in CI by dependency-cruiser.
  - Total hours estimated at sprint planning: 2h (Codebase Hygiene task)
  - Total hours spent: 2h
  - Note: the SonarCloud issues raised by a PR are fixed by its author within the task that produced the code, so that time is logged in the story tasks and is not counted here.

## ASSESSMENT

- What caused your errors in estimation (if any)?

Most tasks were close to their estimates. The main overruns were on development tasks: the MH-10 backend grew when the story received new clarifications (a menu can be changed or deleted only before its slot), which meant a new endpoint and new rules, and the frontend integration of MH-11 and MH-22 took longer than planned. MH-12 had a smaller estimate because most of it was already built in the previous sprints.

- What lessons did you learn (both positive and negative) in this sprint?

Positive: after many of the issues of the last demo were about the UI, we planned dedicated UI tasks (UI Cleaning, UI manual testing and a "Refine frontend & manual testing" task for each story), and the UI came out better.

Negative: we made little use of issues to report the problems we found inside the team.

- Which improvement goals set in the previous retrospective were you able to achieve?

Better handling of conflict resolution in PRs. The frontend of each story was developed on its own branch and then merged into the story's backend branch. Whoever completed the task, often the person adding the last tests, pushed the work, opened the PR and kept checking the pipeline: the SonarCloud issues were fixed by them, as our TD strategy requires, while other problems (failing tests, conflicts) were either fixed by them or reported to whoever had done that task.

- Which ones you were not able to achieve? Why?

None: the only goal we set in the previous retrospective was achieved.

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.)

> Propose one or two

Better use of issues to spot problems inside the team. We did not use them often, although the open ones were reviewed at every scrum meeting. From now on, every problem found in a PR check, in manual testing or in someone else's task becomes an issue on our repository, assigned to the owner of the task and linked to its PR.

- One thing you are proud of as a Team!!

We are autonomous and manage our time so that everyone can work without waiting for the others: there are no bottlenecks and nobody stays stuck, as the burndown chart shows. The great coordination we reached in the last sprint has not been lost.

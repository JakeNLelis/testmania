# Project-local skills

The skill folders in `.agents/skills/` were installed for this project from the sources below. They are optional instructions, not dependencies or permission to perform side effects. The root [agent guidance](../AGENTS.md) takes precedence where they conflict. Skills are loaded according to each agent's discovery rules; restart an agent session if it does not see them. No user-level or Antigravity-global skill folders were changed.

| Collection | Source and pinned revision | Installed skills |
| --- | --- | --- |
| Engineering | [mattpocock/skills](https://github.com/mattpocock/skills/tree/9169c92c5e536f285f006f878095963b4afc675e/skills/engineering) | ask-matt, code-review, codebase-design, diagnosing-bugs, domain-modeling, grill-with-docs, implement, implement-spec, improve-codebase-architecture, pr, prototype, research, retro, setup-matt-pocock-skills, tdd, to-spec, to-tickets, triage, wayfinder, wizard |
| Web | [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance/tree/583b65a74d801452949eee62242c1e432b804b1e/skills/modern-web-guidance) | modern-web-guidance; chrome-extensions was intentionally excluded as in the supplied inventory |
| TypeScript and verification | [backnotprop/pstack](https://github.com/backnotprop/pstack/tree/16c0dd4f8ba0b3a56e73216298948df6950f2d55/skills) | create-formal-verification-skill, typescript-best-practices, principle-type-system-discipline |
| Ponytail | [DietrichGebert/ponytail v5.3.3](https://github.com/DietrichGebert/ponytail/tree/v5.3.3/skills) | ponytail, ponytail-audit, ponytail-debt, ponytail-gain, ponytail-help, ponytail-review |
| UI library selection | Supplied directly by the project owner | pick-ui-library |
| Formal verification (project-local) | Generated for Testmania (`verification/run-lifecycle/`) | verify-run-lifecycle |

Upstream license texts for the four downloaded repositories are in [`third-party-licenses/`](third-party-licenses/). The supplied custom skill is included as provided; its separate licensing terms have not been established. Testmania's own license has not yet been chosen. Check upstream licenses and local modifications before redistribution or updates.

Skills can include scripts, network requests, global installation instructions, or links to other resources. Inspect them before execution. The supplied inventory mentions other already-installed global skills; those are not part of this project installation. A local skill directory does not automatically install an agent plugin or configure Antigravity.

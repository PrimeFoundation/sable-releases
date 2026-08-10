# Third-Party Notices

Sable bundles a curated set of skill/persona definitions from the following
open-source projects. Sable's own code is separate; these are data files loaded
by the skill system.

## karpathy-skills

- Source: https://github.com/multica-ai/andrej-karpathy-skills
- License: MIT
- Files: `apps/desktop/src/skills/karpathy/*`

## agency-agents (The Agency)

- Source: https://github.com/msitarzewski/agency-agents
- License: MIT
- Files: `apps/desktop/src/skills/agency/*` (a curated subset of the full roster)

Both projects are MIT-licensed; their copyright and permission notices apply to
the bundled files. See each upstream repository for the full license text. To
add more skills or personas, drop additional `SKILL.md` / agent `.md` files into
`apps/desktop/src/skills/` — Sable's `SkillRegistry` ingests the same format.

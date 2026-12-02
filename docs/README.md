# Docs

## Design

The design docs are the source of truth for what the game is. Read [00-overview.md](design/00-overview.md) first.

| Doc | Content |
|---|---|
| [00-overview.md](design/00-overview.md) | Purpose, pillars, scope |
| [01-world-and-map.md](design/01-world-and-map.md) | Map extent, territory rules, city-states, off-map land |
| [02-nations.md](design/02-nations.md) | The 50 nations: kits and leaders |
| [03-gameplay.md](design/03-gameplay.md) | Yields, cities, movement, combat, diplomacy, victory, AI tiers, pacing: the base rules and their numbers |
| [04-tech-and-policies.md](design/04-tech-and-policies.md) | Tech tree, generic units, policies |
| [05-ui-and-controls.md](design/05-ui-and-controls.md) | HUD, camera, input, panels |
| [06-visuals.md](design/06-visuals.md) | Data sources and rendering approach |
| [07-open-questions.md](design/07-open-questions.md) | Gaps and undecided points |

## Layout

- `design/` — game design. Changes here are product decisions.
- Technical docs sit next to the code: the architecture and commands in [`CLAUDE.md`](../CLAUDE.md), the map pipeline in [`tools/pipeline/README.md`](../tools/pipeline/README.md) and its datasets in [`tools/pipeline/DATA.md`](../tools/pipeline/DATA.md).

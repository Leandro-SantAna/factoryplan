# FactoryPlan

![FactoryPlan](docs/screenshots/cover.png)

Plan your Satisfactory factories, solo or with friends.

FactoryPlan is a free desktop app (Windows) for planning factories: blueprints as a canvas of connected cards, a production planner that builds the whole chain for you, consistency checks across the workspace, trains and stations, and peer-to-peer co-op with no account and no server.

**Download:** [Releases](https://github.com/Leandro-SantAna/factoryplan/releases) page. The installed app checks for new versions when it opens and asks before updating.

> The installer is not code-signed, so Windows SmartScreen may warn on the first run: click **More info → Run anyway**.

## Features

- **Blueprint canvas**: machines, miners, splitters and stations as connected cards; recipes (alternates included), clock speeds and rates calculated from the real game data.
- **Production planner**: ask for items per minute or MW of power and it builds the chain (machines, extractors, byproducts, generators).
- **Checks**: what is missing, overflowing or misconfigured, including train routes and platforms.
- **Overview**: global balance of every item across blueprints.
- **Co-op**: invite friends with a code and edit the same workspace (Yjs + Hyperswarm, peer-to-peer).
- **Game updates**: point the app to your game folder to import the recipes of a new game version.
- **Languages**: English and Brazilian Portuguese, plus a downloadable translation file.

## Screenshots

**Blueprint canvas**: machines and logistics as connected cards, with rates from the game data.

![Blueprint canvas](docs/screenshots/canvas.png)

**Production planner**: pick a target and get the whole chain.

![Production planner](docs/screenshots/planner.png)

**Overview**: balance of every item across the workspace.

![Overview](docs/screenshots/overview.png)

**Checks**: what is missing, overflowing or misconfigured.

![Checks](docs/screenshots/checks.png)

**Trains**: stations, platforms and routes.

![Trains](docs/screenshots/trains.png)

## Development

```bash
npm install
npm run dev        # app in development mode
npm run typecheck
npm run dist       # Windows installer in release/
npm run release    # installer + GitHub Release (needs GH_TOKEN)
```

Built with Electron, React, Vite (electron-vite), React Flow, Zustand, Yjs and Hyperswarm.

## License

The code is under the [MIT License](LICENSE). Satisfactory names, icons and game data belong to Coffee Stain Studios and are not covered by it (see LICENSE).

FactoryPlan is an unofficial fan-made tool, not affiliated with or endorsed by Coffee Stain Studios.

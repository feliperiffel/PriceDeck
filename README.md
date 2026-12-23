# PriceDeck

Home Assistant app that compares grocery prices **per unit** and keeps a shared shopping list.

> Experimental. Version 0.1.0 only checks the phone camera, the Home Assistant user and the product sources.

## Install

Requires Home Assistant OS. In the **app store** (not the Marketplace), open the three dots menu,
select **Repositories** and add `https://github.com/feliperiffel/PriceDeck`.

## Development

Requires Node.js 24. Docker is needed only for the container tests.

| Command | What it does |
|---|---|
| `npm install` | Installs dependencies |
| `npm run dev` | Builds and serves the app at http://localhost:8099, only on this computer |
| `npm test` | Runs the tests |
| `npm run package` | Checks, tests, builds and assembles `release/pricedeck` |
| `bash scripts/test-container.sh` | Runs the packaged container on a network like Home Assistant's |
| `bash scripts/test-ha.sh up` | Starts a disposable Home Assistant at http://localhost:7123. `down` deletes it |

## Layout

- `pricedeck/`: Home Assistant app definition
- `repository.yaml`: lets Home Assistant add this repository by link
- `src/server/`: API, SQLite database and source connectors
- `src/web/`: React interface
- `src/shared/`: code used by both
- `docs/design-inicial.md`: design decisions and data model (Portuguese)
- `docs/instalar-no-ha.md`: safe installation guide (Portuguese)

## License

[GNU General Public License v3.0](LICENSE)

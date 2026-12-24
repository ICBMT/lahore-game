# Grand Lahore — Open World 3D

A browser open-world game on the real street map of Lahore (React, Vite, Three.js).

```bash
npm install
npm run dev      # play locally
npm run build    # single self-contained dist/index.html
```

## Code map

| File | What it does |
| --- | --- |
| `src/game/data.ts` | Map loading, road heights (`surfaceY`), road graph, GPS routing |
| `src/game/roads.ts` | Streets, markings, kerbs, flyovers, ramps, pillars, street life |
| `src/game/props.ts` | Trees, carts, dhabas, kiosks, benches, bystanders |
| `src/game/world.ts` | City streaming: buildings, parks, collisions |
| `src/game/transit.ts` | Orange Line, Metrobus, Speedo bus, railway: stations, trains, riding |
| `src/game/engine.ts` | Game loop, player, vehicles, police, missions, controls |

## Map data

`scripts/build-map.mjs` compiles raw OpenStreetMap dumps into `src/data/map.json`.
Run `node scripts/add-elevation.mjs` afterwards to add bridge heights and write
`src/data/transit.json` (it reads `scripts/osm-extra.json`). Re-running it is safe.

Map data © OpenStreetMap contributors (ODbL).

## Known simplifications

- The whole Orange Line is elevated; the real line has a short underground section in the city centre.
- Underpasses are drawn at ground level.
- The Speedo bus loop and its stops are approximations.

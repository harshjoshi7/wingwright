# Scenery data

Everything in this folder is made by [`tools/build_scenery.py`](../../tools/build_scenery.py) from open data. The MIT licence of the rest of the repository does not cover it.

| File | Made from | Licence of the source |
| --- | --- | --- |
| `field.avif`, `near.avif`, `mid.avif`, `far.avif` and their small `-quick` versions | Sentinel-2 satellite pictures; roads, runways and buildings drawn from Overture Maps | Contains modified Copernicus Sentinel data 2025, 2026; © OpenStreetMap contributors, Overture Maps Foundation (ODbL) |
| `buildings.bin` | Overture Maps, release 2026-12-16.0 | © OpenStreetMap contributors, Overture Maps Foundation, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `cover.png`, `trees.png` | ESA WorldCover 2021 v200, water also from Overture Maps | © ESA WorldCover project 2021, contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `detail.webp` | Drawn by [`tools/ground_detail.py`](../../tools/ground_detail.py): patterns of grass, soil and asphalt, no photos | MIT, like the rest of the repository |
| `height.bin` | [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) | [Attribution list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) of the elevation sources |
| Town names on the map (`../js/places.js`) | GeoNames, by way of the npm package all-the-cities 3.1.0 | © [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

`buildings.bin` is a database derived from ODbL data, so it is offered under the ODbL as well.

With an internet connection the simulator also loads close-up photos. They are not stored here. At Innsbruck they come from [basemap.at](https://basemap.at), licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the simulator removes the printed year and adjusts the colours. At the other airports they come from Esri World Imagery.

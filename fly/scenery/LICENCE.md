# Scenery data

The geographic scenery below is built with [`tools/build_scenery.py`](../../tools/build_scenery.py) using open data. The MIT licence of the rest of the repository does not cover it.

The two additional rendering maps, `ww-cumulus.png` and `ww-pavement.png`, were created procedurally for Wingwright in the Higgsfield processing environment. They contain synthetic cloud lighting and asphalt data. Neither uses photographs or the geographic datasets listed below.

The separate map `ww-relief.png` was generated locally for Wingwright from seeded mathematical noise and synthetic rock, vegetation and grass patterns. It contains no geographic samples. During flight the terrain renderer also derives a temporary shadow mask from the existing building footprints. That mask stays in memory.

| File | Made from | Licence of the source |
| --- | --- | --- |
| `field.avif`, `near.avif`, `mid.avif`, `far.avif` and their small `-quick` versions | Sentinel-2 satellite pictures; roads, runways and buildings drawn from Overture Maps | Contains modified Copernicus Sentinel data 2025, 2026; © OpenStreetMap contributors, Overture Maps Foundation (ODbL) |
| `buildings.bin` | Overture Maps, release 2026-12-16.0 | © OpenStreetMap contributors, Overture Maps Foundation, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `parked.bin` of Innsbruck, San Francisco and Gibraltar | Places, sizes and colours of cars and aircraft, found by [`tools/find_parked.py`](../../tools/find_parked.py) in the close-up photos named below the table | Innsbruck: [basemap.at](https://basemap.at), CC BY 4.0; San Francisco: USDA NAIP 2022, CDFW, CC BY; Gibraltar: PNOA 2019, © [scne.es](https://www.scne.es), CC BY 4.0 |
| `parked.bin` of Queenstown and London | Aircraft at the gates of Overture Maps, release 2026-12-16.0 | © OpenStreetMap contributors, Overture Maps Foundation, ODbL 1.0 |
| `ground.bin`, `airport.bin` | Shapes of cars, aircraft, lamps and windsocks, modelled for Wingwright with [`tools/models`](../../tools/models) | MIT, like the rest of the repository |
| `streets.bin` | Street lamps, placed by [`tools/build_streets.py`](../../tools/build_streets.py) along the roads of Overture Maps, release 2026-12-16.0. Which streets are lit, and where each lamp stands, is a rule, not data | © OpenStreetMap contributors, Overture Maps Foundation, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `cover.png`, `trees.png` | ESA WorldCover 2021 v200, water also from Overture Maps | © ESA WorldCover project 2021, contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `detail.webp` | Drawn by [`tools/ground_detail.py`](../../tools/ground_detail.py): patterns of grass, soil and asphalt, no photos | MIT, like the rest of the repository |
| `trees.webp` | Drawn by [`tools/trees.py`](../../tools/trees.py): spruces and broadleaf trees seen from eight heights, no photos | MIT, like the rest of the repository |
| `height.bin` | [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) | [Attribution list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) of the elevation sources |
| Town names on the map (`../js/places.js`) | GeoNames, by way of the npm package all-the-cities 3.1.0 | © [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

`buildings.bin` and `streets.bin` are databases derived from ODbL data, so they are offered under the ODbL as well.

With an internet connection the simulator also loads close-up photos. They are not stored here. At Innsbruck they come from [basemap.at](https://basemap.at), licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). At San Francisco they are [NAIP 2022](https://catalog.data.gov/dataset/naip-2022-60cm-california) photos of the US Department of Agriculture, served by the California Department of Fish and Wildlife, licence CC BY. At Gibraltar they come from Spain's [PNOA](https://www.idee.es/csw-codsi-idee/srv/api/records/spaignwmts_pnoa-ma) of 2019, © [scne.es](https://www.scne.es), licence CC BY 4.0. The simulator removes the year printed on the Innsbruck photos, adjusts the colours of all three, and takes out the cars and aircraft in them where it puts solid ones. At Queenstown and London they come from Esri World Imagery.

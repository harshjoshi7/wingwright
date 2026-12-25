# F-16C Block 52: aircraft and cockpit models

`f16.glb` and `cockpit.glb` are made from the FlightGear model [NikolaiVChr/f16](https://github.com/NikolaiVChr/f16), downloaded on 25 December 2026. They are under the GNU General Public License, version 2, which is in [LICENSE](LICENSE). The MIT licence of the rest of this repository does not cover these two files.

Authors of the original: Erik Hofman, Martin Schmitt, Nikolai V. Chr., Richard Harrison, Justin Nicholson, Josh Davidson and many others, each with their part in [AUTHORS.txt](AUTHORS.txt).

Changed on 25 December 2026 with the scripts in [`tools/models`](../../../tools/models): both parts converted to GLB with fewer triangles and smaller pictures. Moving parts and instruments keep their motion, now driven by this simulator. The displays, the up-front panel and the head-up display are drawn by [`fly/js/screens.js`](../../js/screens.js), not by the original code.

The numbers it flies on do not come from the FlightGear model. [`tools/ready.js`](../../../tools/ready.js) calculates them and names the source of each published value.

# Spitfire Mk IIa: aircraft and cockpit models

`spitfire.glb` and `cockpit.glb` are made from the FlightGear model [FGMEMBERS/spitfire](https://github.com/FGMEMBERS/spitfire), downloaded on 25 December 2026. They are under the GNU General Public License, version 2 or later, which is in [LICENSE](LICENSE). The MIT licence of the rest of this repository does not cover these two files.

Authors of the original: Vivian Meazza.

Changed on 25 December 2026 with the scripts in [`tools/models`](../../../tools/models): both parts converted to GLB with fewer triangles and smaller pictures. Moving parts and instruments keep their motion, now driven by this simulator. The licence is stated inside the model's own files, which come without a licence text. The text here is the standard one.

The numbers it flies on do not come from the FlightGear model. [`tools/ready.js`](../../../tools/ready.js) calculates them and names the source of each published value.

# ASK 21 glider: aircraft and cockpit models

`ask21.glb` and `cockpit.glb` are made from the FlightGear model [FGMEMBERS/ASK21](https://github.com/FGMEMBERS/ASK21), downloaded on 25 December 2026. They are under the GNU General Public License, version 2 or later, which is in [LICENSE](LICENSE). The MIT licence of the rest of this repository does not cover these two files.

Authors of the original: Heiko Schulz, Thomas Polzer, Viktor Radnai, Benedikt Wolf (D-ECHO), Gilberto Agostinho, Patrice Poly, based on a Bocian by AJ MacLeod, with fixes by Herbert Wagner and code by Anders Gidenstam.

Changed on 25 December 2026 with the scripts in [`tools/models`](../../../tools/models): both parts converted to GLB with fewer triangles and smaller pictures. Moving parts and instruments keep their motion, now driven by this simulator. The licence is stated in the model's `AUTHORS.txt`. The text here is the standard one.

The numbers it flies on do not come from the FlightGear model. [`tools/ready.js`](../../../tools/ready.js) calculates them and names the source of each published value.

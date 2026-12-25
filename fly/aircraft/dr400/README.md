# Robin DR400: aircraft and cockpit models

`dr400.glb` and `cockpit.glb` are made from the FlightGear model [FGMEMBERS/DR400](https://github.com/FGMEMBERS/DR400), downloaded on 25 December 2026. They are under the GNU General Public License, version 2, which is in [LICENSE](LICENSE). The MIT licence of the rest of this repository does not cover these two files.

Authors of the original: Emmanuel Baranger, Laurent Vromman, Laurent Hayvel, F-JJTH.

Changed on 25 December 2026 with the scripts in [`tools/models`](../../../tools/models): both parts converted to GLB with fewer triangles and smaller pictures. Moving parts and instruments keep their motion, now driven by this simulator.

The numbers it flies on do not come from the FlightGear model. [`tools/ready.js`](../../../tools/ready.js) calculates them and names the source of each published value.

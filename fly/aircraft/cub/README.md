# Piper J-3 Cub: aircraft and cockpit models

`cub.glb` and `cockpit.glb` are made from the FlightGear model [FGMEMBERS/J3Cub](https://github.com/FGMEMBERS/J3Cub), downloaded on 25 December 2026. They are under the GNU General Public License, version 3, which is in [LICENSE](LICENSE). The MIT licence of the rest of this repository does not cover these two files.

Authors of the original: David Megginson, Jim Wilson, Don Lavelle.

Changed on 25 December 2026 with the scripts in [`tools/models`](../../../tools/models): both parts converted to GLB with fewer triangles and smaller pictures. Moving parts and instruments keep their motion, now driven by this simulator. The cabin is part of `cub.glb`, so `cockpit.glb` is nearly empty.

The numbers it flies on do not come from the FlightGear model. [`tools/ready.js`](../../../tools/ready.js) calculates them and names the source of each published value.

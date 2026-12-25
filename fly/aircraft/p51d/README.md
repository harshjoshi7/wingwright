# P-51D Mustang: aircraft and cockpit models

`p51d.glb` and `cockpit.glb` are made from the FlightGear model [zaretto/p51d](https://github.com/zaretto/p51d), downloaded on 25 December 2026. They are under the GNU General Public License, version 2, which is in [LICENSE](LICENSE). The MIT licence of the rest of this repository does not cover these two files.

Authors of the original: Jim Wilson, Jon Berndt, Hal V. Engel, onox.

Changed on 25 December 2026 with the scripts in [`tools/models`](../../../tools/models): both parts converted to GLB with fewer triangles and smaller pictures. Moving parts and instruments keep their motion, now driven by this simulator.

The numbers it flies on do not come from the FlightGear model. [`tools/ready.js`](../../../tools/ready.js) calculates them and names the source of each published value.

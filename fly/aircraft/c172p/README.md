# Cessna 172P: aircraft and cockpit models

`c172p.glb` and `cockpit.glb` are made from the FlightGear model [c172p-team/c172p](https://github.com/c172p-team/c172p), downloaded on 25 December 2026. They are under the GNU General Public License, version 2, which is in [LICENSE](LICENSE). The MIT licence of the rest of this repository does not cover these two files.

Authors of the original: David Megginson, Gilberto Agostinho, Wayne Bragg, Juan Vera del Campo, onox, thevirtualfer, Daniel Dubreuil, Jonathan Redpath, Jonathan Schellhase, Tuomas Kuosmanen, Anders Gidenstam, Waldo Kitty, algefaen, Horacio, D-ECHO, Jarl Arntzen, Benedikt Hallinger, Sascha Reißner, Josh Davidson.

Changed on 25 December 2026 with the scripts in [`tools/models`](../../../tools/models): both parts converted to GLB with fewer triangles and smaller pictures. Moving parts and instruments keep their motion, now driven by this simulator. The pilot is the figure from [FlightGear's shared files](https://gitlab.com/flightgear/fgdata), also under the GPL. The registration is painted over.

The numbers it flies on do not come from the FlightGear model. [`tools/ready.js`](../../../tools/ready.js) calculates them and names the source of each published value.

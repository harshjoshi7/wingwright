# A320-200: aircraft and cockpit models

`a320.glb` and `cockpit.glb` are made from the FlightGear model [legoboyvdlp/A320-family](https://github.com/legoboyvdlp/A320-family), downloaded on 25 December 2026. They are under the GNU General Public License, version 2, which is in [LICENSE](LICENSE). The MIT licence of the rest of this repository does not cover these two files.

Authors of the original: Josh Davidson, Jonathan Redpath, merspieler, Matthew Maring, Thorsten Herrmann, Semir Gebran.

Changed on 25 December 2026 with the scripts in [`tools/models`](../../../tools/models): both parts converted to GLB with fewer triangles and smaller pictures. Moving parts and instruments keep their motion, now driven by this simulator. The factory primer is repainted in white, grey and blue, and the registration is painted over. On 31 December 2026 the nose cone was painted in one colour, and [`fly/js/fgmodel.js`](../../js/fgmodel.js) puts dark glass into the windscreen openings, which are empty in the model. The displays are drawn by [`fly/js/screens.js`](../../js/screens.js), not by the original code.

The numbers it flies on do not come from the FlightGear model. [`tools/ready.js`](../../../tools/ready.js) calculates them and names the source of each published value.

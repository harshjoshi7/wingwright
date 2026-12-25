# C-101 aircraft and cockpit models

The two `.glb` files here come from [OpenC101](https://github.com/flt-acdesign/OpenC101) by flt-acdesign, commit `f4d4f15` of 21 December 2026. They are under the GNU Affero General Public License, version 3, which is in [LICENSE](LICENSE). The MIT licence of the rest of this repository does not cover this folder.

| File | Made from | Changes |
| --- | --- | --- |
| `c101.glb` | `Model/CASA_C101EB_Aguila_1.glb` | about 100,000 triangles, pictures at most 2,048 pixels wide, compressed |
| `cockpit.glb` | `Model/Cockpit/C101_Instruments.glb` | about 88,000 triangles, pictures at most 4,096 pixels wide, compressed |

The changes were made on 25 December 2026 with [`tools/c101_model.mjs`](../../../tools/c101_model.mjs). Run it on the original files to get these two again. Names and animations are the same as in the originals.

The numbers the aircraft flies on are not from OpenC101. [`tools/c101.js`](../../../tools/c101.js) calculates them and names the source of every published value.

/* Packs one converted aircraft for the browser: shared data merged, fewer triangles, quantised and compressed. node pack.mjs in.glb out.glb triangles [error] */
import { NodeIO } from "@gltf-transform/core"; import { ALL_EXTENSIONS } from "@gltf-transform/extensions"; import { weld, simplify, dedup, prune, meshopt } from "@gltf-transform/functions"; import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
await MeshoptEncoder.ready; await MeshoptSimplifier.ready; const [, , src, dst, most, err = "0.0006"] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder }), d = await io.read(src);
const count = () => { let t = 0; d.getRoot().listMeshes().forEach(m => m.listPrimitives().forEach(p => { t += p.getIndices().getCount() / 3; })); return t; }, before = count(), ratio = Math.min(1, +most / before);
// picture positions are kept only where a picture is, now or drawn by the page (a display)
d.getRoot().listMeshes().forEach(m => m.listPrimitives().forEach(p => { const t = p.getMaterial(), x = t && (t.getBaseColorTexture() || t.getEmissiveTexture() || t.getExtras().screen); if (!x && p.getAttribute("TEXCOORD_0")) p.setAttribute("TEXCOORD_0", null); }));
await d.transform(dedup(), weld(), ...(ratio < 1 ? [simplify({ simplifier: MeshoptSimplifier, ratio, error: +err })] : []), prune({ keepExtras: true, keepAttributes: true, keepLeaves: false, keepSolidTextures: true }), meshopt({ encoder: MeshoptEncoder, level: "high", quantizationVolume: "scene", quantizePosition: 16 }));
await io.write(dst, d); console.log(dst.split("/").slice(-2).join("/"), before, "->", count());

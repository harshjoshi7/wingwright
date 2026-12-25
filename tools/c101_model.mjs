/*
 * Shrinks a model of OpenC101 for the browser: fewer triangles, WebP pictures, compressed geometry. Node names and animations stay.
 * Run in a folder with: npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
 *   node c101_model.mjs CASA_C101EB_Aguila_1.glb c101.glb 2048
 *   node c101_model.mjs C101_Instruments.glb cockpit.glb 4096
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [, , from, to, size = '2048'] = process.argv;
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(from);
await doc.transform(
  dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.05, error: 0.0005 }), prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [+size, +size], quality: 82 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);
await io.write(to, doc);

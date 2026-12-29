// Light copies of the hand and the dog for phones: textures at most 1024 px, JPEG (normal maps stay PNG-free JPEG too), vertices quantized.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { textureCompress, quantize, prune, dedup, resample } from '@gltf-transform/functions';
import sharp from 'sharp';
const [src, out, size] = process.argv.slice(2); const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const d = await io.read(src);
await d.transform(resample(), prune(), dedup(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [+size || 1024, +size || 1024], quality: 80 }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
await io.write(out, d); console.log(out);

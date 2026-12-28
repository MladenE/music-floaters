// Bundles only the parts of three.js that scene.js uses: npm run build:three (after changing the list or the version)
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../node_modules/three/package.json', import.meta.url)));
await build({
  stdin: {
    resolveDir: new URL('..', import.meta.url).pathname,
    contents: `
export {
  AmbientLight, BoxGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight, DoubleSide, ExtrudeGeometry, Group,
  Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PMREMGenerator, PerspectiveCamera,
  PlaneGeometry, RepeatWrapping, SRGBColorSpace, Scene, MeshBasicMaterial, Shape, WebGLRenderer,
} from 'three';
export { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';`,
  },
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  legalComments: 'none',
  banner: { js: `/* three.js ${version}, MIT licence, Copyright 2010-present three.js authors, https://threejs.org/license */` },
  outfile: new URL('../public/vendor/three.js', import.meta.url).pathname,
});

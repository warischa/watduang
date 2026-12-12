// Exercise the production camera, jaw transforms and raycaster without a WebGL context.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { sliceBlock } from '../_dom-stub.mjs';

const source = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
const classes = ['function getToothConfig(playerCount)', 'class GameScene', 'class Crocodile']
  .map(header => {
    const block = sliceBlock(source, header);
    assert.ok(block, header);
    return block;
  });
const load = new Function('THREE', 'window',
  classes.join('\n') + '\nreturn { GameScene, Crocodile, getToothConfig };');

function board(width, viewportHeight, seats) {
  const compact = viewportHeight <= 500 && width / viewportHeight >= 1.6;
  const { GameScene, Crocodile, getToothConfig } = load(THREE, { matchMedia: () => ({ matches: compact }) });
  const top = 56;
  const rect = { left: 0, top, width, height: viewportHeight - top };
  const view = Object.assign(Object.create(GameScene.prototype), {
    container: { getBoundingClientRect: () => rect },
    width, height: rect.height,
    camera: new THREE.PerspectiveCamera(42, width / rect.height, 0.1, 50),
    cameraLookAt: new THREE.Vector3(),
    baseCameraPos: new THREE.Vector3(),
    pointer: new THREE.Vector2(),
    raycaster: new THREE.Raycaster(),
  });
  const scene = new THREE.Scene();
  scene.userData.lite = true;
  const croc = new Crocodile(scene);
  croc.setupTeeth(getToothConfig(seats));
  view.updateCameraFraming();
  view.camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  function centre(id) {
    const p = croc.getWorldPositionOfTooth(id).project(view.camera);
    return [(p.x + 1) * width / 2, top + (1 - p.y) * rect.height / 2];
  }
  const pick = (x, y) => view.raycastTeeth(x, y, croc.getHitMeshes());
  return { croc, centre, pick, scene };
}

for (const [width, height, seats] of [[320, 568, 5], [390, 844, 4], [1280, 800, 3], [844, 390, 6]]) {
  test(`visible crowns select their own tooth at ${width}x${height} with ${seats} seats`, () => {
    const { croc, centre, pick } = board(width, height, seats);
    assert.ok(croc.teethMap.size >= 16);
    for (const id of croc.teethMap.keys()) {
      const [x, y] = centre(id);
      assert.ok(x > 6 && x < width - 6 && y > 62 && y < height - 6, id);
      for (const [dx, dy] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]]) {
        assert.equal(pick(x + dx, y + dy), id, `${id} at offset ${dx}, ${dy}`);
      }
    }
  });
}

test('a resolved slot cannot redirect a tap to a neighbour, and is playable after reset', () => {
  const { croc, centre, pick, scene } = board(320, 568, 5);
  const point = centre('upper_0');
  const tooth = croc.teethMap.get('upper_0');
  tooth.animState = 'resolved';
  tooth.group.position.y -= 2;
  tooth.group.visible = false;
  scene.updateMatrixWorld(true);
  assert.equal(pick(...point), null);
  assert.equal(pick(...centre('upper_1')), 'upper_1');
  croc.resetAll();
  scene.updateMatrixWorld(true);
  assert.equal(pick(...point), 'upper_0');
});

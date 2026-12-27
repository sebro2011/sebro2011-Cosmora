import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { applyCameraVoiceAction, subscribeToCameraVoiceActions } from '../src/lib/cameraCommands.js';

function emit(target, action) {
  const event = new Event('nasa-camera-action');
  Object.defineProperty(event, 'detail', { value: { action } });
  target.dispatchEvent(event);
}

function createControls(position) {
  const camera = { position };
  let updates = 0;
  return {
    controls: {
      object: camera,
      target: new Vector3(),
      minDistance: 4,
      maxDistance: 32,
      update() { updates += 1; },
    },
    getUpdates: () => updates,
  };
}

test('camera voice commands toggle rotation and invoke the existing reset handler', () => {
  let rotations = 0;
  let resets = 0;
  const callbacks = {
    onToggleRotation: () => { rotations += 1; },
    onReset: () => { resets += 1; },
  };
  assert.equal(applyCameraVoiceAction('rotate', callbacks), true);
  assert.equal(applyCameraVoiceAction('reset', callbacks), true);
  assert.equal(rotations, 1);
  assert.equal(resets, 1);
  assert.equal(applyCameraVoiceAction('unknown', callbacks), false);
  assert.equal(applyCameraVoiceAction('zoom_in', callbacks), false);
});

test('zoom commands preserve orbit direction and respect OrbitControls distance limits', () => {
  for (const [action, initial, expected] of [
    ['zoom_in', 10, 8.5],
    ['zoom_out', 10, 11.5],
    ['zoom_in', 4, 4],
    ['zoom_out', 32, 32],
  ]) {
    const { controls, getUpdates } = createControls(new Vector3(0, 0, initial));
    const originalDirection = controls.object.position.clone().normalize();
    assert.equal(applyCameraVoiceAction(action, { controls }), true);
    assert.ok(Math.abs(controls.object.position.length() - expected) < 1e-8);
    assert.ok(controls.object.position.clone().normalize().distanceTo(originalDirection) < 1e-8);
    assert.equal(getUpdates(), 1);
  }
});

test('camera event subscription reads current controls and removes its listener on cleanup', () => {
  const target = new EventTarget();
  const { controls, getUpdates } = createControls(new Vector3(0, 0, 10));
  let currentControls = null;
  let resets = 0;
  const unsubscribe = subscribeToCameraVoiceActions(
    target,
    () => currentControls,
    { onReset: () => { resets += 1; } },
  );

  emit(target, 'zoom_in');
  assert.equal(getUpdates(), 0, 'actions are ignored before the lab controls mount');
  currentControls = controls;
  emit(target, 'zoom_in');
  assert.equal(getUpdates(), 1);
  assert.ok(Math.abs(controls.object.position.length() - 8.5) < 1e-8);
  emit(target, 'reset');
  assert.equal(resets, 1);

  unsubscribe();
  emit(target, 'zoom_out');
  emit(target, 'reset');
  assert.equal(getUpdates(), 1);
  assert.equal(resets, 1);
});

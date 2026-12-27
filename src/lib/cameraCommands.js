/**
 * Apply a voice camera command to the active OrbitControls instance.
 * Rotation and reset use their existing UI callbacks; zoom moves the camera
 * along its current view vector so the user's orbit direction is preserved.
 */
export function applyCameraVoiceAction(action, { controls, onToggleRotation, onReset } = {}) {
  if (action === 'rotate') {
    onToggleRotation?.();
    return true;
  }
  if (action === 'reset') {
    onReset?.();
    return true;
  }
  if (action !== 'zoom_in' && action !== 'zoom_out') return false;

  const camera = controls?.object;
  if (!controls || !camera) return false;
  const offset = camera.position.clone().sub(controls.target);
  const distance = offset.length();
  if (!distance) return false;

  const minDistance = controls.minDistance ?? 4;
  const maxDistance = controls.maxDistance ?? 32;
  const nextDistance = Math.min(
    maxDistance,
    Math.max(minDistance, distance * (action === 'zoom_in' ? 0.85 : 1.15)),
  );
  offset.setLength(nextDistance);
  camera.position.copy(controls.target).add(offset);
  controls.update();
  return true;
}

/** Subscribe to the existing nasa-camera-action event used by Explore. */
export function subscribeToCameraVoiceActions(target, getControls, callbacks = {}) {
  const onVoiceCameraAction = (event) => {
    applyCameraVoiceAction(event.detail?.action, {
      ...callbacks,
      controls: getControls?.(),
    });
  };
  target.addEventListener('nasa-camera-action', onVoiceCameraAction);
  return () => target.removeEventListener('nasa-camera-action', onVoiceCameraAction);
}

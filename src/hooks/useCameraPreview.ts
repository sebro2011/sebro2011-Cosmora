import { useCallback, useEffect, useRef, useState } from 'react';

type CameraStatus = 'idle' | 'requesting' | 'active' | 'denied' | 'unsupported' | 'error';

/** Local-only preview shared by the sky map and spacecraft viewer. No automatic requests. */
export function useCameraPreview() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [isTorchSupported, setIsTorchSupported] = useState(false);
  const [isTorchOn, setIsTorchOn] = useState(false);

  const stopCamera = useCallback(() => {
    // A permission prompt may resolve after exit, unmount, or a lens switch.
    generation.current += 1;
    cameraStreamRef.current?.getTracks().forEach(track => track.stop());
    cameraStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setIsTorchSupported(false);
    setIsTorchOn(false);
    setCameraStatus('idle');
  }, []);

  const startCamera = useCallback(async (facingMode: 'environment' | 'user' = 'environment') => {
    stopCamera();
    const request = generation.current;
    if (!navigator.mediaDevices?.getUserMedia || window.isSecureContext === false) {
      setCameraStatus('unsupported');
      return;
    }
    setCameraStatus('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      const video = videoRef.current;
      if (request !== generation.current || !video) {
        stream.getTracks().forEach(track => track.stop());
        if (request === generation.current) setCameraStatus('idle');
        return;
      }
      cameraStreamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState === 'ended') throw new Error('Camera ended');
      track.addEventListener?.('ended', () => {
        if (request !== generation.current) return;
        stopCamera();
        setCameraStatus('error');
      }, { once: true });
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      if (request !== generation.current) return;
      try {
        const capabilities = track.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean };
        setIsTorchSupported(Boolean(capabilities?.torch));
      } catch { /* Some cameras stream without exposing capabilities. */ }
      setCameraStatus('active');
    } catch (error) {
      if (request !== generation.current) return;
      stopCamera();
      const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setCameraStatus('denied');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
        setCameraStatus('unsupported');
      } else setCameraStatus('error');
    }
  }, [stopCamera]);

  useEffect(() => {
    const hide = () => { if (document.hidden) stopCamera(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', stopCamera);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', stopCamera);
      stopCamera();
    };
  }, [stopCamera]);

  return {
    videoRef, cameraStreamRef, cameraStatus, isCameraActive: cameraStatus === 'active',
    startCamera, stopCamera, isTorchSupported, isTorchOn, setIsTorchOn
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { TopBar } from '../components/Chrome';
import { Icon, PlacementIllustration } from '../components/Illustrations';
import { requestMotionPermission, type CameraCapture } from '../counter/capture';
import { CONFIG } from '../config';
import { unlockAudio } from '../voice';

type CamState = 'starting' | 'ready' | 'error';

export function SetupScreen({
  camera,
  onStart,
  onPractice,
  onTapFallback,
  onUseVideo,
  videoError,
  onBack,
}: {
  camera: CameraCapture;
  onStart: (info: { dark: boolean; motionGranted: boolean }) => void;
  onPractice: (kind: 'normal' | 'fast') => void;
  onTapFallback: () => void;
  onUseVideo: (file: File) => void;
  videoError: 'short' | 'unreadable' | null;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [camState, setCamState] = useState<CamState>('starting');
  const [brightness, setBrightness] = useState<number | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [motionNote, setMotionNote] = useState(false);

  const startCamera = useCallback(
    async (face: 'environment' | 'user' = 'environment') => {
      setCamState('starting');
      setBrightness(null);
      try {
        const v = videoRef.current;
        if (!v) throw new Error('no_video');
        await camera.start(v, face);
        setFacing(face);
        setTorchOn(camera.torchOn);
        setTorchSupported(camera.torchSupported());
        setCamState('ready');
      } catch {
        setCamState('error');
        setTorchSupported(false);
      }
    },
    [camera],
  );

  useEffect(() => {
    void startCamera('environment');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (camState !== 'ready') return;
    const id = window.setInterval(() => {
      const b = camera.measureBrightness();
      if (b !== null) setBrightness(b);
    }, 600);
    return () => window.clearInterval(id);
  }, [camState, camera]);

  const lowThreshold = CONFIG.quality.tooDark.meanBrightnessMin + 8;
  const tooDark = brightness !== null && brightness < lowThreshold;

  const handleStart = async () => {
    if (busy) return;
    setBusy(true);
    // These two calls must happen inside the tap gesture (iOS permissions + audio unlock).
    unlockAudio();
    const motionGranted = await requestMotionPermission();
    if (!motionGranted) setMotionNote(true);
    if (tooDark && torchSupported && !camera.torchOn) {
      try {
        const ok = await camera.setTorch(true);
        if (ok) setTorchOn(true);
      } catch {
        /* ignore */
      }
    }
    setBusy(false);
    onStart({ dark: tooDark, motionGranted });
  };

  const toggleTorch = async () => {
    const next = !torchOn;
    const ok = await camera.setTorch(next);
    if (ok) setTorchOn(next);
    else setTorchSupported(false);
  };

  const switchCamera = async () => {
    const next = facing === 'environment' ? 'user' : 'environment';
    await startCamera(next);
  };

  return (
    <div className="screen setup-screen">
      <TopBar title={t('setup.title')} onBack={onBack} />

      <div className="placement-card">
        <PlacementIllustration />
        <div className="tip-row">
          <span className="chip">
            <Icon name="pin" size={14} />
            {t('setup.tip1')}
          </span>
          <span className="chip">
            <Icon name="baby" size={14} />
            {t('setup.tip2')}
          </span>
          <span className="chip">
            <Icon name="torch" size={14} />
            {t('setup.tip3')}
          </span>
        </div>
      </div>

      <div className="preview-wrap">
        <div className={`preview-frame ${camState === 'ready' ? 'is-ready' : ''}`}>
          <video ref={videoRef} className="preview-video" muted playsInline autoPlay />
          {camState === 'starting' && (
            <div className="preview-overlay">
              <span className="spinner" />
              <span>{t('setup.cameraStarting')}</span>
            </div>
          )}
          {camState === 'error' && (
            <div className="preview-overlay preview-error">
              <Icon name="warning" size={30} />
              <span>{t('setup.cameraError')}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void startCamera(facing)}>
                <Icon name="refresh" size={16} />
                {t('setup.retryCamera')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onTapFallback}>
                <Icon name="hand" size={16} />
                {t('setup.practiceTap')}
              </button>
            </div>
          )}
          {camState === 'ready' && (
            <>
              <div className="framing-box" aria-hidden="true">
                <span className="corner tl" />
                <span className="corner tr" />
                <span className="corner bl" />
                <span className="corner br" />
              </div>
              <div className="framing-label">{t('setup.framing')}</div>
            </>
          )}
        </div>

        <div className="preview-chips">
          {camState === 'ready' && brightness !== null && (
            <span className={`chip ${tooDark ? 'chip--amber' : 'chip--teal'}`}>
              <Icon name={tooDark ? 'moon' : 'check'} size={14} />
              {tooDark ? t('setup.lightLow') : t('setup.lightOk')}
            </span>
          )}
          {camState === 'ready' && torchSupported && (
            <button type="button" className={`chip chip--btn ${torchOn ? 'chip--teal' : ''}`} onClick={() => void toggleTorch()}>
              <Icon name="torch" size={14} />
              {torchOn ? t('setup.torchOff') : t('setup.torchOn')}
            </button>
          )}
          {camState === 'ready' && (
            <button type="button" className="chip chip--btn" onClick={() => void switchCamera()}>
              <Icon name="switch" size={14} />
              {t('setup.switchCamera')}
            </button>
          )}
        </div>
      </div>

      {motionNote && (
        <p className="motion-note">
          <Icon name="shake" size={15} /> {t('setup.motionNote')}
        </p>
      )}

      <div className="choice-row">
        <button
          type="button"
          className="choice choice--primary"
          disabled={camState !== 'ready' || busy}
          onClick={() => void handleStart()}
        >
          <span className="choice-icon">
            <Icon name="camera" size={32} />
          </span>
          <strong>{t('setup.useCamera')}</strong>
        </button>
        <label className="choice">
          <span className="choice-icon">
            <Icon name="upload" size={32} />
          </span>
          <strong>{t('setup.useVideo')}</strong>
          <input
            type="file"
            accept="video/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onUseVideo(file);
            }}
          />
        </label>
      </div>

      {videoError && (
        <div className="error-box" role="alert">
          <Icon name="warning" size={18} />
          <span>{t(videoError === 'short' ? 'setup.videoShort' : 'setup.videoUnreadable')}</span>
        </div>
      )}

      <details className="practice">
        <summary>
          <Icon name="wave" size={16} />
          {t('setup.practiceTitle')}
        </summary>
        <p className="practice-hint">{t('setup.practiceHint')}</p>
        <div className="practice-buttons">
          <button type="button" className="btn btn-tonal btn-sm" onClick={() => onPractice('normal')}>
            {t('setup.practiceNormal')}
          </button>
          <button type="button" className="btn btn-tonal btn-sm" onClick={() => onPractice('fast')}>
            {t('setup.practiceFast')}
          </button>
        </div>
      </details>

      <button type="button" className="link-btn tap-fallback-link" onClick={onTapFallback}>
        <Icon name="hand" size={16} />
        {t('setup.tapFallback')}
      </button>
    </div>
  );
}

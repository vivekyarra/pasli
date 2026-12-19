/**
 * Validation recorder (#/validate) — for testers, not for parents.
 *
 * A consenting adult lies under a blanket and breathes in time with the audio
 * pacer; the phone counts exactly as it does for a baby, and each run is logged
 * against the pacer rate. Only numbers are stored (in this browser); no video.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from '../components/Chrome';
import { Icon } from '../components/Illustrations';
import { CameraCapture, requestMotionPermission } from '../counter/capture';
import { CountingScreen, type CountingOutput } from './Counting';

const KEY = 'pasli.validation.v1';
const RATES = [20, 30, 40, 50, 60];
const CONDITIONS = ['Bright room', 'Dim room + torch', 'Thick razai'];

interface Row {
  at: string;
  condition: string;
  referenceBpm: number;
  status: 'ok' | 'refused';
  rate: number | null;
  reason: string | null;
  freqRate: number | null;
  timeRate: number | null;
  bandConcentration: number | null;
  phaseCoherence: number | null;
}

function load(): Row[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]') as Row[];
  } catch {
    return [];
  }
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function summarise(rows: Row[]) {
  const ok = rows.filter((r) => r.status === 'ok' && r.rate !== null);
  const errs = ok.map((r) => Math.abs((r.rate as number) - r.referenceBpm));
  return {
    runs: rows.length,
    accepted: ok.length,
    refusedPct: rows.length ? Math.round((100 * (rows.length - ok.length)) / rows.length) : 0,
    mae: errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : null,
    within2: errs.length ? Math.round((100 * errs.filter((e) => e <= 2).length) / errs.length) : null,
    worst: errs.length ? Math.max(...errs) : null,
  };
}

export function ValidateScreen({ onBack }: { onBack: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const camRef = useRef<CameraCapture | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const [camOk, setCamOk] = useState<'starting' | 'ready' | 'error'>('starting');
  const [running, setRunning] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const [bpm, setBpm] = useState(30);
  const [condition, setCondition] = useState(CONDITIONS[0]);
  const [pacer, setPacer] = useState(false);
  const [torch, setTorch] = useState(false);
  const [rows, setRows] = useState<Row[]>(load);

  if (!camRef.current) {
    try {
      camRef.current = new CameraCapture();
    } catch {
      /* no canvas */
    }
  }

  // (Re)attach the camera preview whenever we are not counting.
  useEffect(() => {
    if (running) return;
    const cam = camRef.current;
    const v = videoRef.current;
    if (!cam || !v) {
      setCamOk('error');
      return;
    }
    let cancelled = false;
    setCamOk('starting');
    cam
      .start(v, 'environment')
      .then(() => {
        if (!cancelled) setCamOk('ready');
      })
      .catch(() => {
        if (!cancelled) setCamOk('error');
      });
    return () => {
      cancelled = true;
    };
  }, [running]);

  useEffect(
    () => () => {
      camRef.current?.dispose();
      void audioRef.current?.close();
    },
    [],
  );

  // Audio pacer: a high beep to breathe in, a low beep to breathe out.
  useEffect(() => {
    if (!pacer) return;
    const ctx = audioRef.current;
    if (!ctx) return;
    const period = 60 / bpm;
    let next = ctx.currentTime + 0.1;
    const beep = (at: number, hz: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.2);
    };
    const id = window.setInterval(() => {
      while (next < ctx.currentTime + 0.6) {
        beep(next, 740);
        beep(next + period / 2, 440);
        next += period;
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [pacer, bpm]);

  const togglePacer = () => {
    if (!audioRef.current) {
      const AC =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioRef.current = new AC();
    }
    void audioRef.current.resume();
    setPacer((p) => !p);
  };

  const start = async () => {
    await requestMotionPermission();
    setRunKey((k) => k + 1);
    setRunning(true);
  };

  const onComplete = useCallback(
    (out: CountingOutput) => {
      const a = out.analysis;
      const row: Row = {
        at: new Date().toISOString(),
        condition,
        referenceBpm: bpm,
        status: a && a.status === 'ok' ? 'ok' : 'refused',
        rate: a?.rate ?? null,
        reason: a ? a.reason : 'worker_error',
        freqRate: a?.freqRate ?? null,
        timeRate: a?.timeRate ?? null,
        bandConcentration: a?.bandConcentration ?? null,
        phaseCoherence: a?.phaseCoherence ?? null,
      };
      setRows((prev) => {
        const next = [...prev, row];
        localStorage.setItem(KEY, JSON.stringify(next));
        return next;
      });
      setRunning(false);
    },
    [bpm, condition],
  );

  const stats = useMemo(() => summarise(rows), [rows]);

  const exportCsv = () => {
    const head =
      'at,condition,reference_bpm,status,measured_bpm,refusal_reason,freq_bpm,time_bpm,band_concentration,phase_coherence';
    const body = rows
      .map((r) =>
        [
          r.at,
          r.condition,
          r.referenceBpm,
          r.status,
          r.rate ?? '',
          r.reason ?? '',
          r.freqRate ?? '',
          r.timeRate ?? '',
          r.bandConcentration ?? '',
          r.phaseCoherence ?? '',
        ].join(','),
      )
      .join('\n');
    download('pasli-validation.csv', `${head}\n${body}\n`, 'text/csv');
  };

  const exportMarkdown = () => {
    let md =
      '| Condition | Runs | Accepted | Refused | Mean abs error | Within ±2 | Worst error |\n|---|---:|---:|---:|---:|---:|---:|\n';
    const groups = [...new Set(rows.map((r) => r.condition))];
    for (const g of [...groups, 'All']) {
      const s = summarise(g === 'All' ? rows : rows.filter((r) => r.condition === g));
      md += `| ${g} | ${s.runs} | ${s.accepted} | ${s.refusedPct}% | ${s.mae === null ? '—' : s.mae.toFixed(2)} | ${s.within2 === null ? '—' : `${s.within2}%`} | ${s.worst ?? '—'} |\n`;
    }
    download('pasli-validation.md', md, 'text/markdown');
  };

  if (running && camRef.current) {
    return (
      <CountingScreen
        key={runKey}
        camera={camRef.current}
        practice={null}
        onComplete={onComplete}
        onCancel={() => setRunning(false)}
      />
    );
  }

  return (
    <div className="screen validate-screen">
      <TopBar title="Validation recorder" onBack={onBack} />
      <p className="validate-intro">
        For testers. A consenting adult lies under a blanket and breathes with the beeps (high = in, low = out). Prop the
        phone about 30 cm away, start the pacer, wait a few breaths, then start a run. Only numbers are saved, in this
        browser.
      </p>

      <div className="validate-preview">
        <video ref={videoRef} muted playsInline />
        {camOk !== 'ready' && (
          <div className="validate-preview-msg">
            {camOk === 'starting' ? <span className="spinner" /> : 'Camera did not open. Allow camera access and reload.'}
          </div>
        )}
      </div>

      <div className="validate-field">
        <span>Pacer rate (breaths per minute)</span>
        <div className="validate-pills">
          {RATES.map((r) => (
            <button key={r} type="button" className={`pill${bpm === r ? ' on' : ''}`} onClick={() => setBpm(r)}>
              {r}
            </button>
          ))}
        </div>
      </div>
      <div className="validate-field">
        <span>Condition</span>
        <div className="validate-pills">
          {CONDITIONS.map((c) => (
            <button
              key={c}
              type="button"
              className={`pill${condition === c ? ' on' : ''}`}
              onClick={() => setCondition(c)}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="validate-actions">
        <button type="button" className={`btn ${pacer ? 'btn-tonal' : 'btn-ghost'}`} onClick={togglePacer}>
          <Icon name="volume" size={18} />
          <span>{pacer ? `Pacer on · ${bpm}/min` : 'Start pacer'}</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={async () => {
            const ok = await camRef.current?.setTorch(!torch);
            if (ok) setTorch(!torch);
          }}
        >
          <span>{torch ? 'Torch off' : 'Torch on'}</span>
        </button>
      </div>
      <button type="button" className="btn btn-primary btn-lg" disabled={camOk !== 'ready'} onClick={() => void start()}>
        <Icon name="wave" size={22} />
        <span>Start 30-second run</span>
      </button>

      <div className="validate-stats">
        <div>
          <strong>{stats.runs}</strong>
          <small>runs</small>
        </div>
        <div>
          <strong>{stats.mae === null ? '—' : stats.mae.toFixed(2)}</strong>
          <small>mean abs error</small>
        </div>
        <div>
          <strong>{stats.within2 === null ? '—' : `${stats.within2}%`}</strong>
          <small>within ±2</small>
        </div>
        <div>
          <strong>{stats.refusedPct}%</strong>
          <small>refused</small>
        </div>
      </div>

      {rows.length > 0 && (
        <>
          <div className="validate-table-wrap">
            <table className="validate-table">
              <thead>
                <tr>
                  <th>Condition</th>
                  <th>Ref</th>
                  <th>Got</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((r) => (
                  <tr key={r.at} className={r.status === 'ok' ? '' : 'refused'}>
                    <td>{r.condition}</td>
                    <td>{r.referenceBpm}</td>
                    <td>{r.rate ?? '—'}</td>
                    <td>
                      {r.status === 'ok'
                        ? `±${Math.abs((r.rate as number) - r.referenceBpm)}`
                        : (r.reason ?? 'refused')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="validate-actions">
            <button type="button" className="btn btn-tonal" onClick={exportCsv}>
              Download CSV
            </button>
            <button type="button" className="btn btn-tonal" onClick={exportMarkdown}>
              Download table
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                if (window.confirm('Clear all recorded runs on this phone?')) {
                  localStorage.removeItem(KEY);
                  setRows([]);
                }
              }}
            >
              Clear
            </button>
          </div>
        </>
      )}
    </div>
  );
}

#!/usr/bin/env python3
"""Turn AIR-125 infant videos into what the phone sees: 160x120 gray frames at 15 fps.

AIR-125 (Manne et al., 2023; redistributed with AIR-400, Song et al., WACV 2026) is a
public set of infant videos with hand-annotated breathing signals:
https://github.com/michaelwwan/air-400

Usage:
    python validation/air125/extract.py <path to unzipped AIR_125> <output dir>

For each `<subject>/<n>.mp4` + `<n>.hdf5` this writes
    <out>/<subject>_<n>.bin    uint8 frames, 160*120 bytes each, 15 fps
    <out>/<subject>_<n>.json   frame count, fps, and the annotated breathing signal

Nothing from the dataset is copied into this repository; only the scores are.
Run with `python -I` when the dataset directory is untrusted.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import cv2
import h5py
import numpy as np

W, H, FPS = 160, 120, 15.0


def read_annotation(path: Path) -> dict:
    out: dict = {}
    with h5py.File(path, "r") as f:
        def visit(name, obj):
            if isinstance(obj, h5py.Dataset):
                arr = np.asarray(obj)
                if arr.size and np.issubdtype(arr.dtype, np.number):
                    out[name] = arr.astype(float).ravel()
        f.visititems(visit)
    return out


def main() -> int:
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    dst.mkdir(parents=True, exist_ok=True)
    videos = sorted(src.rglob("*.mp4"))
    print(f"{len(videos)} videos")
    for mp4 in videos:
        ann_path = mp4.with_suffix(".hdf5")
        if not ann_path.exists():
            continue
        cap = cv2.VideoCapture(str(mp4))
        src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        n_src = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        frames = []
        next_t = 0.0
        i = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            t = i / src_fps
            i += 1
            if t + 1e-9 < next_t:
                continue
            next_t += 1.0 / FPS
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            # INTER_AREA averages source pixels, like a browser drawing a video to a small canvas
            frames.append(cv2.resize(gray, (W, H), interpolation=cv2.INTER_AREA))
        cap.release()
        if len(frames) < int(10 * FPS):
            continue
        name = f"{mp4.parent.name}_{mp4.stem}"
        np.stack(frames).astype(np.uint8).tofile(dst / f"{name}.bin")
        ann = read_annotation(ann_path)
        meta = {
            "name": name,
            "frames": len(frames),
            "fps": FPS,
            "sourceFps": src_fps,
            "sourceFrames": n_src,
            "durationSec": len(frames) / FPS,
            "annotation": {k: v.tolist() for k, v in ann.items()},
        }
        (dst / f"{name}.json").write_text(json.dumps(meta))
        print(name, len(frames), "frames", {k: len(v) for k, v in ann.items()})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

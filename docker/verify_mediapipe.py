"""Docker build smoke check for native MediaPipe runtime dependencies."""

from __future__ import annotations

import ctypes
import os
from pathlib import Path


def log_cpu_diagnostics() -> None:
    """Print only numeric CPU topology details useful for native startup debugging."""
    possible_cpus_path = Path("/sys/devices/system/cpu/possible")
    try:
        possible_cpus = possible_cpus_path.read_text(encoding="ascii").strip()
        print(f"MediaPipe startup diagnostic: cpu_possible={possible_cpus!r}", flush=True)
    except OSError as exc:
        print(
            "MediaPipe startup diagnostic: cpu_possible unavailable "
            f"({type(exc).__name__}, errno={exc.errno})",
            flush=True,
        )

    print(f"MediaPipe startup diagnostic: os_cpu_count={os.cpu_count()!r}", flush=True)
    get_affinity = getattr(os, "sched_getaffinity", None)
    if get_affinity is None:
        print("MediaPipe startup diagnostic: cpu_affinity unavailable", flush=True)
    else:
        try:
            affinity = sorted(get_affinity(0))
            print(f"MediaPipe startup diagnostic: cpu_affinity={affinity!r}", flush=True)
        except OSError as exc:
            print(
                "MediaPipe startup diagnostic: cpu_affinity unavailable "
                f"({type(exc).__name__}, errno={exc.errno})",
                flush=True,
            )


def main() -> None:
    """Load EGL and initialize the same VIDEO-mode pose task used in production."""
    log_cpu_diagnostics()
    ctypes.CDLL("libEGL.so.1")

    import cv2
    import mediapipe as mp
    import numpy
    from mediapipe.tasks.python import vision

    options = vision.PoseLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(
            model_asset_path="/app/ai_engine/models/pose_landmarker_lite.task"
        ),
        running_mode=vision.RunningMode.VIDEO,
    )
    landmarker = vision.PoseLandmarker.create_from_options(options)
    try:
        print(
            "MediaPipe runtime OK:",
            "cv2", cv2.__version__,
            "mediapipe", mp.__version__,
            "numpy", numpy.__version__,
            "libEGL loaded; VIDEO PoseLandmarker initialized",
        )
    finally:
        landmarker.close()


if __name__ == "__main__":
    main()

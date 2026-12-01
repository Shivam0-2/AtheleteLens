"""Docker build smoke check for native MediaPipe runtime dependencies."""

from __future__ import annotations

import ctypes


def main() -> None:
    """Load EGL and initialize the same VIDEO-mode pose task used in production."""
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

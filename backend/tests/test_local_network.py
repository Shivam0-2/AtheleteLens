from __future__ import annotations

import unittest
from unittest.mock import patch

from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from app.core.config import PRODUCTION_FRONTEND_ORIGIN, get_settings
from app.main import app


class LocalNetworkConfigurationTests(unittest.TestCase):
    def test_cors_origins_can_be_configured_for_the_lan_frontend_origin(self):
        with patch.dict(
            "os.environ",
            {"ATHLETELENS_CORS_ORIGINS": "http://localhost:5173,http://192.168.1.25:5173"},
            clear=False,
        ):
            settings = get_settings()
        self.assertEqual(
            settings.cors_origins,
            (
                "http://localhost:5173",
                "http://192.168.1.25:5173",
                PRODUCTION_FRONTEND_ORIGIN,
            ),
        )

    def test_fastapi_cors_middleware_allows_local_desktop_origins_with_credentials(self):
        middleware = next(item for item in app.user_middleware if item.cls is CORSMiddleware)
        self.assertIn("http://localhost:5173", middleware.kwargs["allow_origins"])
        self.assertIn("http://127.0.0.1:5173", middleware.kwargs["allow_origins"])
        self.assertIn(PRODUCTION_FRONTEND_ORIGIN, middleware.kwargs["allow_origins"])
        self.assertTrue(middleware.kwargs["allow_credentials"])
        self.assertIn("PUT", middleware.kwargs["allow_methods"])

    def test_production_profile_put_preflight_allows_content_type_and_credentials(self):
        with TestClient(app) as client:
            response = client.options(
                "/api/v1/athlete/profile/",
                headers={
                    "Origin": PRODUCTION_FRONTEND_ORIGIN,
                    "Access-Control-Request-Method": "PUT",
                    "Access-Control-Request-Headers": "content-type",
                },
            )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(
            response.headers.get("access-control-allow-origin"),
            PRODUCTION_FRONTEND_ORIGIN,
        )
        self.assertEqual(response.headers.get("access-control-allow-credentials"), "true")
        self.assertIn("PUT", response.headers.get("access-control-allow-methods", ""))
        self.assertIn("content-type", response.headers.get("access-control-allow-headers", "").lower())

    def test_cors_configuration_rejects_wildcard_and_non_origin_urls(self):
        for configured in ("*", "https://*.example.com", "https://example.com/path", "file:///tmp"):
            with self.subTest(origin=configured), patch.dict(
                "os.environ", {"ATHLETELENS_CORS_ORIGINS": configured}, clear=False
            ), self.assertRaises(ValueError):
                get_settings()


if __name__ == "__main__":
    unittest.main()

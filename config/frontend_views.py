"""
Same-origin static frontend serving for Fresh Mart HTML pages and assets.
"""
from pathlib import Path
from django.conf import settings
from django.http import FileResponse, Http404


FRONTEND_DIR = (Path(settings.BASE_DIR) / "frontend").resolve()

EXPLICIT_CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".json": "application/json; charset=utf-8",
}


def _serve_frontend_file(relative_path: str) -> FileResponse:
    """Safely resolve and stream a static file from the frontend directory."""
    target = (FRONTEND_DIR / relative_path).resolve()
    if not target.is_relative_to(FRONTEND_DIR) or not target.is_file():
        raise Http404("Frontend resource not found")

    suffix = target.suffix.lower()
    content_type = EXPLICIT_CONTENT_TYPES.get(suffix)
    if content_type is None:
        raise Http404("Unsupported frontend asset type")

    return FileResponse(target.open("rb"), content_type=content_type)


def frontend_login(request):
    """Serve login.html as the initial landing page at root '/'."""
    return _serve_frontend_file("login.html")


def frontend_asset(request, asset_path: str):
    """Serve HTML pages and CSS/JS/image assets from frontend/."""
    return _serve_frontend_file(asset_path)

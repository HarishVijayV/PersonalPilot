from urllib.parse import urlsplit

from app.core.config import settings


def allowed_frontends():
    return {
        value.strip().rstrip("/")
        for value in [settings.frontend_url, *settings.frontend_aliases.split(",")]
        if value.strip()
    }


def trusted_frontend(request=None, saved=None):
    candidates = [saved]
    if request is not None:
        candidates.extend(
            [request.headers.get("x-workspace-origin"), request.headers.get("origin")]
        )
        try:
            referer = urlsplit(request.headers.get("referer", ""))
            if referer.scheme and referer.netloc:
                candidates.append(f"{referer.scheme}://{referer.netloc}")
        except ValueError:
            pass
    allowed = allowed_frontends()
    return next(
        (
            value.rstrip("/")
            for value in candidates
            if value and value.rstrip("/") in allowed
        ),
        settings.frontend_url.rstrip("/"),
    )

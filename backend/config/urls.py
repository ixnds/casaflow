"""
Root URL configuration for CasaFlow.
Serves Django Admin, REST API, and (in production) the compiled Vite SPA.
"""

from django.conf import settings
from django.contrib import admin
from django.http import FileResponse, JsonResponse
from django.urls import include, path, re_path
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from finance.auth_views import HealthCheckView, MeView, RegisterView


def serve_spa(request):
    """Serve compiled frontend/dist/index.html for all client-side routes."""
    index_path = settings.FRONTEND_DIST_DIR / "index.html"
    if index_path.is_file():
        response = FileResponse(index_path.open("rb"), content_type="text/html; charset=utf-8")
        response["Cache-Control"] = "no-cache"
        return response
    return JsonResponse(
        {
            "service": "casaflow-backend",
            "status": "ok",
            "detail": "Frontend build (frontend/dist/index.html) aún no generado.",
        }
    )


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", HealthCheckView.as_view(), name="api-health"),
    # JWT Authentication
    path("api/auth/register/", RegisterView.as_view(), name="auth-register"),
    path("api/auth/token/", TokenObtainPairView.as_view(), name="token-obtain-pair"),
    path("api/auth/token/refresh/", TokenRefreshView.as_view(), name="token-refresh"),
    path("api/auth/me/", MeView.as_view(), name="auth-me"),
    # Finance CRUD, Dashboard Summary & Integrations
    path("api/", include("finance.urls")),
    # Unified React SPA fallback (never captures /api/, /admin/, or /static/)
    re_path(r"^(?!api/|admin/|static/).*$", serve_spa, name="spa-index"),
]

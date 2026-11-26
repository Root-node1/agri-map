from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from farmers import views as farmer_views

from . import views

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/health/', views.health, name='health'),
    path('api/ready/', views.ready, name='ready'),
    path('api/auth/', include('accounts.urls')),
    path('api/farmers/', include('farmers.urls')),
    # doc.md v2 clients use these aliases; they share the farmers views.
    path('api/cooperatives/', farmer_views.CooperativeListCreateView.as_view(),
         name='cooperative-list-alias'),
    path('api/cooperatives/<int:pk>/', farmer_views.CooperativeDetailView.as_view(),
         name='cooperative-detail-alias'),
    path('api/fields/', include('fields.urls')),
    path('api/satellite/', include('satellite.urls')),
    path('api/analysis/', include('analysis.urls')),
    path('api/carbon/', include('carbon.urls')),
    path('api/soil/', include('soil.urls')),
    path('api/reports/', include('reports.urls')),
    path('api/schema/', SpectacularAPIView.as_view(), name='schema'),
    path('api/docs/', SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),
]

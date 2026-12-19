from django.urls import path, re_path
from django.views.generic import TemplateView

from . import views

app_name = 'view_transitions'

urlpatterns = [
    path('', views.catalog, name='catalog'),
    # Serve the stylesheet on the same origin so the exporter can read its rules.
    path('store.css', TemplateView.as_view(
        template_name='view-transitions/store.css', content_type='text/css',
    ), name='stylesheet'),
    path('collections/<int:number>/', views.catalog, name='collection'),
    path('products/<int:number>/', views.product, name='product'),
    path('journal/<int:number>/', views.editorial, name='journal'),
    re_path(r'^(?P<section>about|contact)/$', views.editorial, name='info'),
]

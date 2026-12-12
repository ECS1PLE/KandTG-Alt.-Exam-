from django.urls import path
from . import views

urlpatterns = [
    path("api/layout/", views.drawing),
    path("api/polya/lattice/", views.lattice),
    path("api/polya/convergence/", views.lattice),
    path('', views.index),
    path('api/examples/', views.examples),
    path('api/examples/<str:name>/', views.example),
    path('api/graph/validate/', views.validate),
    path('api/run/', views.run),
    path('api/run/events/', views.events),
    path('api/graph/export/', views.export),
    path('assets/<str:name>', views.asset),
]

handler404 = views.not_found
handler500 = views.server_error

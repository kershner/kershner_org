from apps.public_api_explorer.urls import public_api_explorer_patterns
from apps.screenbloom.views import screenbloom_landing
from apps.daggerwalk.urls import daggerwalk_patterns
from apps.color_doodle.urls import doodle_patterns
from apps.steamtime.urls import steamtime_patterns
from apps.pi_stuff.urls import pi_stuff_patterns
from apps.project import views as project_views
from apps.ai_quiz.urls import ai_quiz_patterns
from apps.whoosh.urls import whoosh_patterns
import apps.philomania.views as phil_views
from .admin_views import clear_cache_view
from apps.api.urls import api_patterns
from django.urls import include, path
from django.views.generic import TemplateView
from . import views as kersh_views
from apps.bacon.views import bacon
from apps.twitchstack.views import channel_avatar, channel_vod, twitchstack, twitchstack_preset
from django.contrib import admin

handler404 = 'kershner.views.custom_error_view_404'
handler500 = 'kershner.views.custom_error_view'
handler403 = 'kershner.views.custom_error_view'
handler400 = 'kershner.views.custom_error_view'

urlpatterns = [
    path('', kersh_views.home, name='home'),

    # Music player
    path('music/', kersh_views.music, name='music'),

    path('graphicsWall', TemplateView.as_view(template_name='misc/graphics_wall.html'), name='graphics-wall'),

    # Philomania
    path('phil/', phil_views.philomania),

    # [ominous whoosher]
    path('whoosh/', include(whoosh_patterns)),

    # AI Quiz
    path('quiz/', include(ai_quiz_patterns)),

    # Color Doodle
    path('doodle/', include(doodle_patterns)),

    # ScreenBloom landing page
    path('screenbloom/', screenbloom_landing),

    # Page for Bacon
    path('bacon/', bacon),

    # SteamTime
    path('steamtime/', include(steamtime_patterns)),

    # public-api-explorer
    path('public-api-explorer/', include(public_api_explorer_patterns)),

    path('view-transitions/', include('apps.view_transitions.urls')),

    # Daggerwalk
    path('daggerwalk/', include(daggerwalk_patterns)),

    # TwitchStack
    path('walk/', twitchstack_preset, name='twitchstack-preset'),
    path('walk/vod/<slug:channel>/', channel_vod, name='twitchstack-preset-vod'),
    path('twitchstack/', twitchstack, name='twitchstack'),
    path('twitchstack/avatar/<slug:channel>/', channel_avatar, name='twitchstack-avatar'),
    path('twitchstack/vod/<slug:channel>/', channel_vod, {'editable': True}, name='twitchstack-vod'),

    # Pi stuff
    path('pi/', include(pi_stuff_patterns)),

    path('sheepdog-trials/', kersh_views.sheepdog_article),

    # API
    path('api/', include(api_patterns)),

    path("robots.txt", kersh_views.robots_txt),

    # Admin Stuff
    path('kersh-zone/move-project-position/<project_id>/<direction>', project_views.MoveProjectPositionView.as_view(),
         name='move_project_position'),
    path('kersh-zone/util/clear-cache/', admin.site.admin_view(clear_cache_view), name="admin-clear-cache"),
    path('kersh-zone/', admin.site.urls),
]

admin.site.site_header = "kershner.org admin"
admin.site.site_title  =  "kershner.org admin"
admin.site.index_title  =  ""

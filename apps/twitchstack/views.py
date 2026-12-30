import re

from django.shortcuts import redirect, render
from django.views.decorators.cache import cache_page
from django.http import JsonResponse
from django.views.decorators.http import require_GET
import requests

from .twitch import channel_profile, recent_vods


TWITCH_ICON_BASE_URL = 'https://static-cdn.jtvnw.net/jtv_user_pictures/'
CHANNEL_LOGIN = re.compile(r'[a-z0-9_]{1,25}')
CHANNELS = [
    {'id': 'daggerwalk', 'name': 'Daggerwalk',
     'icon': f'{TWITCH_ICON_BASE_URL}1bdb5dc1-3895-4ce5-bb73-cc891d4128ad-profile_image-300x300.png',
     'links': [
        ('Bluesky', 'https://bsky.app/profile/daggerwalk.bsky.social'),
        ('Threads', 'https://www.threads.com/@daggerwalk'),
        ('GitHub', 'https://github.com/kershner/daggerwalk'),
    ]},
    {'id': 'nomanswalk', 'name': "No Man's Walk",
     'icon': f'{TWITCH_ICON_BASE_URL}1890a11d-0707-431b-8c91-f740c8f92dae-profile_image-300x300.png',
     'links': [
        ('Bluesky', 'https://bsky.app/profile/nomanswalk.bsky.social'),
        ('Threads', 'https://www.threads.com/@nomanswalk'),
        ('GitHub', 'https://github.com/kershner/nomanswalk'),
    ]},
    {'id': 'grandtheftwalk', 'name': 'Grand Theft Walk',
     'icon': f'{TWITCH_ICON_BASE_URL}adffb316-c2a1-4495-996b-96e38c28ff9f-profile_image-300x300.png',
     'links': []},
]


@cache_page(60 * 60 * 24 * 30, key_prefix='twitchstack-preset-v22')
def twitchstack_preset(request):
    return render(request, 'twitchstack/index.html', {'channels': CHANNELS})


def twitchstack(request):
    return render(request, 'twitchstack/index.html', {'channels': CHANNELS, 'editable': True})


@require_GET
def channel_avatar(request, channel):
    if not CHANNEL_LOGIN.fullmatch(channel):
        return JsonResponse({'error': 'Unknown channel'}, status=404)
    try:
        avatar = channel_profile(channel).get('profile_image_url')
    except (requests.RequestException, KeyError, ValueError):
        return JsonResponse({'error': 'Avatar unavailable'}, status=503)
    if not avatar:
        return JsonResponse({'error': 'Avatar unavailable'}, status=404)
    return redirect(avatar)


@require_GET
def channel_vod(request, channel, editable=False):
    if not (CHANNEL_LOGIN.fullmatch(channel) if editable else
            channel in {item['id'] for item in CHANNELS}):
        return JsonResponse({'error': 'Unknown channel'}, status=404)
    try:
        videos = recent_vods(channel)
    except (requests.RequestException, KeyError, ValueError):
        return JsonResponse({'error': 'VOD lookup unavailable'}, status=503)
    return JsonResponse({'video': videos[0]['id'] if videos else None, 'videos': videos})

"""Simple Twitch API client."""

import requests
from django.conf import settings
from django.core.cache import cache


TOKEN_KEY = 'twitchstack:twitch_app_token'


def _headers():
    token = cache.get(TOKEN_KEY)
    if not token:
        response = requests.post(
            'https://id.twitch.tv/oauth2/token',
            data={
                'client_id': settings.DAGGERWALK_TWITCH_CLIENT_ID,
                'client_secret': settings.DAGGERWALK_TWITCH_SECRET,
                'grant_type': 'client_credentials',
            },
            timeout=10,
        )
        response.raise_for_status()
        payload = response.json()
        token = payload['access_token']
        cache.set(TOKEN_KEY, token, timeout=max(1, payload['expires_in'] - 60))
    return {'Client-Id': settings.DAGGERWALK_TWITCH_CLIENT_ID,
            'Authorization': f'Bearer {token}'}


def _get(resource, params):
    for attempt in range(2):
        response = requests.get(
            f'https://api.twitch.tv/helix/{resource}',
            headers=_headers(), params=params, timeout=10,
        )
        if response.status_code == 401 and attempt == 0:
            cache.delete(TOKEN_KEY)
            continue
        response.raise_for_status()
        return response.json()['data']


def channel_profile(channel):
    key = f'twitchstack:profile:{channel}'
    profile = cache.get(key)
    if profile is None:
        users = _get('users', {'login': channel})
        profile = {field: users[0][field] for field in ('id', 'profile_image_url')} if users else {}
        cache.set(key, profile, timeout=86400 if profile else 60)
    return profile


def recent_vods(channel):
    key = f'twitchstack:vods:v2:{channel}'
    cached = cache.get(key)
    if cached is not None:
        return cached
    profile = channel_profile(channel)
    if not profile:
        return []
    videos = _get('videos', {
        'user_id': profile['id'], 'type': 'archive', 'sort': 'time', 'first': 20,
    })
    recordings = [{field: video[field] for field in ('id', 'title', 'created_at')} for video in videos]
    cache.set(key, recordings, timeout=300 if recordings else 60)
    return recordings

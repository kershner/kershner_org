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


def recent_vods(channel):
    key = f'twitchstack:vods:v2:{channel}'
    cached = cache.get(key)
    if cached is not None:
        return cached
    user_key = f'twitchstack:twitch_user:{channel}'
    user_id = cache.get(user_key)
    if not user_id:
        users = _get('users', {'login': channel})
        if not users:
            cache.set(key, [], timeout=60)
            return []
        user_id = users[0]['id']
        cache.set(user_key, user_id, timeout=86400)
    videos = _get('videos', {
        'user_id': user_id, 'type': 'archive', 'sort': 'time', 'first': 20,
    })
    recordings = [{field: video[field] for field in ('id', 'title', 'created_at')} for video in videos]
    cache.set(key, recordings, timeout=300 if recordings else 60)
    return recordings

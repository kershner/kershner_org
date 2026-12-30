(() => {
    const $ = selector => document.querySelector(selector);
    const container = $('#streams');
    const editable = !!$('#stack');
    const storageKey = editable ? 'twitchstack' : 'twitchstack:walk';
    let streams = [...container.children];
    let channels = streams.map(stream => stream.dataset.channel);
    const controls = [...document.querySelectorAll('[data-setting]')];
    const players = new Map(); // Ready players only.
    const live = new Map(); // Unknown channels remain visible until Twitch reports a status.
    const vods = new Map();
    const menus = () => document.querySelectorAll('details[open]');
    function closeMenus(except) {
        menus().forEach(menu => { if (menu !== except) menu.open = false; });
    }
    document.addEventListener('toggle', event => {
        if (event.target.matches('details[open]')) closeMenus(event.target);
    }, true);
    container.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse' && event.target.matches('.stream-tools > summary') && !$('.toolbar-menu[open]')) {
            event.target.parentElement.open = true;
        }
    }, true);
    container.addEventListener('pointerleave', event => {
        const menu = event.target;
        if (event.pointerType === 'mouse' && menu.matches('.stream-tools') && !menu.querySelector(':focus-visible')) {
            menu.open = false;
        }
    }, true);
    container.addEventListener('error', event => {
        if (event.target.matches('.channel-icon')) event.target.hidden = true;
    }, true);
    document.addEventListener('click', event => {
        // Editing a channel can replace the clicked row before the event reaches the document.
        const insideMenu = event.composedPath().some(node => node.matches?.('details, #open-stack'));
        if (!insideMenu) closeMenus();
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        const [openMenu] = menus();
        if (!openMenu) return;
        if (openMenu.contains(document.activeElement)) openMenu.querySelector('summary').focus();
        closeMenus();
    });
    let saveLocally = true;
    let switchTimer;
    let switchSchedule;

    function readControl(control) {
        if (control.type === 'checkbox') return control.checked;
        if (control.type === 'number') return control.valueAsNumber;
        return control.value;
    }

    const defaults = Object.fromEntries(controls.map(control => [control.name, readControl(control)]));
    function normalize(input) {
        const values = { ...defaults, focused: channels[0] };
        if (!input || typeof input !== 'object') return values;
        controls.forEach(control => {
            const value = input[control.name];
            if (control.type === 'checkbox' && typeof value === 'boolean') {
                values[control.name] = value;
            } else if (control.type === 'number' && Number.isFinite(value)) {
                values[control.name] = Math.round(Math.max(Number(control.min), Math.min(Number(control.max), value)));
            } else if (control.tagName === 'SELECT' && [...control.options].some(option => option.value === value)) {
                values[control.name] = value;
            }
        });
        if (channels.includes(input.focused)) values.focused = input.focused;
        return values;
    }

    let saved;
    try {
        const legacy = !editable && (localStorage.getItem('gamewalkin') || localStorage.getItem('walk'));
        saved = JSON.parse(localStorage.getItem(storageKey) || legacy || 'null');
    }
    catch (_) { /* Storage may be unavailable. */ }
    let state = normalize(saved);

    const availableChannels = () => channels.filter(channel => !state.hideOffline || live.get(channel) !== false);
    // Hidden or paused embeds may not have reported a live status yet.
    const switchChoices = () => availableChannels().filter(channel => live.get(channel) !== false || vods.has(channel));

    function scheduleSwitch() {
        const candidates = switchChoices();
        const schedule = state.autoSwitch && candidates.length > 1 ?
            JSON.stringify([state.focused, state.interval, state.shuffle, candidates]) : null;
        // Unrelated controls and repeated player events must not postpone a switch.
        if (schedule === switchSchedule) return;
        clearTimeout(switchTimer);
        switchSchedule = schedule;
        if (!schedule) return;
        switchTimer = setTimeout(() => {
            switchSchedule = null;
            const others = candidates.filter(channel => channel !== state.focused);
            const next = state.shuffle ? others[Math.floor(Math.random() * others.length)] :
                candidates[(candidates.indexOf(state.focused) + 1) % candidates.length];
            select(next);
        }, state.interval * 1000);
    }

    function update() {
        const available = availableChannels();
        if (available.length && !available.includes(state.focused)) state.focused = available[0];
        controls.forEach(control => {
            // Player events and auto-switch must not overwrite an in-progress edit.
            if (control.type === 'number' && control === document.activeElement) return;
            if (control.type === 'checkbox') control.checked = state[control.name];
            else control.value = state[control.name];
        });
        container.dataset.layout = state.layout;
        let visibleCount = 0;
        streams.forEach(stream => {
            const channel = stream.dataset.channel;
            const selected = channel === state.focused;
            stream.classList.toggle('selected', selected);
            stream.hidden = !available.includes(channel) ||
                (state.layout === 'cinema' && !selected);
            if (stream.hidden) stream.querySelector('.stream-tools').open = false;
            else visibleCount++;
            stream.querySelector('.focus-stream').setAttribute('aria-pressed', selected);
        });
        container.dataset.count = visibleCount;
        container.style.setProperty('--sidebar-rows', Math.max(1, visibleCount - 1));
        container.hidden = !available.length;
        $('#empty').hidden = !channels.length || !!available.length;
        if (editable) {
            $('#no-channels').hidden = !!channels.length;
            const focused = streams.find(stream => stream.dataset.channel === state.focused);
            if (focused && !focused.hidden) mountPlayer(focused);
        }
        if (saveLocally) {
            try { localStorage.setItem(storageKey, JSON.stringify(editable ? { channels, settings: state } : state)); }
            catch (_) { $('#message').textContent = 'Browser storage is unavailable; changes will last for this visit.'; }
        }
        scheduleSwitch();
    }

    function select(channel) {
        if (!availableChannels().includes(channel)) return;
        state.focused = channel;
        update();
        if (state.layout === 'row') {
            container.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        players.get(channel)?.play();
    }

    function step(direction) {
        const choices = availableChannels();
        if (choices.length) select(choices[(choices.indexOf(state.focused) + direction + choices.length) % choices.length]);
    }

    function toggleAutoSwitch(enabled = !state.autoSwitch) {
        state.autoSwitch = enabled;
        update();
        if (state.autoSwitch && switchChoices().includes(state.focused)) players.get(state.focused)?.play();
    }

    async function fullscreen() {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
        } catch (_) { $('#message').textContent = 'Fullscreen is unavailable in this browser.'; $('#settings').open = true; }
        finally { $('#fullscreen').checked = !!document.fullscreenElement; }
    }
    $('#fullscreen').disabled = !document.fullscreenEnabled;
    document.addEventListener('fullscreenchange', () => {
        $('#fullscreen').checked = !!document.fullscreenElement;
    });

    $('#fullscreen').addEventListener('change', fullscreen);
    $('#reset-settings')?.addEventListener('click', () => {
        state = normalize(null);
        update();
        if (document.fullscreenElement) fullscreen();
    });
    document.addEventListener('change', event => {
        const control = event.target;
        if (!control.matches('[data-setting]')) return;
        if (control.name === 'autoSwitch') return toggleAutoSwitch(control.checked);
        state = normalize({ ...state, [control.name]: readControl(control) });
        if (control.type === 'number') control.value = state[control.name];
        update();
    });
    const shortcuts = {
        arrowleft: () => step(-1), arrowright: () => step(1),
        t: toggleAutoSwitch, f: fullscreen
    };
    document.addEventListener('keydown', event => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat || event.defaultPrevented) return;
        const key = event.key.toLowerCase();
        const arrow = key === 'arrowleft' || key === 'arrowright';
        if (event.target.closest('select, textarea, [contenteditable], input:not([type="checkbox"])')) return;
        if (!arrow && event.target.closest('input, button, summary, a')) return;
        const channel = /^[1-9]$/.test(key) && channels[Number(key) - 1];
        const action = channel ? () => select(channel) : shortcuts[key];
        if (!action) return;
        event.preventDefault();
        action();
    });

    const events = {
        ONLINE: 'Live', OFFLINE: 'Offline', PLAYING: 'Playing', PAUSE: 'Paused', ENDED: 'Ended',
        PLAYBACK_BLOCKED: 'Open stream controls to play', ERROR: 'Player error. Try the Twitch channel link.'
    };
    const mounted = new WeakSet();
    const observer = editable && 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
        entries.forEach(({ target, isIntersecting }) => {
            if (isIntersecting && target.isConnected) mountPlayer(target);
        });
    }) : null;

    function playVod(stream, video) {
        const channel = stream.dataset.channel;
        vods.set(channel, video);
        // Start a fresh archive embed so Twitch leaves the previous playback session.
        const replacement = stream.cloneNode(true);
        replacement.querySelector('.player').replaceChildren();
        replacement.querySelector('.status').textContent = 'Loading VOD…';
        const picker = replacement.querySelector('.vod-picker');
        picker.value = video;
        const restoreFocus = stream.contains(document.activeElement);
        stream.replaceWith(replacement);
        streams[streams.indexOf(stream)] = replacement;
        players.delete(channel);
        mountPlayer(replacement);
        update();
        if (restoreFocus && !replacement.hidden) picker.focus();
    }

    function mountPlayer(stream) {
        if (mounted.has(stream)) return;
        mounted.add(stream);
        observer?.unobserve(stream);
        const channel = stream.dataset.channel;
        const archive = vods.get(channel);
        const picker = stream.querySelector('.vod-picker');
        const status = stream.querySelector('.status');
        if (!window.Twitch) { status.textContent = 'Player unavailable. Use the Twitch link or reload.'; return; }
        stream.dataset.loading = 'true';
        const player = new Twitch.Player(`player-${channel}`, {
            ...(archive ? { video: `v${archive}` } : { channel }),
            width: '100%', height: '100%', parent: [location.hostname], autoplay: true, muted: true
        });
        let vodRequested = false;
        async function playOfflineVod() {
            if (vodRequested || live.get(channel) === true) return;
            vodRequested = true;
            status.textContent = 'Loading latest VOD…';
            try {
                const response = await fetch(`vod/${encodeURIComponent(channel)}/`);
                if (!response.ok) throw new Error('VOD lookup failed');
                const { videos } = await response.json();
                // The channel may have come online while the lookup was pending.
                if (!stream.isConnected || live.get(channel) === true) return;
                if (!videos.length) {
                    status.textContent = 'Offline · No VODs available';
                    return;
                }
                picker.replaceChildren(...videos.map(({ id, title, created_at }) =>
                    new Option(created_at ? `${created_at.slice(0, 10)} · ${title}` : title, id)));
                picker.hidden = false;
                playVod(stream, videos[0].id);
            } catch (_) {
                if (stream.isConnected && live.get(channel) !== true) status.textContent = 'VOD unavailable. Try the Twitch channel link.';
                vodRequested = false;
            }
        }
        player.addEventListener(Twitch.Player.READY, () => {
            if (!stream.isConnected) return;
            players.set(channel, player);
            delete stream.dataset.loading;
            if (archive) status.textContent = 'VOD';
            else if (!live.has(channel)) status.textContent = 'Ready';
            update();
        });
        Object.entries(events).forEach(([event, label]) => {
            if (!Twitch.Player[event]) return;
            player.addEventListener(Twitch.Player[event], () => {
                if (!stream.isConnected) return;
                // Channel status events from the VOD must not re-enter the fallback.
                if (vods.has(channel) && (event === 'ONLINE' || event === 'OFFLINE')) return;
                status.textContent = vods.has(channel) ? `VOD · ${label}` : label;
                if (event === 'ONLINE' || event === 'OFFLINE') {
                    live.set(channel, event === 'ONLINE');
                    update();
                    if (event === 'OFFLINE') playOfflineVod();
                    if (event === 'ONLINE') vodRequested = false;
                }
            });
        });
    }

    function setupStack(stored) {
        const loginPattern = /^[a-z0-9_]{1,25}$/;
        const list = $('#channel-list');
        const input = $('#channel-input');
        const form = $('#add-channels');
        const message = $('#stack-message');
        const shareField = $('#share-url');
        const preset = new Map([...$('#preset-streams').content.children].map(stream => [stream.dataset.channel, stream]));

        const validChannels = values => Array.isArray(values) ?
            [...new Set(values.filter(value => typeof value === 'string' && loginPattern.test(value)))] : [];

        function parseChannel(value) {
            const login = value.toLowerCase().replace(/^@/, '');
            if (loginPattern.test(login)) return login;
            const match = /^(?:https?:\/\/)?(?:(?:www|m)\.)?twitch\.tv\/([a-z0-9_]{1,25})\/?(?:[?#].*)?$/.exec(login);
            return match && !['directory', 'downloads', 'drops', 'inventory', 'search', 'settings', 'subscriptions', 'videos'].includes(match[1]) ?
                match[1] : null;
        }

        function addTile(channel) {
            const presetTile = preset.get(channel);
            const stream = (presetTile || $('#stream-template').content.firstElementChild).cloneNode(true);
            if (!presetTile) {
                stream.dataset.channel = channel;
                stream.setAttribute('aria-label', channel);
                stream.querySelector('.channel-icon').src = `avatar/${channel}/`;
                stream.querySelector('.channel-name').textContent = channel;
                stream.querySelector('.stream-twitch').href = `https://www.twitch.tv/${channel}`;
                stream.querySelector('.stream-chat').href = `https://www.twitch.tv/popout/${channel}/chat?darkpopout`;
                stream.querySelector('.player').id = `player-${channel}`;
            }
            container.append(stream);
            return stream;
        }

        function setStack(next, settings = state) {
            const existing = new Map(streams.map(stream => [stream.dataset.channel, stream]));
            const previousIndex = channels.indexOf(settings.focused);
            channels = validChannels(next);
            const active = new Set(channels);
            existing.forEach((stream, channel) => {
                if (active.has(channel)) return;
                observer?.unobserve(stream);
                stream.remove();
                [players, live, vods].forEach(entries => entries.delete(channel));
            });
            streams = channels.map(channel => existing.get(channel) || addTile(channel));
            streams.forEach((stream, index) => {
                // Moving an iframe with appendChild reloads its player in older browsers.
                const position = container.children[index];
                if (container.moveBefore && stream !== position) container.moveBefore(stream, position);
                stream.style.order = index;
                if (mounted.has(stream)) return;
                if (observer) observer.observe(stream);
                else mountPlayer(stream);
            });
            const focused = active.has(settings.focused) ? settings.focused :
                channels[Math.max(0, Math.min(previousIndex, channels.length - 1))];
            state = normalize({ ...settings, focused });
            list.hidden = !channels.length;
            list.replaceChildren(...channels.map((channel, index) => {
                const row = document.createElement('li');
                const controls = document.createElement('div');
                controls.className = 'channel-row';
                const name = document.createElement('span');
                name.textContent = streams[index].getAttribute('aria-label');
                controls.append(name);
                for (const [action, label, symbol, disabled] of [
                    ['up', 'Move up', '↑', index === 0],
                    ['down', 'Move down', '↓', index === channels.length - 1],
                    ['remove', 'Remove', '×', false],
                ]) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.textContent = symbol;
                    button.title = `${label} ${name.textContent}`;
                    button.setAttribute('aria-label', button.title);
                    button.dataset.action = action;
                    button.disabled = disabled;
                    controls.append(button);
                }
                row.append(controls);
                return row;
            }));
            shareField.hidden = true;
            update();
        }

        $('#brand-home').addEventListener('click', event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            history.replaceState(null, '', event.currentTarget.href);
            setStack([]);
            window.scrollTo(0, 0);
        });
        $('#open-stack').addEventListener('click', () => {
            $('#stack').open = true;
            input.focus();
        });
        input.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
            event.preventDefault();
            form.requestSubmit();
        });
        form.addEventListener('submit', event => {
            event.preventDefault();
            const additions = [];
            const invalid = [];
            for (const entry of input.value.split(/[\s,]+/).filter(Boolean)) {
                const channel = parseChannel(entry);
                (channel ? additions : invalid).push(channel || entry);
            }
            const added = new Set(additions.filter(channel => !channels.includes(channel)));
            if (added.size) setStack([...channels, ...added]);
            input.value = invalid.join('\n');
            input.focus();
            message.textContent = invalid.length ?
                `Added ${added.size}. Check ${invalid.length === 1 ? 'the remaining entry' : 'the remaining entries'}.` :
                (added.size ? `Added ${added.size}.` : 'No new channels.');
        });
        $('#load-preset').addEventListener('click', () => {
            setStack([...channels, ...preset.keys()]);
            message.textContent = 'Gamewalkin’ channels are in the stack.';
        });
        list.addEventListener('click', event => {
            const button = event.target.closest('button[data-action]');
            if (!button) return;
            const index = [...list.children].indexOf(button.closest('li'));
            const action = button.dataset.action;
            const next = [...channels];
            const [channel] = next.splice(index, 1);
            const position = index + (action === 'up' ? -1 : 1);
            const moving = action !== 'remove';
            if (moving) next.splice(position, 0, channel);
            const focus = moving && availableChannels().includes(channel) ? channel : state.focused;
            setStack(next, { ...state, focused: focus });
            const row = list.children[Math.min(action === 'remove' ? index : position, next.length - 1)];
            (row?.querySelector(`[data-action="${action}"]:enabled`) || row?.querySelector('[data-action="remove"]') || input).focus();
            message.textContent = `${channel} ${action === 'remove' ? 'removed' : 'moved'}.`;
        });
        $('#share-stack').addEventListener('click', async () => {
            const url = new URL(location.href);
            url.search = '';
            url.hash = new URLSearchParams({ stack: JSON.stringify({ version: 1, channels, settings: state }) });
            shareField.value = url.href;
            shareField.hidden = false;
            shareField.focus();
            shareField.select();
            try {
                await navigator.clipboard.writeText(url.href);
                message.textContent = 'Share link copied.';
            } catch (_) {
                message.textContent = 'Copy the selected share link.';
            }
        });

        setStack(stored?.channels, stored?.settings);
        const payload = new URLSearchParams(location.hash.slice(1)).get('stack');
        if (payload === null) return;
        let shared;
        try { shared = JSON.parse(payload); }
        catch (_) { /* Invalid share link. */ }
        if (shared?.version !== 1 || !Array.isArray(shared.channels) ||
            validChannels(shared.channels).length !== shared.channels.length ||
            !shared.settings || typeof shared.settings !== 'object' || Array.isArray(shared.settings)) {
            $('#stack').open = true;
            message.textContent = 'This share link could not be opened.';
            return;
        }
        const dialog = $('#shared-stack');
        $('#shared-channels').textContent = shared.channels.join(', ') || 'Empty channel stack';
        dialog.addEventListener('close', () => {
            const url = new URL(location.href);
            url.hash = '';
            history.replaceState(null, '', url);
            if (dialog.returnValue !== 'visit' && dialog.returnValue !== 'save') return;
            saveLocally = dialog.returnValue === 'save';
            setStack(shared.channels, { ...shared.settings, autoSwitch: false });
        }, { once: true });
        dialog.showModal();
    }

    container.addEventListener('click', event => {
        const button = event.target.closest('.focus-stream');
        if (button) return select(button.closest('.stream').dataset.channel);
        const chat = event.target.closest('.stream-chat');
        if (!chat || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        window.open(chat.href, '_blank', 'popup,width=360,height=640,noopener');
    });
    container.addEventListener('change', event => {
        const picker = event.target;
        if (picker.matches('.vod-picker')) playVod(picker.closest('.stream'), picker.value);
    });
    if (editable) setupStack(saved);
    else streams.forEach(mountPlayer);
    update();
})();

const panel = document.querySelector('.playground');
const form = panel.querySelector('form');
const controls = form.elements;
const fields = [...controls].filter((field) => field.name);
const shareInput = form.querySelector('[data-share-url]');
const shareStatus = form.querySelector('[data-share-status]');
const shopLinks = document.querySelectorAll('header a[href], main a[href], .store-footer a[href]');
const root = document.documentElement;
const themeToggle = document.querySelector('#theme-toggle');
const codePanel = panel.querySelector('.effect-code');
const code = codePanel.querySelector('code');
const lineCount = codePanel.querySelector('.code-line-count');
const copyStatus = codePanel.querySelector('[role="status"]');
const styleRules = document.querySelector('#playground-styles').sheet?.cssRules ?? [];
const keyframes = new Map([...styleRules].filter((rule) => rule.type === CSSRule.KEYFRAMES_RULE).map((rule) => [rule.name, rule]));
const themeKey = 'kershner:view-transitions:theme';
const panelKey = 'kershner:view-transitions:panel';
const directionKey = 'kershner:view-transitions:navigation-direction';
const supported = 'PageRevealEvent' in window && 'viewTransition' in PageRevealEvent.prototype;
const directions = {
    left: { axis: 'X', sign: -1, wipe: 'inset(0 0 0 100%)' },
    right: { axis: 'X', sign: 1, wipe: 'inset(0 100% 0 0)' },
    up: { axis: 'Y', sign: -1, wipe: 'inset(100% 0 0 0)' },
    down: { axis: 'Y', sign: 1, wipe: 'inset(0 0 100% 0)' },
};

const directionOptions = Object.keys(directions);
let randomDirection = pick(directionOptions);

function pick(values) {
    return values[Math.floor(Math.random() * values.length)];
}

function readTab(key) {
    try {
        return sessionStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeTab(key, value) {
    try {
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, value);
    } catch {
        // Controls still apply to the current page if tab storage is unavailable.
    }
}

function applyTheme(theme) {
    const dark = theme === 'dark';
    root.dataset.theme = dark ? 'dark' : 'light';
    themeToggle.setAttribute('aria-pressed', String(dark));
}

function applyPreset(option, effect, direction) {
    const preset = option?.dataset ?? {};
    const { axis, sign, wipe } = directions[direction] ?? directions.left;
    const flipAxis = axis === 'X' ? 'Y' : 'X';
    const flipAngle = axis === 'X' ? sign * 80 : -sign * 80;
    const idle = effect === 'crossfade' ? '' : 'none';
    const incoming = preset.from || preset.fromFilter ? 'pose-in' : idle;
    const variables = {
        '--enter': `translate${axis}(${-sign * Number(preset.travelIn ?? 100)}%)`,
        '--exit': `translate${axis}(${sign * Number(preset.travelOut ?? 100)}%)`,
        '--flip-in': `perspective(900px) rotate${flipAxis}(${-flipAngle}deg)`,
        '--flip-out': `perspective(900px) rotate${flipAxis}(${flipAngle}deg)`,
        '--wipe-start': wipe,
        '--vt-out': preset.old ?? (preset.to || preset.toFilter ? 'pose-out' : idle),
        '--vt-in': preset.new ?? (preset.mask ? 'reveal-in' : incoming),
        '--vt-from': preset.from,
        '--vt-to': preset.to,
        '--vt-from-filter': preset.fromFilter,
        '--vt-to-filter': preset.toFilter,
        '--vt-mask': preset.mask,
        '--vt-mask-end': preset.maskEnd,
        '--vt-opacity': option?.hasAttribute('data-fade') ? '0' : '',
    };
    for (const [name, value] of Object.entries(variables)) {
        root.style.setProperty(name, value ?? '');
    }
    root.dataset.front = preset.front ?? '';
    controls.direction.disabled = !option?.hasAttribute('data-direction');
}

function cssBlock(selector, lines) {
    return `${selector} {\n${lines.map((line) => `    ${line.replaceAll('\n', '\n    ')}`).join('\n')}\n}`;
}

function effectCode() {
    const { effect, capture, front } = root.dataset;
    if (effect === 'none') return '@view-transition { navigation: none; }';

    const computed = getComputedStyle(root);
    const value = (name) => computed.getPropertyValue(`--vt-${name}`).trim();
    const rules = ['/* Include this stylesheet on both pages for same-origin navigation. */\n@view-transition { navigation: auto; }'];
    if (capture !== 'page') {
        rules.push('/* Give each shared element a unique name that matches across pages.\n   Example: <div data-vt-shared style="--vt-name: product-42">...</div> */');
        rules.push(cssBlock('[data-vt-shared]', ['view-transition-name: var(--vt-name, none);', 'view-transition-class: vt-shared;']));
        rules.push('::view-transition-group(.vt-shared) { z-index: 1; }');
        if (capture === 'nested') {
            rules.push('/* Wrap the shared elements in <main data-vt-group> on both pages. */');
            rules.push(cssBlock('@supports (view-transition-group: vt-content)', [
                '[data-vt-group] { view-transition-name: vt-content; }',
                '[data-vt-group] [data-vt-shared] { view-transition-group: vt-content; }',
            ]));
        }
    }
    const timing = [`animation-duration: ${value('duration')};`];
    if (value('delay') !== '0ms') timing.push(`animation-delay: ${value('delay')};`);
    timing.push(`animation-timing-function: ${value('easing')};`);
    rules.push(cssBlock('::view-transition-group(*)', timing));

    const used = new Map();
    for (const [side, suffix] of [['old', 'out'], ['new', 'in']]) {
        const animation = value(suffix);
        const declarations = [];
        const frames = keyframes.get(animation);
        if (frames) {
            const name = `vt-${effect}-${suffix}`;
            used.set(name, frames);
            declarations.push(`animation-name: ${name};`);
        } else if (animation === 'none') {
            declarations.push('animation-name: none;');
        }
        if (side === 'old' && front === 'old') declarations.push('z-index: 1;');
        if (declarations.length) rules.push(cssBlock(`::view-transition-${side}(root)`, declarations));
    }
    if (effect === 'fade-through') {
        rules.push(`::view-transition { background: var(--vt-background, ${computed.backgroundColor}); }`);
    }
    for (const [name, animation] of used) {
        const frames = Array.from(animation.cssRules, (frame) => {
            const declarations = Array.from(frame.style, (property) => {
                const declaration = frame.style.getPropertyValue(property);
                const variable = /^var\((--[\w-]+)(?:,\s*(.+))?\)$/.exec(declaration);
                const resolved = variable ? computed.getPropertyValue(variable[1]).trim() : declaration;
                const value = resolved || (property === 'clip-path' ? variable?.[2] : '');
                return value ? `${property}: ${value};` : '';
            });
            return cssBlock(frame.keyText, declarations.filter(Boolean));
        });
        rules.push(cssBlock(`@keyframes ${name}`, frames));
    }
    rules.push(cssBlock('@media (prefers-reduced-motion: reduce)', ['@view-transition { navigation: none; }']));
    return rules.join('\n\n');
}

function refreshCode() {
    const text = effectCode();
    const lines = text.split('\n').length;
    code.textContent = text;
    lineCount.textContent = `${lines} ${lines === 1 ? 'line' : 'lines'}`;
    copyStatus.textContent = '';
}

function applySettings() {
    const settings = Object.fromEntries(fields.map((field) => [field.name, field.value]));
    const { effect, capture, direction } = settings;
    Object.assign(root.dataset, { effect, capture });
    applyPreset(controls.effect.selectedOptions[0], effect, direction === 'random' ? randomDirection : direction);
    for (const name of ['duration', 'delay']) {
        document.getElementById(`${name}-value`).value = `${settings[name]} ms`;
        root.style.setProperty(`--vt-${name}`, `${settings[name]}ms`);
    }
    root.style.setProperty('--vt-easing', settings.easing);
    refreshCode();
    return settings;
}

function settingsUrl(href, settings, theme) {
    const url = new URL(href, location.href);
    for (const { name } of fields) {
        if (settings) url.searchParams.set(name, settings[name]);
        else url.searchParams.delete(name);
    }
    if (theme) url.searchParams.set('theme', theme);
    else url.searchParams.delete('theme');
    return url;
}

function sharedTheme() {
    const theme = new URLSearchParams(location.search).get('theme');
    return root.dataset.theme === 'dark' || theme === 'light' ? root.dataset.theme : null;
}

function updateShopLinks(settings, theme) {
    for (const link of shopLinks) link.href = settingsUrl(link.href, settings, theme);
}

function restorePage() {
    const params = new URLSearchParams(location.search);
    const theme = params.get('theme');
    applyTheme(theme === 'dark' || theme === 'light' ? theme : readTab(themeKey));
    form.reset();
    const hasSettings = fields.some(({ name }) => params.has(name));
    for (const field of fields) {
        const value = params.get(field.name);
        if (value === null) continue;
        if (field.options) {
            if ([...field.options].some((option) => option.value === value && !option.disabled)) field.value = value;
        } else if (/^\d+(?:\.\d+)?$/.test(value) && Number(value) <= Number(field.max)) {
            field.value = value;
        }
    }
    const settings = applySettings();
    updateShopLinks(hasSettings ? settings : null, sharedTheme());
}

function savePanelState() {
    writeTab(panelKey, panel.open ? null : 'closed');
}

function writeSettingsUrl(settings, theme = sharedTheme()) {
    const url = settingsUrl(location.href, settings, theme);
    if (url.href !== location.href) history.replaceState(history.state, '', url);
    updateShopLinks(settings, theme);
    shareInput.hidden = true;
    shareStatus.textContent = '';
}

function resetSettings() {
    form.reset();
    applySettings();
    writeSettingsUrl(null);
}

function saveSettings() {
    writeSettingsUrl(applySettings());
}

function chooseDifferent(field, values) {
    const choices = values.filter((value) => value !== field.value);
    if (choices.length) field.value = pick(choices);
}

function randomizeSettings() {
    for (const name of ['effect', 'capture', 'direction', 'easing']) {
        const field = controls[name];
        const selector = name === 'effect' ? '[data-custom] option' : 'option';
        const values = [...field.querySelectorAll(selector)].filter((option) => !option.disabled).map((option) => option.value);
        chooseDifferent(field, values);
    }
    chooseDifferent(controls.duration, ['200', '250', '300', '350', '400', '450', '500', '550', '600']);
    chooseDifferent(controls.delay, ['0', '50', '100', '150']);
    saveSettings();
    const destinations = [...shopLinks].filter(link => link.origin === location.origin && link.pathname !== location.pathname);
    const next = destinations.find(link => link.closest('main')) || destinations[0];
    if (next) location.assign(next.href);
}

function skipIfDisabled(event) {
    if (controls.effect.value === 'none') event.viewTransition?.skipTransition();
}

async function copyText(text, status, label, selectText) {
    try {
        await navigator.clipboard.writeText(text);
        status.textContent = `${label} copied.`;
    } catch {
        selectText();
        status.textContent = `${label} selected. Use your browser’s copy command.`;
    }
}

if (!CSS.supports('view-transition-group', 'storefront')) {
    const nested = controls.capture.querySelector('[value="nested"]');
    nested.disabled = true;
    nested.textContent += ' (unavailable)';
}
const navigation = performance.getEntriesByType('navigation')[0];
const previousPage = new URL(document.referrer || location.origin);
const shopPath = new URL(document.querySelector('.wordmark').href).pathname;
if (navigation?.type === 'navigate' && previousPage.origin === location.origin && previousPage.pathname.startsWith(shopPath)) {
    panel.open = readTab(panelKey) !== 'closed';
}
restorePage();
themeToggle.hidden = false;
themeToggle.addEventListener('click', () => {
    applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
    writeTab(themeKey, root.dataset.theme);
    writeSettingsUrl(applySettings(), root.dataset.theme);
});
form.addEventListener('input', saveSettings);
form.querySelector('[data-reset]').addEventListener('click', resetSettings);
form.querySelector('[data-random]').addEventListener('click', randomizeSettings);
form.querySelector('[data-copy-url]').addEventListener('click', () => {
    const url = settingsUrl(location.href, applySettings(), root.dataset.theme).href;
    shareInput.hidden = true;
    copyText(url, shareStatus, 'URL', () => {
        shareInput.hidden = false;
        shareInput.value = url;
        shareInput.focus();
        shareInput.select();
    });
});
panel.addEventListener('toggle', (event) => {
    if (event.target === panel) savePanelState();
});
window.addEventListener('pagehide', savePanelState);
codePanel.querySelector('button').addEventListener('click', () => {
    copyText(code.textContent, copyStatus, 'Code', () => window.getSelection().selectAllChildren(code));
});
window.addEventListener('pageswap', (event) => {
    const random = event.viewTransition && controls.direction.value === 'random' && !controls.direction.disabled;
    if (random) {
        randomDirection = pick(directionOptions.filter((direction) => direction !== randomDirection));
        applySettings();
    }
    writeTab(directionKey, random ? randomDirection : null);
    skipIfDisabled(event);
});
window.addEventListener('pagereveal', (event) => {
    if (event.viewTransition) {
        const outgoingDirection = readTab(directionKey);
        if (directionOptions.includes(outgoingDirection)) randomDirection = outgoingDirection;
        writeTab(directionKey, null);
        restorePage();
    }
    skipIfDisabled(event);
});
window.addEventListener('pageshow', (event) => {
    if (event.persisted) restorePage();
});

if (!supported) {
    document.querySelector('#transition-status').textContent = 'Page transitions are unavailable in this browser.';
}
panel.hidden = false;

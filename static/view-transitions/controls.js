const panel = document.querySelector('.playground');
const form = panel.querySelector('form');
const controls = form.elements;
const fields = [...controls].filter((field) => field.name);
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
const storageKey = 'kershner:view-transitions';
const supported = 'PageRevealEvent' in window && 'viewTransition' in PageRevealEvent.prototype;
const directions = {
    left: { axis: 'X', sign: -1, wipe: 'inset(0 0 0 100%)' },
    right: { axis: 'X', sign: 1, wipe: 'inset(0 100% 0 0)' },
    up: { axis: 'Y', sign: -1, wipe: 'inset(100% 0 0 0)' },
    down: { axis: 'Y', sign: 1, wipe: 'inset(0 0 100% 0)' },
};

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
        if (keyframes.has(animation)) {
            const name = `vt-${effect}-${suffix}`;
            used.set(name, keyframes.get(animation));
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
            const declarations = [];
            for (const property of Array.from(frame.style)) {
                const declaration = frame.style.getPropertyValue(property);
                const variable = /^var\((--[\w-]+)(?:,\s*(.+))?\)$/.exec(declaration);
                if (!variable) {
                    declarations.push(`${property}: ${declaration};`);
                    continue;
                }
                const resolved = computed.getPropertyValue(variable[1]).trim();
                if (resolved || property === 'clip-path') declarations.push(`${property}: ${resolved || variable[2]};`);
            }
            return cssBlock(frame.keyText, declarations);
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
    const { effect, capture } = settings;
    Object.assign(root.dataset, { effect, capture });
    applyPreset(controls.effect.selectedOptions[0], effect, settings.direction);
    for (const name of ['duration', 'delay']) {
        const input = controls[name];
        const value = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : Number(input.defaultValue);
        root.style.setProperty(`--vt-${name}`, `${Math.min(Number(input.max), Math.max(0, value))}ms`);
    }
    root.style.setProperty('--vt-easing', settings.easing);
    refreshCode();
    return settings;
}

function restorePage(reset = false) {
    applyTheme(readTab(themeKey));
    panel.open = readTab(panelKey) !== 'closed';
    form.reset();
    try {
        const saved = reset ? {} : JSON.parse(readTab(storageKey)) ?? {};
        for (const field of fields) {
            if (typeof saved[field.name] === 'string') field.value = saved[field.name];
        }
    } catch {
        // Malformed saved settings leave the form defaults in place.
    }
    applySettings();
}

function savePanelState() {
    writeTab(panelKey, panel.open ? null : 'closed');
}

function resetSettings() {
    writeTab(storageKey, null);
    form.reset();
    applySettings();
}

function saveSettings() {
    writeTab(storageKey, JSON.stringify(applySettings()));
}

function chooseDifferent(field, values) {
    const choices = values.filter((value) => value !== field.value);
    if (choices.length) field.value = choices[Math.floor(Math.random() * choices.length)];
}

function randomizeSettings() {
    for (const name of ['effect', 'capture', 'direction', 'easing']) {
        const field = controls[name];
        const selector = name === 'effect' ? '[data-custom] option' : 'option';
        const values = [...field.querySelectorAll(selector)].filter((option) => !option.disabled).map((option) => option.value);
        chooseDifferent(field, values);
    }
    for (const [field, minimum, step] of [[controls.duration, 50, 50], [controls.delay, 0, Number(controls.delay.step)]]) {
        const count = Math.floor((Number(field.max) - minimum) / step) + 1;
        chooseDifferent(field, Array.from({ length: count }, (_, index) => String(minimum + index * step)));
    }
    saveSettings();
}

function configureTransition(event) {
    if (!event.viewTransition) return;
    const effect = controls.effect.value;
    if (effect === 'none') event.viewTransition.skipTransition();
    else event.viewTransition.types?.add(`demo-${effect}`);
}

const reloaded = performance.getEntriesByType('navigation')[0]?.type === 'reload';
if (reloaded) writeTab(storageKey, null);
restorePage(reloaded);
themeToggle.hidden = false;
themeToggle.addEventListener('click', () => {
    applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
    writeTab(themeKey, root.dataset.theme);
    refreshCode();
});
form.addEventListener('input', saveSettings);
form.querySelector('[data-reset]').addEventListener('click', resetSettings);
form.querySelector('[data-random]').addEventListener('click', randomizeSettings);
panel.addEventListener('toggle', (event) => {
    if (event.target === panel) savePanelState();
});
window.addEventListener('pagehide', savePanelState);
codePanel.querySelector('button').addEventListener('click', async () => {
    const text = code.textContent;
    try {
        await navigator.clipboard.writeText(text);
        copyStatus.textContent = 'Copied';
    } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        copyStatus.textContent = 'Code selected. Use your browser’s copy command.';
    }
});
window.addEventListener('pageswap', configureTransition);
window.addEventListener('pagereveal', (event) => {
    if (event.viewTransition) restorePage();
    configureTransition(event);
});
window.addEventListener('pageshow', (event) => {
    if (event.persisted) restorePage();
});

if (!supported) {
    document.querySelector('#transition-status').textContent = 'Page transitions are unavailable in this browser.';
}
if (!CSS.supports('view-transition-group', 'storefront')) {
    const nested = controls.capture.querySelector('[value="nested"]');
    nested.disabled = true;
    nested.textContent += ' (unavailable)';
}
panel.hidden = false;

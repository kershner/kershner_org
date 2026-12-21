window.PORTFOLIO_BASE_S3_URL = document.currentScript.dataset.baseUrl;

window.portfolio = {
    initialLoad: true,
    projectsPerPage: 0,
    projectsHtml: [],
    filteredProjects: [],
    colorChangeInterval: 10000,
    currentColor: '',
    projectColors: new Map(),
    elementColors: new Map(),
    colorAnimationFrame: undefined,
    debounceTimeout: undefined,
    currentFilterTerms: [],
};

const portfolio = window.portfolio;

portfolio.initColors = function() {
    try {
        portfolio.currentColor = sessionStorage.getItem('portfolio-color');
    } catch (_) {}

    portfolio.currentColor = portfolio.currentColor || randomColor({luminosity: 'bright'});
    document.documentElement.style.setProperty('--dynamic-color', portfolio.currentColor);

    window.addEventListener('pagehide', () => {
        try {
            const color = getComputedStyle(document.documentElement).getPropertyValue('--dynamic-color').trim();
            sessionStorage.setItem('portfolio-color', color);
        } catch (_) {}
    });
};

portfolio.init = function() {
    portfolio.stickyNav = document.querySelector('.sticky-nav');
    portfolio.projectsWrapper = document.querySelector('.projects-wrapper');
    portfolio.projectWrappers = document.getElementsByClassName('project-wrapper');
    portfolio.moreProjectsBtn = document.getElementById('more-projects-btn');
    portfolio.footer = document.querySelector('.footer');
    portfolio.projectsLink = document.querySelector('a[title="Projects"]');
    portfolio.projectSearch = document.getElementById('projectSearch');
    portfolio.suggestionsDiv = document.querySelector('.suggestions');
    portfolio.clearFiltersBtn = document.querySelector('.clearFiltersBtn');

    portfolio.initElementColors();
    portfolio.changeColors(false);
    portfolio.rotateColors();
};

portfolio.addProjectHtml = function() {
    portfolio.projectsWrapper.innerHTML = portfolio.filteredProjects.join('');
    portfolio.applyProjectColors();

    const currentDomain = window.location.hostname.replace(/^www\./, '');
    portfolio.projectsWrapper.querySelectorAll('a[target="_blank"]').forEach(link => {
        if (link.hostname.replace(/^www\./, '') === currentDomain) {
            link.removeAttribute('target');
        }
    });

    updateTechTagClasses();
    projectTagClickEvents();
    portfolio.revealProjects();
};

portfolio.projectKey = project => project.dataset.projectId || project.querySelector('.project-title').textContent;
portfolio.randomAccent = () => randomColor({luminosity: 'light'});

portfolio.setColor = (state, color) => {
    state.color = color;
    state.element.style.setProperty('--dynamic-color', color);
};

portfolio.applyProjectColors = function() {
    const waveHeights = [1.8, 1.65, 1.95];

    for (const project of portfolio.projectWrappers) {
        // Fall back to the title for project HTML still in the server's page cache.
        const key = portfolio.projectKey(project);
        if (!portfolio.projectColors.has(key)) {
            const wave = portfolio.projectColors.size % 6;
            const color = portfolio.randomAccent();
            const variation = Math.random();
            portfolio.projectColors.set(key, {
                color,
                wave,
                variation,
                waveHeight: `${(waveHeights[wave % 3] + variation * .14).toFixed(2)}rem`,
            });
        }
        const state = portfolio.projectColors.get(key);
        state.element = project;
        project.dataset.projectWave = state.wave;
        project.style.setProperty('--project-wave-height', state.waveHeight);
        project.style.setProperty('--project-wave-variation', state.variation);
        portfolio.setColor(state, state.color);
    }
};

portfolio.initElementColors = function() {
    const selectors = [
        '.footer a',
        '.sticky-nav-control',
        '.clearFiltersBtn',
        '.generic-btn',
        '.expand-menu-btn',
        '.big-call-to-action',
        '.big-name',
        '.sticky-nav',
        '.sticky-nav-title',
    ];
    document.querySelectorAll(selectors.join(', ')).forEach(element => {
        // Project controls inherit their project's accent instead.
        if (element.closest('.project-wrapper')) return;
        if (!portfolio.elementColors.has(element)) {
            portfolio.elementColors.set(element, {element, color: portfolio.randomAccent()});
        }
        const state = portfolio.elementColors.get(element);
        portfolio.setColor(state, state.color);
    });
};

portfolio.revealProjects = function() {
    portfolio.projectObserver?.disconnect();
    const animate = 'IntersectionObserver' in window &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    portfolio.projectObserver = animate ? new IntersectionObserver((entries, observer) => {
        if (portfolio.projectObserver !== observer) return;
        entries.filter(entry => !entry.isIntersecting).forEach(({target}) => {
            target.classList.remove('project-revealing');
            target.classList.add('project-reveal-pending');
        });
        const entering = entries.filter(entry => entry.isIntersecting).map(entry => entry.target);
        entering.forEach((project, index) => {
            project.style.setProperty('--project-reveal-delay', `${Math.min(index, 2) * 60}ms`);
            project.classList.replace('project-reveal-pending', 'project-revealing');
        });
    }) : null;

    portfolio.projectsWrapper.querySelectorAll('.project-wrapper').forEach(project => {
        project.classList.remove('project-revealing');
        project.classList.toggle('project-reveal-pending', animate);
        portfolio.projectObserver?.observe(project);
    });
};

portfolio.projectFilter = function() {
    portfolio.projectSearch.addEventListener('input', searchFilterInputHandler);
    portfolio.projectSearch.addEventListener('change', searchFilterInputHandler);

    portfolio.projectSearch.addEventListener('focus', () => {
        portfolio.projectSearch.classList.add('suggestions-active');
        showHideSuggestions('show');
    });

    portfolio.projectSearch.addEventListener('blur', () => {
        setTimeout(() => {
            portfolio.projectSearch.classList.remove('suggestions-active');
        }, 100);
    });

    const handleKeyEvent = (e) => {
        if (e.keyCode === 13 || e.key === 'Enter') {
            portfolio.projectSearch.classList.remove('suggestions-active');
            showHideSuggestions('hide');
        }
    };

    portfolio.projectSearch.addEventListener('keydown', handleKeyEvent);
    portfolio.projectSearch.addEventListener('keypress', handleKeyEvent);

    document.addEventListener('click', (event) => {
        if (!portfolio.projectSearch.contains(event.target)) {
            showHideSuggestions('hide');
        }
    });

    portfolio.clearFiltersBtn.addEventListener('click', () => {
        portfolio.projectSearch.value = '';
        portfolio.currentFilterTerms = [];
        portfolio.filteredProjects = portfolio.projectsHtml;
        portfolio.addProjectHtml();
    });
};

portfolio.searchSuggestions = function() {
    const suggestionFocusHandler = (e) => {
        if (e.type === 'click' || (e.type === 'keydown' && e.key === ' ')) {
            addOrRemoveFilterTerm(e.target.textContent);
        }
    };

    portfolio.suggestionsDiv.querySelectorAll('li').forEach((li) => {
        li.addEventListener('click', suggestionFocusHandler);
        li.addEventListener('keydown', suggestionFocusHandler);
    });
};

portfolio.scrollEvents = function() {
    updateFooterOnScroll();
    const updateStickyNav = () => {
        const nav = portfolio.stickyNav;
        nav.classList.toggle('is-stuck', nav.getBoundingClientRect().top <= parseFloat(getComputedStyle(nav).top));
    };
    updateStickyNav();

    if (portfolio.initialLoad && window.scrollY > 0) {
        portfolio.filteredProjects = portfolio.projectsHtml;
        portfolio.initialLoad = false;
        portfolio.addProjectHtml();
    }

    window.addEventListener('scroll', () => {
        if (portfolio.initialLoad) {
            portfolio.initialLoad = false;
            portfolio.addProjectHtml();
        }

        updateFooterOnScroll();
        updateStickyNav();
    });
};

portfolio.rotateColors = function() {
    window.rotateColorsInterval = setInterval(() => {
        portfolio.changeColors();
    }, portfolio.colorChangeInterval);
};

portfolio.changeColors = function(rotate = true) {
    if (rotate) {
        portfolio.currentColor = randomColor({luminosity: 'all'});
    }

    const root = document.documentElement;
    cancelAnimationFrame(portfolio.colorAnimationFrame);

    const styles = getComputedStyle(root);
    const durationValue = styles.getPropertyValue('--dynamic-color-duration').trim();
    const duration = parseFloat(durationValue) * (durationValue.endsWith('ms') ? 1 : 1000);
    const background = {element: root, color: styles.getPropertyValue('--dynamic-color')};
    const colors = [background, ...portfolio.projectColors.values(), ...portfolio.elementColors.values()]
        .map(state => ({
            state,
            start: state.color,
            target: state === background ? portfolio.currentColor
                : rotate ? portfolio.randomAccent() : state.color,
        }));

    if (!rotate || !duration || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        colors.forEach(({state, target}) => portfolio.setColor(state, target));
        return;
    }

    const toChannels = hex => [1, 3, 5].map(offset =>
        parseInt(hex.trim().slice(offset, offset + 2), 16));
    colors.forEach(color => {
        color.start = toChannels(color.start);
        color.target = toChannels(color.target);
    });
    const startedAt = performance.now();

    // Update accents directly to keep inherited text and borders in sync.
    const animate = (now) => {
        const progress = Math.max(0, Math.min((now - startedAt) / duration, 1));
        const eased = progress * progress * (3 - 2 * progress);
        colors.forEach(({state, start, target}) => {
            portfolio.setColor(state, '#' + start.map((channel, index) => {
                return Math.round(channel + (target[index] - channel) * eased)
                    .toString(16).padStart(2, '0');
            }).join(''));
        });
        if (progress < 1) {
            portfolio.colorAnimationFrame = requestAnimationFrame(animate);
        }
    };

    portfolio.colorAnimationFrame = requestAnimationFrame(animate);
};

const projectsClickHandler = (e) => {
    e.preventDefault();

    window.scrollBy(0, 1);

    setTimeout(() => {
        portfolio.stickyNav.scrollIntoView({block: 'start'});
    }, 20);
};

const updateFooterOnScroll = () => {
    const isAtTop = window.scrollY <= 0;
    if (isAtTop === portfolio.footerAtTop) return;

    const wasAtTop = portfolio.footerAtTop;
    portfolio.footerAtTop = isAtTop;
    portfolio.footerExit = null;
    const animations = isAtTop || wasAtTop ? portfolio.footer.getAnimations({subtree: true}) : [];
    const startTime = isAtTop ? 0 : Math.max(0, ...animations.map(animation => animation.currentTime));
    portfolio.footer.classList.toggle('fixed', isAtTop || animations.length > 0);
    animations.forEach(animation => {
        animation.currentTime = startTime;
        animation.playbackRate = isAtTop ? 1 : -3;
        animation.play();
    });

    if (isAtTop) {
        if (wasAtTop === false) portfolio.revealProjects();
    } else {
        const exit = Promise.allSettled(animations.map(animation => animation.finished));
        portfolio.footerExit = exit;
        exit.then(() => {
            if (portfolio.footerExit !== exit) return;
            portfolio.footer.classList.remove('fixed');
            animations.forEach(animation => {
                animation.playbackRate = 1;
                animation.finish();
            });
        });
    }

    portfolio.projectsLink?.removeEventListener('click', projectsClickHandler);
    if (isAtTop) portfolio.projectsLink?.addEventListener('click', projectsClickHandler);
};

const showHideSuggestions = (action) => {
    if (action === 'hide') {
        portfolio.suggestionsDiv.classList.add('hidden');
    } else if (action === 'show') {
        portfolio.suggestionsDiv.classList.remove('hidden');
    }
};

const searchFilterInputHandler = (e) => {
    clearTimeout(portfolio.debounceTimeout);

    portfolio.debounceTimeout = setTimeout(() => {
        const searchValue = e.target.value
            .split(',')
            .map((term) => term.trim())
            .filter(Boolean);

        portfolio.clearFiltersBtn.classList.toggle('hidden', !searchValue.length);
        portfolio.currentFilterTerms = searchValue;

        const selectors = ['.project-tags', '.project-blurb', '.project-title'];

        const filteredHtmlEntries = searchValue.flatMap((term) => {
            return filterHtmlEntries(portfolio.projectsHtml, term, selectors, true);
        });

        const uniqueHtmlArray = [...new Set(filteredHtmlEntries)];

        if (!uniqueHtmlArray.length && searchValue.length) {
            portfolio.projectsWrapper.innerHTML = `<div class='no-projects-found'>No projects matching filter values: <span>${searchValue.join(', ')}</span></div>`;
        } else if (!areArraysEqual(filteredHtmlEntries, portfolio.filteredProjects)) {
            portfolio.filteredProjects = uniqueHtmlArray.length ? uniqueHtmlArray : portfolio.projectsHtml;
            portfolio.addProjectHtml();
            document.getElementById('projects-wrapper-anchor').scrollIntoView({block: 'start'});
        }
    }, 300);
};

const filterHtmlEntries = (htmlList, substring, selectors, strict = false) => {
    const targetTextMatcher = strict
        ? new RegExp(`\\b${substring}\\b`, 'i')
        : new RegExp(substring, 'i');

    return htmlList
        .filter((htmlString) => {
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = htmlString;

            return selectors.some((selector) => {
                const targetElement = tempDiv.querySelector(selector);
                const targetText = targetElement ? targetElement.textContent.toLowerCase() : '';

                return targetTextMatcher.test(targetText);
            });
        })
        .map((filteredHtml) => {
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = filteredHtml;

            return tempDiv.innerHTML;
        });
};

const updateTechTagClasses = () => {
    const techTags = document.querySelectorAll('.tech-tag');

    techTags.forEach((tag) => {
        const tagText = tag.textContent.toLowerCase();
        const shouldApplyClass = portfolio.currentFilterTerms.length && portfolio.currentFilterTerms.some((substring) => {
            return tagText.includes(substring.toLowerCase());
        });

        tag.classList.toggle('dynamic-color', Boolean(shouldApplyClass));
    });
};

const projectTagClickEvents = () => {
    document.querySelectorAll('.project-tags .tech-tag').forEach((tag) => {
        tag.addEventListener('click', (e) => {
            e.target.classList.toggle('dynamic-color');
            addOrRemoveFilterTerm(e.target.textContent);
        });
    });
};

const addOrRemoveFilterTerm = (text) => {
    const index = portfolio.currentFilterTerms.indexOf(text);

    if (index !== -1) {
        portfolio.currentFilterTerms.splice(index, 1);
    } else {
        portfolio.currentFilterTerms.push(text);
    }

    portfolio.projectSearch.value = portfolio.currentFilterTerms;
    portfolio.projectSearch.dispatchEvent(new Event('input'));
};

portfolio.initColors();

document.addEventListener('DOMContentLoaded', () => {
    portfolio.init();
    window.dispatchEvent(new Event('portfolioReady'));
});

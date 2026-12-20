// ESLint flat config for the public marketing JavaScript.
// - js/experience/** and the investment-intelligence domain scripts are native ES modules (loaded with
//   type="module"), so they are parsed with sourceType 'module'.
// - Everything else under js/ is a classic script.
// No `globals` package is installed (zero-dependency repo), so the browser globals in use are listed here.

const browserGlobals = {
    window: 'readonly',
    document: 'readonly',
    navigator: 'readonly',
    location: 'readonly',
    self: 'readonly',
    console: 'readonly',
    localStorage: 'readonly',
    sessionStorage: 'readonly',
    fetch: 'readonly',
    FormData: 'readonly',
    URL: 'readonly',
    URLSearchParams: 'readonly',
    Blob: 'readonly',
    setTimeout: 'readonly',
    setInterval: 'readonly',
    clearInterval: 'readonly',
    clearTimeout: 'readonly',
    requestAnimationFrame: 'readonly',
    cancelAnimationFrame: 'readonly',
    requestIdleCallback: 'readonly',
    performance: 'readonly',
    matchMedia: 'readonly',
    getComputedStyle: 'readonly',
    innerWidth: 'readonly',
    innerHeight: 'readonly',
    devicePixelRatio: 'readonly',
    scrollY: 'readonly',
    IntersectionObserver: 'readonly',
    ResizeObserver: 'readonly',
    MutationObserver: 'readonly',
    Path2D: 'readonly',
    Image: 'readonly',
    HTMLElement: 'readonly',
    CustomEvent: 'readonly',
    alert: 'readonly',
    dataLayer: 'writable',
    showToast: 'readonly',
    firebase: 'readonly'
};

const rules = {
    'no-undef': 'error',
    'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }]
};

const moduleFiles = [
    'js/experience/**/*.js',
    'js/pages/**/*.js',
    'js/lib/**/*.js',
    'js/utils/**/*.js',
    'domains/investment-intelligence/analytics/scripts/**/*.js'
];

module.exports = [
    {
        files: moduleFiles,
        languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: browserGlobals },
        rules
    },
    {
        files: ['js/**/*.js'],
        ignores: moduleFiles,
        languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: browserGlobals },
        rules
    }
];

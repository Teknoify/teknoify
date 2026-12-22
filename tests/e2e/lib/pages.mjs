// The public pages: 14 marketing pages plus the demo.
export const PAGES = [
    '/',
    '/pages/ai-agent',
    '/pages/ai-assistant',
    '/pages/api',
    '/pages/financial-indicators',
    '/pages/gizlilik',
    '/pages/hizmet-sozlesmesi',
    '/pages/investment-analytics',
    '/pages/kullanim-sartlari',
    '/pages/kvkk',
    '/pages/rpa',
    '/pages/subscription',
    '/pages/training-consulting',
    '/pages/webscraping',
    '/demo/'
];

export const pageName = (p) => (p === '/' ? 'home' : p.split('/').filter(Boolean).pop());

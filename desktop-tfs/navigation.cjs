'use strict';

function webUrl(value) {
    try {
        const url = new URL(value);
        if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url;
    } catch {}
    return null;
}

function adminUrl(value) {
    const url = webUrl(value);
    if (url?.protocol !== 'https:' || url.pathname !== '/admin.html' || url.search || url.hash) {
        throw new Error('TFS admin URL must be HTTPS and end in /admin.html');
    }
    return url;
}

function navigationPolicy(admin) {
    const trusted = value => webUrl(value)?.origin === admin.origin;
    return {
        trusted,
        external: value => webUrl(value)?.href,
        permitsNotification: (permission, origin, mainFrame) =>
            permission === 'notifications' && mainFrame === true && trusted(origin)
    };
}

module.exports = { adminUrl, navigationPolicy };

'use strict';

window.bindAdvertisements = function bindAdvertisements({ apiBase, escapeHtml }) {
    const route = apiBase + '/admin/advertisements';
    const form = document.getElementById('advertisement-form');
    const file = document.getElementById('advertisement-media-input');
    const filename = document.getElementById('advertisement-media-filename');
    const preview = document.getElementById('advertisement-media-preview');
    const list = document.getElementById('advertisements-list');
    const message = document.getElementById('advertisement-message');
    const submit = document.getElementById('advertisement-submit');
    const cancel = document.getElementById('advertisement-cancel-edit');
    const types = new Set(file.accept.split(','));
    const labels = { ACTIVE: 'Фаъол', PAUSED: 'Ғайрифаъол', SCHEDULED: 'Интизори нашр', EXPIRED: 'Муҳлаташ тамом шуд' };
    const datetime = new Intl.DateTimeFormat('tg-TJ', { dateStyle: 'short', timeStyle: 'short' });
    let rows = [];
    let edited = null;
    let objectUrl = '';
    let busy = false;
    let generation = 0;

    function announce(text, error = false) {
        message.textContent = text;
        message.classList.toggle('text-red-400', error);
    }

    async function request(url, options, signal) {
        const response = await fetch(url, { ...options, signal, cache: 'no-store' });
        const body = await response.json();
        if (!response.ok) {
            throw Object.assign(new Error(body.message || 'Дархост иҷро нашуд.'), { status: response.status });
        }
        return body;
    }

    function mediaUrl(value) {
        if (typeof value !== 'string') return '';
        if (/^\/media\/ads\/[a-f0-9.-]+$/i.test(value)) return value;
        try {
            const url = new URL(value);
            if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
        } catch {}
        return '';
    }

    function localTime(value) {
        const date = new Date(value);
        const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
        return local.toISOString().slice(0, 19);
    }

    // Объектный URL живёт только пока отображается выбранный локальный файл.
    function previewMedia() {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = '';
        preview.replaceChildren();
        preview.classList.add('hidden');
        file.setCustomValidity('');
        const chosen = file.files[0];
        let url = mediaUrl(form.elements.mediaUrl.value);
        let video = form.elements.mediaKind.value === 'video';
        filename.textContent = chosen?.name || (edited ? 'Файл ё пайванди қаблӣ нигоҳ дошта мешавад' : 'Файл интихоб нашудааст');
        if (chosen) {
            video = chosen.type.startsWith('video/');
            const limit = (video ? 20 : 8) * 1024 * 1024;
            if (!types.has(chosen.type) || !chosen.size || chosen.size > limit) {
                file.value = '';
                filename.textContent = 'Файл интихоб нашудааст';
                announce(video ? 'Видео бояд MP4 ё WebM ва то 20 МБ бошад.' : 'Акс бояд JPG, PNG, GIF ё WebP ва то 8 МБ бошад.', true);
                return;
            }
            objectUrl = URL.createObjectURL(chosen);
            url = objectUrl;
        } else if (!url && edited) {
            url = mediaUrl(edited.mediaUrl);
            video = edited.mediaType.startsWith('video/');
        }
        if (!url) return;
        const item = document.createElement(video ? 'video' : 'img');
        item.className = 'w-full max-h-64 object-contain';
        if (video) {
            item.controls = true;
            item.playsInline = true;
            item.preload = 'metadata';
        } else {
            item.alt = 'Пешнамоиши реклама';
        }
        item.addEventListener('error', () => {
            if (!item.isConnected) return;
            if (chosen) file.setCustomValidity('Файл хонда нашуд.');
            announce('Пешнамоиш дастрас нест. Файл ё пайвандро санҷед.', true);
        }, { once: true });
        item.src = url;
        preview.append(item);
        preview.classList.remove('hidden');
    }

    function reset() {
        edited = null;
        form.reset();
        cancel.classList.add('hidden');
        submit.textContent = 'Сабти реклама';
        previewMedia();
    }

    function edit(row) {
        reset();
        edited = row;
        for (const key of ['id', 'title', 'description', 'buttonText', 'linkUrl', 'priority', 'active']) {
            form.elements[key].value = String(row[key] ?? '');
        }
        form.elements.startsAt.value = localTime(row.startsAt);
        form.elements.expiresAt.value = localTime(row.expiresAt);
        form.elements.mediaUrl.value = /^https?:\/\//i.test(row.mediaUrl) ? row.mediaUrl : '';
        form.elements.mediaKind.value = row.mediaType.startsWith('video/') ? 'video' : 'image';
        cancel.classList.remove('hidden');
        submit.textContent = 'Нав кардани реклама';
        previewMedia();
        form.elements.title.focus();
    }

    const samePriority = row => rows.filter(item => item.priority === row.priority);

    function render() {
        list.innerHTML = rows.length ? rows.map(row => {
            const id = escapeHtml(row.id);
            const url = escapeHtml(mediaUrl(row.mediaUrl));
            const group = samePriority(row);
            const index = group.indexOf(row);
            const media = row.mediaType.startsWith('image/')
                ? '<img loading="lazy" src="' + url + '" alt="' + escapeHtml(row.title) + '" class="h-40 w-full rounded-xl bg-black object-contain">'
                : '<video preload="none" controls playsinline src="' + url + '" class="h-40 w-full rounded-xl bg-black object-contain"></video>';
            function action(name, label, disabled = false) {
                return '<button type="button" data-ad-action="' + name + '" data-ad-id="' + id +
                    '" class="min-h-10 rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 disabled:opacity-40"' +
                    (disabled ? ' disabled' : '') + '>' + label + '</button>';
            }
            return '<article class="rounded-2xl border border-slate-800 bg-slate-950/50 p-4">' + media +
                '<h3 class="mt-3 font-black text-white">' + escapeHtml(row.title) + '</h3><p class="mt-1 text-xs text-slate-400">' +
                escapeHtml(row.description) + '</p><p class="my-2 text-xs text-slate-400">' + labels[row.status] +
                ' · Афзалият ' + escapeHtml(row.priority) + '</p><p class="text-xs text-slate-400">' +
                escapeHtml(datetime.format(new Date(row.startsAt))) + ' – ' + escapeHtml(datetime.format(new Date(row.expiresAt))) +
                '</p><div class="mt-3 flex flex-wrap gap-2">' +
                action('edit', 'Таҳрир') + action('toggle', row.status === 'EXPIRED' ? 'Нашри такрорӣ' : row.active ? 'Хомӯш кардан' : 'Фаъол кардан') +
                action('up', '↑ Боло', index === 0) + action('down', '↓ Поён', index === group.length - 1) +
                action('delete', 'Нест кардан') + '</div></article>';
        }).join('') : '<p class="text-xs text-slate-400">Ҳоло реклама нест.</p>';
    }

    async function load() {
        const current = ++generation;
        announce('Рекламаҳо бор мешаванд…');
        try {
            const result = await request(route);
            if (current !== generation) return;
            rows = result.advertisements;
            render();
            announce(rows.length + ' реклама');
        } catch (error) {
            if (current === generation) announce(error.message, true);
        }
    }

    async function write(task) {
        if (busy) return;
        const current = generation;
        busy = true;
        submit.disabled = true;
        try {
            await task();
            if (current === generation) await load();
        } catch (error) {
            if (current === generation) {
                if (error.status === 409) await load();
                announce(error.message, true);
            }
        } finally {
            busy = false;
            submit.disabled = false;
        }
    }

    // Сохраняем время устройства как UTC, чтобы сервер и WebView сравнивали один момент.
    form.addEventListener('submit', event => {
        event.preventDefault();
        const body = new FormData(form);
        for (const field of ['startsAt', 'expiresAt']) {
            const value = body.get(field);
            if (value) body.set(field, new Date(value).toISOString());
        }
        if (!file.files.length) body.delete('media');
        const id = edited?.id;
        const current = generation;
        write(async () => {
            await request(id ? route + '/' + encodeURIComponent(id) : route, { method: id ? 'PATCH' : 'POST', body });
            if (current === generation) reset();
        });
    });

    list.addEventListener('click', event => {
        const button = event.target.closest('[data-ad-action]');
        const row = rows.find(item => item.id === button?.dataset.adId);
        if (!row || busy) return;
        const action = button.dataset.adAction;
        if (action === 'edit') return edit(row);
        if (action === 'delete' && !window.confirm('Ин рекламаро нест мекунед?')) return;
        const url = route + '/' + encodeURIComponent(row.id);
        const current = generation;
        write(async () => {
            if (action === 'up' || action === 'down') {
                const group = samePriority(row);
                const ids = group.map(item => item.id);
                const index = group.indexOf(row);
                const neighbor = action === 'up' ? index - 1 : index + 1;
                [ids[index], ids[neighbor]] = [ids[neighbor], ids[index]];
                await request(route + '/order', {
                    method: 'PUT', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ priority: row.priority, ids })
                });
            } else if (action === 'delete') {
                await request(url, { method: 'DELETE' });
                if (current === generation && edited?.id === row.id) reset();
            } else if (action === 'toggle') {
                const body = new FormData();
                body.set('active', String(!row.active || row.status === 'EXPIRED'));
                body.set('restart', String(row.status === 'EXPIRED'));
                await request(url, { method: 'PATCH', body });
            }
        });
    });

    cancel.addEventListener('click', reset);
    file.addEventListener('change', previewMedia);
    form.elements.mediaUrl.addEventListener('change', previewMedia);
    form.elements.mediaKind.addEventListener('change', previewMedia);

    return {
        load,
        clear() {
            generation++;
            reset();
            rows = [];
            list.replaceChildren();
            announce('');
        }
    };
};

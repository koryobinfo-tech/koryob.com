(() => {
    'use strict';
    const base = '/api/admin/chat';
    const nodes = Object.fromEntries([
        'section', 'badge', 'notice', 'notice-button', 'threads', 'more-threads', 'title',
        'history', 'more-messages', 'form', 'message', 'photo', 'preview', 'remove', 'send', 'error'
    ].map(name => [name, document.getElementById(name === 'section' ? 'chat-section' : 'support-' + name)]));
    const types = ['image/jpeg', 'image/png', 'image/webp'];
    const stamp = new Intl.DateTimeFormat('tg', { dateStyle: 'short', timeStyle: 'short' });
    let session, interval, thread, unreadId, draft, polling;
    let threadRows = new Map(), messageRows = new Map(), threadCursor, messageCursor, sentDraft;
    let desktopNotification, previewUrl;

    async function request(path, options = {}) {
        const response = await fetch(base + path, {
            credentials: 'same-origin', cache: 'no-store', ...options,
            signal: AbortSignal.timeout(options.method === 'POST' ? 30000 : 12000),
            ...(options.data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options.data) } : {})
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Паёмрасонӣ дастрас нест.');
        return result;
    }

    function setError(message = '') {
        nodes.error.textContent = message;
    }

    function resetConversation() {
        thread = undefined;
        draft = undefined;
        sentDraft = undefined;
        messageCursor = null;
        messageRows = new Map();
        nodes.form.reset();
        previewAttachment();
        nodes.form.hidden = true;
        nodes.history.replaceChildren();
        nodes['more-messages'].hidden = true;
        nodes.title.textContent = 'Суҳбатро интихоб кунед';
        setError();
    }

    const opened = () => !nodes.section.classList.contains('hidden') && !document.hidden;
    const endpoint = id => '/' + encodeURIComponent(id);

    function renderThreads() {
        // Кнопки хранят только идентификатор, а имена клиентов выводятся как текст.
        const focusedId = document.activeElement?.dataset.customerId;
        const rows = [...threadRows.values()].sort((a, b) => b.latest - a.latest);
        const buttons = rows.map(row => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.customerId = row.customerId;
            button.setAttribute('aria-pressed', String(thread?.customerId === row.customerId));
            button.textContent = [row.name, row.phone, row.unread ? '(' + row.unread + ')' : ''].filter(Boolean).join(' · ');
            button.addEventListener('click', () => openThread(row));
            return button;
        });
        nodes.threads.replaceChildren(...buttons);
        if (!buttons.length) nodes.threads.textContent = 'Ҳанӯз паёме нест.';
        if (focusedId) buttons.find(button => button.dataset.customerId === focusedId)?.focus();
        nodes['more-threads'].hidden = !threadCursor;
    }

    function appendMessage(item, customerId) {
        const article = document.createElement('article');
        article.className = item.sender === 'manager' ? 'support-message own' : 'support-message';
        const time = document.createElement('small');
        time.textContent = (item.sender === 'manager' ? 'Шумо' : 'Муштарӣ') + ' · ' + stamp.format(new Date(item.createdAt));
        article.append(time);
        if (item.sender === 'manager') {
            const receipt = document.createElement('small');
            receipt.className = 'support-receipt';
            receipt.textContent = item.read ? 'Хонда шуд' : 'Сабт шуд';
            article.append(receipt);
        }
        if (item.text) {
            const text = document.createElement('p');
            text.textContent = item.text;
            article.append(text);
        }
        if (item.hasPhoto) {
            const show = document.createElement('button');
            show.type = 'button';
            show.textContent = 'Кушодани акс';
            show.addEventListener('click', () => {
                const image = document.createElement('img');
                image.alt = 'Акси паём';
                show.disabled = true;
                image.addEventListener('load', () => show.replaceWith(image), { once: true });
                image.addEventListener('error', () => {
                    show.disabled = false;
                    setError('Акс бор нашуд. Дубора кӯшиш кунед.');
                }, { once: true });
                image.src = base + endpoint(customerId) + '/photos/' + item.id;
            });
            article.append(show);
        }
        messageRows.set(item.id, article);
    }

    async function loadMessages(selected, before) {
        const route = endpoint(selected.customerId);
        const page = await request(route + '/messages' + (before ? '?before=' + before : ''));
        if (!session || thread !== selected || !opened()) return;
        const history = nodes.history;
        const previousHeight = history.scrollHeight;
        const previousIds = [...messageRows.keys()].sort((a, b) => a - b);
        const gap = !before && page.before && page.messages[0]?.id > previousIds.at(-1);
        if (gap) messageRows.clear();
        for (const item of page.messages) {
            const rendered = messageRows.get(item.id);
            if (!rendered) appendMessage(item, selected.customerId);
            else if (item.sender === 'manager' && item.read)
                rendered.querySelector('.support-receipt').textContent = 'Хонда шуд';
        }
        if (!previousIds.length || previousIds.length !== messageRows.size || gap) {
            const entries = [...messageRows.entries()].sort((a, b) => a[0] - b[0]);
            history.replaceChildren(...entries.map(([, node]) => node));
            if (!entries.length) history.textContent = 'Ҳанӯз паёме нест.';
            history.scrollTop = before ? history.scrollTop + history.scrollHeight - previousHeight : history.scrollHeight;
        }
        if (before || gap || !previousIds.length) messageCursor = page.before;
        nodes['more-messages'].hidden = !messageCursor;
        const ids = page.messages.filter(item => item.sender === 'customer' && !item.read).map(item => item.id);
        if (ids.length) await request(route + '/read', { method: 'PATCH', data: { ids } });
    }

    async function loadThreads(before) {
        const current = session;
        const page = await request('/threads' + (before ? '?before=' + before : ''));
        if (session !== current || !opened()) return;
        if (before || !threadRows.size) threadCursor = page.before;
        for (const row of page.threads) threadRows.set(row.customerId, row);
        if (!threadCursor && threadRows.size === page.threads.length) threadCursor = page.before;
        renderThreads();
    }

    function updateComposer() {
        const busy = Boolean(sentDraft);
        nodes.message.disabled = busy;
        nodes.photo.disabled = busy;
        nodes.remove.hidden = !nodes.photo.files.length;
        nodes.remove.disabled = busy;
        nodes.send.disabled = busy || !navigator.onLine || (!nodes.message.value.trim() && !nodes.photo.files.length);
        nodes.send.textContent = busy ? 'Фиристода мешавад…' : draft ? 'Дубора фиристодан' : 'Фиристодан';
    }

    async function openThread(row) {
        resetConversation();
        const selected = { ...row };
        thread = selected;
        nodes.title.textContent = selected.name;
        nodes.form.hidden = false;
        updateComposer();
        renderThreads();
        try {
            await loadMessages(selected);
        } catch (error) {
            if (thread === selected) setError(error.message);
        }
    }

    function refreshBadge(result) {
        nodes.badge.hidden = !result.unread;
        nodes.badge.textContent = result.unread > 99 ? '99+' : String(result.unread);
        if (result.latest > (unreadId ?? 0) && !opened()) {
            nodes.notice.hidden = false;
            if (unreadId !== undefined && typeof Notification === 'function' && Notification.permission === 'granted') {
                try {
                    desktopNotification?.close();
                    desktopNotification = new Notification('TFS Manager', { body: 'Паёми нав аз муштарӣ', tag: 'tfs-support-chat' });
                    desktopNotification.onclick = () => { window.focus(); nodes['notice-button'].click(); };
                } catch {
                    // Встроенное уведомление остаётся доступно при отказе ОС.
                }
            }
        }
        if (!result.unread || opened()) nodes.notice.hidden = true;
        unreadId = result.latest;
    }

    async function refresh() {
        if (!session || polling === session || !navigator.onLine) return;
        const current = session;
        if (document.hidden && typeof Notification !== 'function') return;
        polling = current;
        try {
            const result = await request('/unread');
            if (session !== current) return;
            refreshBadge(result);
            if (opened()) {
                if (thread) await loadMessages(thread);
                await loadThreads();
            }
        } catch (error) {
            if (session === current && opened()) setError(error.message);
        } finally {
            if (polling === current) polling = undefined;
        }
    }

    // Черновик сохраняется при сетевом сбое. Повтор не дублирует отправленный паём.
    nodes.form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!thread || sentDraft || nodes.send.disabled) return;
        const selected = thread, current = session, send = {};
        sentDraft = send;
        updateComposer();
        setError();
        try {
            if (!draft) {
                const file = nodes.photo.files[0];
                let photo;
                if (file) {
                    if (!types.includes(file.type) || file.size > 3 * 1024 * 1024)
                        throw new Error('Акс бояд JPG, PNG ё WebP ва то 3 МБ бошад.');
                    const data = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result.split(',')[1]);
                        reader.onerror = () => reject(new Error('Акс хонда нашуд.'));
                        reader.readAsDataURL(file);
                    });
                    photo = { type: file.type, data };
                }
                if (thread !== selected || session !== current) return;
                draft = { clientId: crypto.randomUUID(), text: nodes.message.value.trim(), photo };
            }
            await request(endpoint(selected.customerId) + '/messages', { method: 'POST', data: draft });
            if (thread !== selected || session !== current) return;
            nodes.form.reset();
            previewAttachment();
            draft = undefined;
            await loadMessages(selected);
        } catch (error) {
            if (thread === selected && session === current) setError(error.message);
        } finally {
            if (sentDraft === send) {
                sentDraft = undefined;
                updateComposer();
            }
        }
    });

    // Предпросмотр локального файла не сохраняется при смене диалога или выходе.
    function previewAttachment() {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = undefined;
        nodes.preview.hidden = true;
        nodes.preview.removeAttribute('src');
        const file = nodes.photo.files[0];
        if (!file) return;
        if (!types.includes(file.type) || !file.size || file.size > 3 * 1024 * 1024) {
            nodes.photo.value = '';
            setError('Акс бояд JPG, PNG ё WebP ва то 3 МБ бошад.');
            return;
        }
        previewUrl = URL.createObjectURL(file);
        nodes.preview.src = previewUrl;
        nodes.preview.hidden = false;
    }

    function edited() {
        draft = undefined;
        setError();
        updateComposer();
    }
    function changedAttachment() {
        edited();
        previewAttachment();
        updateComposer();
    }
    nodes.message.addEventListener('input', edited);
    nodes.photo.addEventListener('change', changedAttachment);
    nodes.remove.addEventListener('click', () => { nodes.photo.value = ''; changedAttachment(); });
    window.addEventListener('online', () => { updateComposer(); refresh(); });
    window.addEventListener('offline', updateComposer);
    nodes['more-messages'].addEventListener('click', () => {
        if (thread && messageCursor) loadMessages(thread, messageCursor).catch(error => setError(error.message));
    });
    nodes['more-threads'].addEventListener('click', () => {
        if (threadCursor) loadThreads(threadCursor).catch(error => setError(error.message));
    });
    nodes['notice-button'].addEventListener('click', () => {
        document.querySelector('[data-panel="chat-section"]').click();
    });
    document.addEventListener('visibilitychange', refresh);

    window.TfsSupportChat = {
        start() {
            if (session) return;
            session = {};
            refresh();
            interval = setInterval(refresh, 5000);
        },
        show() {
            nodes.notice.hidden = true;
            refresh();
        },
        stop() {
            clearInterval(interval);
            session = undefined;
            unreadId = undefined;
            threadCursor = null;
            threadRows = new Map();
            nodes.threads.replaceChildren();
            nodes['more-threads'].hidden = true;
            nodes.badge.hidden = nodes.notice.hidden = true;
            desktopNotification?.close();
            desktopNotification = undefined;
            resetConversation();
        }
    };
})();

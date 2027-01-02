/* Wakes Finlora and goes on there, to the path that was asked for (index.html says why). Old phones read this as well: no new words. */
(function () {
    'use strict';
    var SITE = 'https://finlora.onrender.com', to = SITE + location.pathname + location.search + location.hash, since = Date.now(), tries = 0;
    var TEXT = /^(id|in|ms)\b/i.test(navigator.language || '') ? {
        asleep: ['Finlora sedang bangun', 'Servernya beristirahat kalau lama tidak dipakai. Halaman ini lanjut sendiri, biasanya kurang dari satu menit.'],
        slow: ['Sebentar lagi', 'Kali ini lebih lama dari biasanya. Kamu bisa menunggu, atau buka langsung.'],
        offline: ['Tidak ada koneksi', 'Halaman ini lanjut sendiri begitu kamu tersambung lagi.'],
        open: 'Buka Finlora'
    } : {
        asleep: ['Finlora is waking up', 'The server rests when nobody has used it for a while. This page goes on by itself, usually within a minute.'],
        slow: ['Almost there', 'It is taking longer than usual this time. You can keep waiting, or open it now.'],
        offline: ['No connection', 'This page goes on by itself once you are connected again.'],
        open: 'Open Finlora'
    };
    function el(id) { return document.getElementById(id); }
    function show(what) {
        el('title').textContent = TEXT[what][0];
        el('text').textContent = TEXT[what][1];
        el('bar').hidden = what === 'offline';
        el('open').hidden = what !== 'slow';
    }
    /** Ask as a page does, in a hidden frame: the host may not take a script's request for a visit. */
    function ring() {
        var f = document.createElement('iframe');
        f.hidden = true;
        f.src = SITE + '/health';
        document.body.appendChild(f);
        setTimeout(function () { f.remove(); }, 15000);
    }
    function ask() {
        tries += 1;
        // Only Finlora itself lets another page read its answer (src/server/pages/status.ts); what the host says for it counts as none.
        fetch(SITE + '/health', { cache: 'no-store', credentials: 'omit' }).then(function () { location.replace(to); }, function () {
            show(navigator.onLine === false ? 'offline' : Date.now() - since > 90000 ? 'slow' : 'asleep');
            if (tries % 4 === 1) ring();
            setTimeout(ask, 2500);
        });
    }
    document.documentElement.lang = TEXT.open === 'Buka Finlora' ? 'id' : 'en';
    el('open').textContent = TEXT.open;
    el('open').href = to;
    show('asleep');
    ask();
})();

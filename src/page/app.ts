/* =============================================================================
   Finlora shared UI behaviour (no framework).

   Markup contracts used by every page:
   - <button data-open="modal-id" data-fill='{"name":"value"}' data-title="Edit">  opens a modal,
       resets its form, then fills fields by name (input/select/textarea/radio/checkbox).
       data-title replaces the text of [data-modal-title] inside the modal.
   - [data-close]                       closes the nearest modal
   - <form method="post">               on the app's pages forms.ts sends it. What is typed in a modal's form is kept
                                          on the device until it is saved (never a password).
                                          data-note="name": the same for a form on the page itself.
                                          data-native: sent by the browser itself (it leads to another website)
   - <form data-confirm="Delete this?" data-confirm-label="Delete" data-confirm-tone="danger|primary">
       or the same on one submit button of a form
   - <input data-money>                 live thousand separators (1.250.000); with data-cur="USDC" also
                                          decimals (setCurrency() switches it, prefix included)
   - <select data-currency-for="name">  the money field called "name" follows the chosen currency
   - [data-new-only] / [data-when-new]  usable / shown only while the form makes something new (id empty)
   - [data-when-edit]                   shown only while the form changes something that exists
   - <button data-toggle-filters>       phones: opens and closes the menus in its .toolbar
   - <select data-autosubmit>           submits its form on change
   - <button data-copy="id">            copies what is in that field, or that element's text (toast "Copied.")
   - <button data-install-now>          installs Finlora as an app; [data-by-hand] beside it says how it goes where the browser doesn't offer that
   - <div class="dropdown"><button data-dropdown>..</button><div class="dropdown__menu">..</div></div>
   - [data-tx-form]                     expense / income / transfer form (fields toggle by kind)
   - .tx-list .list-row                 a click shows everything about that entry (#entry-detail)
   - [data-in-view]                     what the page was opened for (a goal): scrolled to when it starts too far down
   - an address with #entry-tx-12       opens the details of that entry, like a click on its row (entryUrl() in src/server/finance.ts);
                                          #add: the form for a new transaction
   - window.Finote.toast(type, message) / Finote.rp(n) / Finote.rpShort(n) / Finote.money(n, 'USDC') / Finote.figure(el, text) / Finote.parseRp(s)
   - Finote.t('English text', {name: value})  the text in the chosen language (from #finote-i18n)
   ============================================================================= */
import { askForChip } from './lib/chip';
import { $, $$, target } from './lib/dom';

(function () {
    'use strict';

    // The app's page as the server sent it, before any script changes something: live.ts compares a newer one with it.
    const every = (root: Node): Node[] => { const w = document.createTreeWalker(root), out = [root]; while (w.nextNode()) out.push(w.currentNode); return out; };
    const sent: Sent | null = document.body.matches('.app-body') ? { body: document.body.cloneNode(true) as HTMLElement, nodes: every(document.body) } : null;

    // The browser waits three seconds for the icons' font, then it draws an empty box for every icon. On a slow line they stay away until it is there.
    setTimeout(() => {
        const icons = ['1em "tabler-icons"', '\uea61'] as const, late = document.documentElement.classList;
        if (document.fonts.check(...icons)) return;
        late.add('icons-late'); document.fonts.load(...icons).then(() => late.remove('icons-late'), () => { /* it never came: no icon is better than a box */ });
    }, Math.max(0, 2500 - performance.now()));

    // Without a graphics chip the page is made lighter (html.no-chip). Then the next page is simply there: to fade one into the other,
    // the processor would have to paint both, a dozen times.
    askForChip();
    const noChip = () => document.documentElement.classList.contains('no-chip');
    window.addEventListener('pageswap', (e) => { if (noChip()) e.viewTransition?.skipTransition(); });
    // (A menu that is in view as a whole needn't be cut off at its edges: at round corners that is work for every picture.)
    const menu = $('.sidebar');
    if (menu && noChip()) new ResizeObserver(() => menu.classList.toggle('is-whole', menu.scrollHeight <= menu.clientHeight)).observe(menu);

    const csrf = () => $('meta[name="csrf-token"]')?.content || '';

    const TOUCH = window.matchMedia('(pointer: coarse)').matches;
    // In its own window: the Windows app (html[data-app]), or put on a phone or computer by the browser
    // (asked again each time: a window that just opened may learn it only after its first page loaded).
    const OWN_WINDOW = window.matchMedia('(display-mode: standalone)');
    const asApp = () => OWN_WINDOW.matches || navigator.standalone === true || document.documentElement.matches('[data-app]');
    // Small choices of this device (what is typed but not saved yet: forms.ts); a browser may refuse to keep them
    const kept = (key: string) => { try { return localStorage.getItem(key); } catch (e) { return null; } };
    const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch (e) { /* then not */ } };

    // ---- Texts in the chosen language ---------------------------------------
    // The page carries the translations this script needs as JSON (only when the language isn't
    // English); a text that isn't there stays in English.
    let dict: Record<string, string> = {};
    try {
        dict = JSON.parse(document.getElementById('finote-i18n')?.textContent || '{}') || {};
    } catch (e) {
        dict = {};
    }
    function t(text: string, vars?: Texts): string {
        let s = Object.prototype.hasOwnProperty.call(dict, text) && dict[text] ? String(dict[text]) : text;
        if (vars) {
            Object.keys(vars).forEach((k) => { s = s.split('{' + k + '}').join(String(vars[k])); });
        }
        return s;
    }

    // ---- Money formatting ---------------------------------------------------
    const nf = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
    const NBSP = '\u00A0';   // "Rp" never stays behind on the line before its number (as in src/server/money.ts)
    const dec = (n: number, min: number, max: number) => new Intl.NumberFormat('id-ID', { minimumFractionDigits: min, maximumFractionDigits: max }).format(Math.abs(n));
    /** Rupiah has its two decimals (sen) only where there are any, like on the server: "1.250.000", "1.250,50". */
    const rupiah = (n: number) => { const v = Number(Math.abs(n).toFixed(2)); return dec(v, Number.isInteger(v) ? 0 : 2, 2); };
    function rp(n: number | string) {
        const v = Number(n) || 0, text = rupiah(v);
        return (v < 0 && text !== '0' ? '-Rp' : 'Rp') + NBSP + text;
    }
    function rpShort(n: number | string) {
        const v = Number(n) || 0, a = Math.abs(v), s = (v < 0 ? '-Rp' : 'Rp') + NBSP;
        const f = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',') + NBSP;
        if (a >= 1e12) return s + f(a / 1e12) + 'T';
        if (a >= 1e9) return s + f(a / 1e9) + 'M';
        if (a >= 1e6) return s + f(a / 1e6) + 'jt';
        if (a >= 1e3) return s + f(a / 1e3) + 'rb';
        return s + nf.format(a);
    }
    /** Prints the main figure of a card. --ems (about how wide it is) lets a long one shrink: see figureEms() in src/server/ui.ts. */
    function figure(el: HTMLElement, text: string) {
        const n = (re: RegExp) => (text.match(re) || []).length, digits = n(/\d/g), marks = n(/[.,]/g), spaces = n(/\s/g);
        const at = text.search(/Rp\s/), rp = at < 0 ? 0 : 1;
        if (at < 0) {
            el.textContent = text;
        } else {   // "Rp" smaller than the digits, like smallRp() in src/server/ui.ts
            const small = document.createElement('small');
            small.className = 'rp';
            small.textContent = 'Rp';
            el.replaceChildren(text.slice(0, at), small, text.slice(at + 2));
        }
        el.style.setProperty('--ems', (digits * .575 + marks * .39 + spaces * .21 + rp * .85 + (text.length - digits - marks - spaces - 2 * rp) * .74).toFixed(2));
    }
    const parseRp = (text: string | null | undefined) => parseAmount(text ?? '', 'IDR') ?? 0;

    // The currencies: [fewest decimals shown, most shown, most typed] per code, from CURRENCIES in
    // src/server/currency.ts. Numbers are written the Indonesian way everywhere: 1.234,56.
    const CUR: Record<string, [number, number, number]> = { IDR: [0, 2, 2] };
    try {
        Object.assign(CUR, JSON.parse($('meta[name="currencies"]')?.content || '{}'));
    } catch (e) { /* only rupiah, then */ }
    const curOf = (input: HTMLInputElement): string => (CUR[input.dataset.cur!] ? input.dataset.cur! : 'IDR');
    const wholeOnly = (cur: string) => !CUR[cur]?.[2];   // yen, won, ...: no decimals
    /** The bare number as it stands in a field, with every decimal that counts. */
    const plain = (n: number, cur: string) => (cur === 'IDR' ? rupiah(n) : dec(n, 0, CUR[cur][2]));
    /** For reading: "Rp 25.000", "US$ 12,50", "0,0125 BTC" (like curMoney() on the server). */
    function money(n: number, cur: string) {
        if (!CUR[cur] || cur === 'IDR') return rp(n);
        const [min, max] = CUR[cur];
        const s = dec(n, min, n !== 0 && Number(Math.abs(n).toFixed(max)) === 0 ? 8 : max);
        return (n < 0 ? '-' : '') + (cur === 'USD' ? 'US$' + NBSP + s : s + NBSP + cur);
    }
    /** A whole typed or pasted amount as a number, read like parseAmount() on the server; null when it can't be. */
    function parseAmount(text: string, cur: string) {
        if (wholeOnly(cur)) return /\d/.test(text) ? parseInt(text.replace(/\D+/g, '').slice(0, 12), 10) : null;
        const s = text.replace(/[^\d.,]+/g, '').replace(/[.,]+$/, '');
        if (!/\d/.test(s)) return null;
        const dots = s.split('.').length - 1, commas = s.split(',').length - 1;
        let sep = '';
        if (dots && commas) {
            sep = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
            if (s.split(sep).length > 2) return null;
        } else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s) || (CUR[cur][2] < 3 && /^[1-9]\d{0,2}(,\d{3})+$/.test(s))) {
            sep = '';
        } else if (dots + commas > 1) {
            return null;
        } else {
            sep = dots ? '.' : (commas ? ',' : '');
        }
        const at = sep ? s.lastIndexOf(sep) : s.length;
        const whole = s.slice(0, at).replace(/\D+/g, '');
        return whole.replace(/^0+/, '').length > 12 ? null : Number((whole || '0') + '.' + (s.slice(at).replace(/\D+/g, '') || '0'));
    }
    /** Make a money field take another currency: its prefix, its keyboard, and the number already in it. */
    function setCurrency(input: HTMLInputElement, cur: string) {
        const was = curOf(input), now = CUR[cur] ? cur : 'IDR';
        const tag = input.closest('.input-money')?.querySelector('span');
        if (tag) tag.textContent = now === 'IDR' ? 'Rp' : (now === 'USD' ? 'US$' : now);
        input.closest('.input-money')?.classList.toggle('input-money--code', now !== 'IDR');
        input.inputMode = wholeOnly(now) ? 'numeric' : 'decimal';
        if (was === now) return;
        const n = input.value === '' ? null : parseAmount(input.value, was);
        input.dataset.cur = now;
        input.value = n === null ? '' : plain(n, now);
    }

    let byPoint = false;   // the decimal sign in this field was typed as a point
    document.addEventListener('focusin', () => { byPoint = false; });
    /**
     * An amount with decimals while typing. ev: the input event (which key it was). In rupiah a point can mean two things: somebody
     * groups thousands by hand ("12.500"), or it is the decimal sign of this keyboard ("12500.75"). It is a decimal sign until a
     * third digit follows it: three can't be sen, so then it did group thousands.
     */
    function formatDecimals(input: HTMLInputElement, cur: string, ev: InputEvent) {
        let text = input.value;
        let caret = input.selectionStart ?? text.length;
        const data = ev?.data || '';
        // One key; some phone keyboards send the whole word so far instead ("12.")
        const key = data.length === 1 ? data : (/Composition/.test(ev?.inputType || '') && /[.,]$/.test(data) ? data.slice(-1) : '');
        if (key === '.' || key === ',') {
            // The key just pressed is the decimal sign, whichever one this keyboard has. Only one counts.
            const rest = text.slice(0, caret - 1) + text.slice(caret);
            if (rest.includes(',')) { text = rest; caret -= 1; } else { text = text.slice(0, caret - 1) + ',' + text.slice(caret); byPoint = key === '.' && cur === 'IDR'; }
        } else if (!key && !/^delete/.test(ev?.inputType || '')) {
            const n = parseAmount(text, cur);   // pasted, or filled in by the browser
            text = n === null ? '' : plain(n, cur);
            caret = text.length;
            byPoint = false;
        }
        let comma = text.indexOf(',');
        if (byPoint && comma >= 0 && text.slice(comma).replace(/\D+/g, '').length > 2) {
            text = text.slice(0, comma) + text.slice(comma + 1);
            if (caret > comma) caret -= 1;
            comma = -1;
            byPoint = false;
        }
        const typed = (comma < 0 ? text : text.slice(0, comma)).replace(/\D+/g, '');
        const whole = typed.replace(/^0+(?=\d)/, '');
        const rest = comma < 0 ? '' : ',' + text.slice(comma).replace(/\D+/g, '').slice(0, CUR[cur][2]);
        const formatted = whole === '' && rest === '' ? '' : nf.format(parseInt(whole.slice(0, 12) || '0', 10)) + rest;
        if (formatted !== input.value) {
            input.value = formatted;
            // Behind the same digit (or comma) as before; leading zeros may have gone, or one been added
            let left = text.slice(0, caret).replace(/[^\d,]+/g, '').length - (typed.length - whole.length) + (typed === '' ? 1 : 0);
            let pos = 0;
            while (left > 0 && pos < formatted.length) { if (formatted[pos] !== '.') left -= 1; pos += 1; }
            try { input.setSelectionRange(pos, pos); } catch (e) { /* type=text only */ }
        }
    }

    function formatMoneyInput(input: HTMLInputElement, ev: InputEvent) {
        if (!wholeOnly(curOf(input))) return formatDecimals(input, curOf(input), ev);
        const before = input.value;
        const caretFromEnd = before.length - (input.selectionStart ?? before.length);
        const digits = before.replace(/\D+/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
        const formatted = digits === '' ? '' : nf.format(parseInt(digits, 10));
        if (formatted !== before) {
            input.value = formatted;
            const pos = Math.max(0, formatted.length - caretFromEnd);
            try { input.setSelectionRange(pos, pos); } catch (e) { /* type=text only */ }
        }
    }
    document.addEventListener('input', (e) => {
        if (target(e).matches('input[data-money]')) formatMoneyInput(target<HTMLInputElement>(e), e as InputEvent);
    });

    // ---- Toasts ----------------------------------------------------------------
    const TOAST_ICONS: Record<string, string> = { success: 'circle-check', error: 'alert-circle', warning: 'alert-triangle', info: 'info-circle' };
    /**
     * A message at the top; it leaves by itself, or (stay) when the function returned is called.
     * act: { label, run } puts a button in it.
     */
    function toast(type: string, message: string, stay?: boolean, act?: Act): () => void {
        const stack = $('#toast-stack');
        if (!stack) return () => {};
        const el = document.createElement('div');
        el.className = 'toast toast--' + (TOAST_ICONS[type] ? type : 'info');
        el.setAttribute('role', type === 'error' ? 'alert' : 'status');
        el.innerHTML = '<i class="ti ti-' + (TOAST_ICONS[type] || 'info-circle') + '" aria-hidden="true"></i><span></span>' +
            '<button type="button" class="toast__close" aria-label="' + t('Dismiss') + '"><i class="ti ti-x"></i></button>';
        el.querySelector('span')!.textContent = message;
        const close = () => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 200); };
        el.querySelector('.toast__close')!.addEventListener('click', close);
        if (act) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'link-btn toast__act';
            b.textContent = act.label;
            b.addEventListener('click', () => { close(); act.run(); });
            el.querySelector('span')!.after(b);
        }
        stack.appendChild(el);
        if (!stay) setTimeout(close, act ? 9000 : Math.max(type === 'error' ? 7000 : 4500, message.length * 65));   // time to read it
        return close;
    }

    // ---- Modals ----------------------------------------------------------------
    const cameFrom: WeakMap<HTMLElement, HTMLElement | null> = new WeakMap();   // dialog -> what had the focus before it (dialogs can stand on each other)
    function openModal(modal: HTMLElement | null, trigger?: HTMLElement | null) {
        if (!modal) return;
        cameFrom.set(modal, trigger || document.activeElement as HTMLElement | null);
        const form = $('form', modal);
        $$('[aria-invalid]', modal).forEach(noError);
        if (form && !modal.hasAttribute('data-keep')) {
            form.reset();
            $$<HTMLInputElement>('[data-money]', form).forEach((i) => { if (i.defaultValue === '') i.value = ''; setCurrency(i, 'IDR'); });
            $$('input[type="date"][data-default-today]', form).forEach((i) => { i.value = localToday(); });
            $$('input[data-clear]', form).forEach((i) => { i.value = ''; });
        }
        if (trigger?.dataset.fill) {
            try { fillForm(modal, JSON.parse(trigger.dataset.fill)); } catch (e) { console.error('Bad data-fill', e); }
        }
        const others = $<HTMLSelectElement>('select[data-others]', modal), its = new FormData(form || undefined);   // where the entries of a category can go: another one of its type
        if (others) [...others.options].forEach((o) => { o.hidden = o.disabled = !!o.value && (o.dataset.type !== its.get('type') || o.value === its.get('id')); });
        if (trigger?.dataset.title) {
            const t = $('[data-modal-title]', modal);
            if (t) t.textContent = trigger.dataset.title;
        }
        const making = !$$<HTMLInputElement>('input[name="id"], input[name="transfer_id"]', modal).some((i) => i.value);
        $$<HTMLButtonElement>('[data-new-only]', modal).forEach((el) => { el.disabled = !making; });
        $$('[data-when-new]', modal).forEach((el) => { el.hidden = !making; });
        $$('[data-when-edit]', modal).forEach((el) => { el.hidden = making; });
        modal.classList.toggle('is-over', $$('.modal').some((m) => m !== modal && !m.hidden));   // over another dialog
        modal.hidden = false;
        document.body.classList.add('modal-open');
        onBack(modal, () => closeModal(modal, 'away'));
        modal.dispatchEvent(new CustomEvent('modal:open', { detail: { trigger } }));
        $$('.icon-pick', modal).forEach((list) => {   // the chosen icon may lie below the edge of its list
            const on = $('input:checked', list)?.parentElement;
            if (on) list.scrollTop = on.offsetTop - list.offsetTop - (list.clientHeight - on.offsetHeight) / 2;
        });
        // Phones: a first field that is already filled in (changing something) stays without the
        // focus, so the keyboard doesn't cover the form before the user has seen it.
        const first = $<HTMLInputElement>('[autofocus], input:not([type="hidden"]):not([type="radio"]):not([disabled]), select, textarea', modal);
        const box = $('.modal__dialog', modal)!;
        box.tabIndex = -1;
        setTimeout(() => (first && !(TOUCH && first.value) ? first : box).focus({ preventScroll: true }), 30);
    }
    /** how: 'cancel' (Cancel, X), 'away' (a tap next to it, Esc, back) or nothing (closed by a script). */
    function closeModal(modal: HTMLElement | null, how?: How) {
        if (!modal || modal.hidden) return;
        modal.hidden = true;
        offBack(modal);
        if (!$$('.modal').some((m) => !m.hidden)) document.body.classList.remove('modal-open');
        modal.dispatchEvent(new CustomEvent('modal:close', { detail: { how: how || '' } }));
        cameFrom.get(modal)?.focus?.({ preventScroll: true });
    }

    // Android: the back gesture (or button) closes what is open on top - a dialog, the menu - and
    // doesn't leave the page. Browsers without CloseWatcher (iPhone) go back as usual.
    const watchers: Map<HTMLElement, CloseWatcher> = new Map();   // open element -> its CloseWatcher
    function onBack(el: HTMLElement, close: () => void) {
        if (!TOUCH || !('CloseWatcher' in window) || watchers.has(el)) return;
        try {
            const w = new CloseWatcher();
            w.onclose = () => { watchers.delete(el); close(); };
            watchers.set(el, w);
        } catch (e) { /* not allowed now: back stays the browser's */ }
    }
    function offBack(el: HTMLElement) {
        const w = watchers.get(el);
        watchers.delete(el);
        w?.destroy();
    }
    function fillForm(root: HTMLElement, data: Filling) {
        Object.entries(data).forEach(([name, value]) => {
            const fields = $$<HTMLInputElement>('[name="' + CSS.escape(name) + '"]', root);
            if (name === 'cur') {   // the currency of this form's money fields
                $$('input[data-money]', root).forEach((i) => setCurrency(i, String(value)));
                return;
            }
            if (!fields.length) {
                const textEl = $('[data-text="' + CSS.escape(name) + '"]', root);
                if (textEl) textEl.textContent = String(value ?? '');
                return;
            }
            fields.forEach((f) => {
                if (f.type === 'radio') f.checked = String(f.value) === String(value);
                else if (f.type === 'checkbox') f.checked = Array.isArray(value) ? value.map(String).includes(f.value) : !!value && value !== '0';
                else if (f.matches('[data-money]')) { f.value = value === '' || value == null ? '' : plain(Number(value), curOf(f)); }
                else f.value = String(value ?? '');
                f.dispatchEvent(new Event('change', { bubbles: true }));
            });
        });
    }
    function localToday() {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    document.addEventListener('click', (e) => {
        const opener = target(e).closest('[data-open]');
        if (opener) {
            e.preventDefault();
            closeDropdowns();
            const from = opener.closest('.modal'), to = document.getElementById(opener.dataset.open!);
            if (from) closeModal(from);   // the form takes the place of the details it was opened from
            openModal(to, opener);
            if (from) cameFrom.set(to!, cameFrom.get(from)!);
            return;
        }
        const closer = target(e).closest('[data-close]');
        if (closer) {
            e.preventDefault();
            closeModal(closer.closest('.modal'), 'cancel');
            return;
        }
        if (target(e).classList?.contains('modal')) closeModal(target(e), 'away');
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !watchers.size) {   // a CloseWatcher hears Esc too
            const open = $$('.modal').filter((m) => !m.hidden).pop();
            if (open) closeModal(open, 'away');
            closeDropdowns();
            closeSidebar();
        }
    });

    // ---- Fields that still need something ---------------------------------------
    // Finlora's own words under the field, instead of the browser's bubble.
    let showing = false;   // the first such field of this attempt gets the focus
    document.addEventListener('invalid', (e) => {
        const el = target<HTMLInputElement>(e), v = el.validity;
        e.preventDefault();
        noError(el);
        const say = document.createElement('span');
        say.className = 'error-text';
        say.id = (el.id || el.name) + '-error';
        say.textContent = v.valueMissing ? t(el.matches('select') ? 'Choose one.' : 'Fill this in.')
            : el.dataset.invalid ? el.dataset.invalid : v.typeMismatch ? t('Enter a valid email address.') : v.tooShort ? t('Use at least 8 characters.') : el.validationMessage;
        (el.closest('.input-money, .input-icon, .password-field') || el).after(say);
        el.setAttribute('aria-invalid', 'true');
        el.setAttribute('aria-describedby', say.id);
        if (showing) return;
        showing = true;
        setTimeout(() => { showing = false; }, 0);
        if (!TOUCH || !el.matches('select, input[type="date"]')) el.focus({ preventScroll: true });   // (with it an iPhone opens its own list)
        el.scrollIntoView({ block: 'center' });
    }, true);
    function noError(el: HTMLElement) {
        if (!el.hasAttribute?.('aria-invalid')) return;
        document.getElementById(el.getAttribute('aria-describedby')!)?.remove();
        el.removeAttribute('aria-invalid');
        el.removeAttribute('aria-describedby');
    }
    ['input', 'change'].forEach((type) => document.addEventListener(type, (e) => noError(target(e))));

    // ---- Confirm dialog for destructive forms -------------------------------
    let onYes: (() => void) | null = null;
    /** ask: { confirm (the question), confirmLabel, confirmTone, confirmTitle }, like a form's data- attributes. */
    function confirmFirst(ask: Ask, yes: () => void) {
        onYes = yes;
        const m = $('#confirm-modal')!;
        $('[data-confirm-text]', m)!.textContent = ask.confirm!;
        const title = ask.confirmTitle || t(ask.confirmTone === 'primary' ? 'Please confirm' : 'Are you sure?');
        $('#confirm-title', m)!.textContent = title;
        const ok = $('[data-confirm-ok]', m)!;
        ok.textContent = ask.confirmLabel || t('Delete');
        ok.className = 'btn ' + (ask.confirmTone === 'primary' ? 'btn-primary' : 'btn-danger');
        $('.confirm__icon', m)!.className = 'confirm__icon' + (ask.confirmTone === 'primary' ? ' is-primary' : '');
        openModal(m);
    }
    document.addEventListener('submit', (e) => {
        const form = target<HTMLFormElement>(e);
        const button = e.submitter as HTMLButtonElement | null;
        const ask = (button?.dataset.confirm ? button : form).dataset;
        if (ask.confirm && !form.dataset.confirmed) {
            e.preventDefault();
            confirmFirst(ask, () => { form.dataset.confirmed = '1'; send(form, button); });   // sent again after a yes
            return;
        }
        if (form.method.toLowerCase() !== 'post' || e.defaultPrevented) return;
        if (window.Finote.save && !form.matches('[data-native]')) {   // forms.ts, on the app's pages
            e.preventDefault();
            delete form.dataset.confirmed;
            window.Finote.save(form, button);
            return;
        }
        // Signing in or up, or nothing heard from the server for a while: is it there at all? What was
        // typed would be gone with the browser's own error page.
        const sure = form.dataset.sure;
        delete form.dataset.sure;
        if (!sure && (quiet() || document.body.matches('.auth-body'))) {
            e.preventDefault();
            sendWhenAwake(form, button);
            return;
        }
        // Prevent double submits (money must never be posted twice).
        const btn = button || $<HTMLButtonElement>('[type="submit"]', form);
        if (btn) setTimeout(() => busy(btn, true), 0);
    }, true);
    function busy(btn: HTMLButtonElement, on: boolean) {
        btn.disabled = on;
        btn.classList.toggle('is-loading', on);
    }
    /** Send a form again, with the same button: its name and value go along ("action=delete"). */
    function send(form: HTMLFormElement, button?: HTMLButtonElement | null) {
        if (form.requestSubmit) form.requestSubmit(button?.form === form ? button : undefined); else form.submit();
    }
    $('#confirm-modal [data-confirm-ok]')?.addEventListener('click', () => {
        const yes = onYes;
        onYes = null;
        if (!yes) return;
        closeModal($('#confirm-modal'));
        yes();
    });

    // ---- The server may be asleep ----------------------------------------------
    // Render's free plan stops the website after 15 minutes without visitors and needs up to a
    // minute to start it again. For pages the service worker (sw.js) shows a waiting screen. A form
    // sent to a sleeping server would be lost, though. So after a quiet while Finlora first wakes the
    // server and then sends the form; until then what was typed stays on the screen (here for signing
    // in and up; for the app's own forms see forms.ts).
    const QUIET = 10 * 60000;
    let heard = Date.now();   // when the server last answered this page
    let waking: Promise<boolean> | null = null;        // the wake-up under way
    const quiet = () => Date.now() - heard > QUIET;

    /** Ask until the server answers (true), for two minutes at most (false; at once without internet). */
    function wake() {
        waking = waking || (async () => {
            const until = Date.now() + 120000;
            for (let n = 0; Date.now() < until; n += 1) {
                let r: Response | null = null;
                try {
                    r = await fetch('/health', { cache: 'no-store', credentials: 'omit' });
                } catch (e) {
                    if (navigator.onLine === false || n > 1) return false;
                }
                // (cf-mitigated: the host wants a real page load, so let the form be one)
                if (r && (r.ok || r.headers.get('cf-mitigated'))) { heard = Date.now(); return true; }
                const host = r?.headers.get('x-render-routing');
                if (host && !/pending/i.test(host) && n % 4 === 0) ring();
                await new Promise((done) => setTimeout(done, Math.min(9000, 3000 + n * 1000)));
            }
            return false;
        })().finally(() => { waking = null; });
        return waking;
    }

    /** Ask as a page does, in a hidden frame: the host may not take a script's request for a visit. */
    function ring() {
        const f = document.createElement('iframe');
        f.hidden = true;
        f.setAttribute('sandbox', '');
        f.src = '/health';
        document.body.append(f);
        setTimeout(() => f.remove(), 15000);
    }

    // The code for a phone is on the screen: then the server is awake by the time the phone comes. Without this the phone would get
    // the host's own page, which says "502 Bad Gateway" and stays like that.
    const code = $('.scan');
    if (code && window.IntersectionObserver) {
        let inView = false;
        const knock = () => { if (inView && !document.hidden) wake(); };
        new IntersectionObserver(([it]) => { inView = it.isIntersecting; knock(); }).observe(code);
        document.addEventListener('visibilitychange', knock);
        setInterval(knock, QUIET);
    }

    async function sendWhenAwake(form: HTMLFormElement, button: HTMLButtonElement | null) {
        if (form.dataset.held) return;   // pressed again while waiting
        form.dataset.held = '1';
        const btn = button || $<HTMLButtonElement>('[type="submit"]', form);
        if (btn) busy(btn, true);
        let told = () => {};
        const slow = setTimeout(() => { told = toast('info', t('Finlora is waking up. What you typed is safe and is sent as soon as it is ready.'), true); }, 1500);
        const awake = await wake();
        clearTimeout(slow);
        told();
        if (btn) busy(btn, false);
        const held = form.dataset.held;   // gone when the dialog was closed meanwhile
        delete form.dataset.held;
        if (!held) return;
        if (awake) { form.dataset.sure = '1'; send(form, button); return; }
        delete form.dataset.confirmed;
        toast('error', t(navigator.onLine === false ? 'You are offline. Nothing was sent; what you typed is still here.'
            : 'Finlora does not answer. Nothing was sent; what you typed is still here. Try again in a moment.'));
    }
    document.addEventListener('modal:close', (e) => {
        const form = $('form[data-held]', target(e));
        if (form) delete form.dataset.held;
    }, true);

    // Back in the app after a while: wake the server straight away (then live.ts shows what is new).
    document.addEventListener('visibilitychange', () => { if (!document.hidden && quiet()) wake(); });

    // ---- Dropdowns -----------------------------------------------------------
    function closeDropdowns(except?: Element | null) {
        $$('.dropdown.is-open').forEach((d) => { if (d !== except) d.classList.remove('is-open'); });
        marked();
    }
    const marked = () => { document.body.classList.toggle('menu-open', !!$('.page .dropdown.is-open')); };   // the bar at the bottom of a phone makes room
    document.addEventListener('page:renewed', marked);
    document.addEventListener('click', (e) => {
        const t = target(e).closest('[data-dropdown]');
        if (t) {
            e.preventDefault();
            const dd = t.closest('.dropdown');
            dd!.classList.toggle('is-open');
            closeDropdowns(dd);
            t.setAttribute('aria-expanded', String(dd!.classList.contains('is-open')));
            return;
        }
        // A click outside closes every menu; so does choosing an item inside one
        // (e.g. the landing page menu on phones, which used to stay open over the section).
        if (!target(e).closest('.dropdown__menu') || target(e).closest('.dropdown__item')) closeDropdowns();
    });

    // ---- Auto-submit filters -------------------------------------------------
    document.addEventListener('change', (e) => {
        const field = target<HTMLSelectElement>(e);
        if (!field.matches('[data-autosubmit]') || !field.form) return;
        send(field.form);
    });
    document.addEventListener('click', (e) => {
        const b = target(e).closest('[data-toggle-filters]');
        if (b) b.setAttribute('aria-expanded', String(b.closest('.toolbar')!.classList.toggle('is-open')));
    });

    // ---- Sidebar (mobile) ----------------------------------------------------
    const sidebar = $('#sidebar');
    function closeSidebar() {
        if (!sidebar?.classList.contains('is-open')) return;
        sidebar.classList.remove('is-open');
        offBack(sidebar);
    }
    $$('[data-sidebar-open]').forEach((b) => b.addEventListener('click', () => {
        sidebar?.classList.add('is-open');
        if (sidebar) onBack(sidebar, closeSidebar);
    }));
    $$('[data-sidebar-close]').forEach((b) => b.addEventListener('click', closeSidebar));

    // ---- Folding the menu (computers) ------------------------------------------
    // The button beside the logo folds the menu to its icons and opens it again. This browser remembers it in
    // the cookie finote_menu, so that the server draws the next page the same way from the start. Beside a
    // folded menu a small label says what the icon under the mouse (or the keyboard) stands for.
    (function foldMenu() {
        const button = $('[data-fold]');
        const main = $('.main');
        if (!button || !sidebar || !main) return;
        const words = JSON.parse(button.dataset.fold!);   // [to collapse it, to expand it]
        const wide = window.matchMedia('(min-width: 64.0625em)');
        const folded = () => document.body.classList.contains('is-folded');
        const word = document.createElement('div');
        word.className = 'menu-word';
        word.setAttribute('aria-hidden', 'true');   // (the links have their names)
        word.hidden = true;
        document.body.append(word);
        const hush = () => { word.hidden = true; };

        let gliding: Animation[] = [];
        function fold(on: boolean, glide: boolean) {
            hush();
            const was = [sidebar!.getBoundingClientRect().width, main!.getBoundingClientRect().left];
            gliding.forEach((a) => a.cancel());
            document.body.classList.toggle('is-folded', on);
            button!.setAttribute('aria-expanded', String(!on));
            button!.setAttribute('aria-label', words[on ? 1 : 0]);
            $('.ti', button!)!.className = 'ti ti-layout-sidebar-left-' + (on ? 'expand' : 'collapse');
            if (!glide || CALM) return;
            // The page is laid out once, for its new width. Then it slides over while the menu's edge moves along.
            const now = [sidebar!.getBoundingClientRect().width, main!.getBoundingClientRect().left];
            const how = { duration: 320, easing: 'cubic-bezier(.2, .8, .2, 1)' };
            gliding = [
                sidebar!.animate([{ width: was[0] + 'px', marginRight: now[0] - was[0] + 'px' }, { width: now[0] + 'px', marginRight: '0px' }], how),
                main!.animate([{ transform: 'translateX(' + (was[1] - now[1]) + 'px)' }, { transform: 'none' }], how),
            ];
        }
        function choose(on: boolean) {
            document.cookie = 'finote_menu=' + (on ? 'folded; max-age=31536000' : '; max-age=0') + '; path=/; samesite=lax' + (location.protocol === 'https:' ? '; secure' : '');
            fold(on, true);
        }
        button.addEventListener('click', () => choose(!folded()));
        $('.user-card', sidebar)?.addEventListener('click', () => { if (wide.matches && folded()) choose(false); });
        window.addEventListener('pageshow', (e) => { if (e.persisted) fold(/(^|;\s*)finote_menu=folded/.test(document.cookie), false); });   // "back" to a page as it was

        const say = (el: HTMLElement | null) => {
            const text = !el || !wide.matches ? '' : el === button ? button.getAttribute('aria-label')
                : folded() ? ($('strong', el) || $(':scope > span:not(.nav__badge)', el))?.textContent.trim() : '';
            if (!text) { hush(); return; }
            const at = el!.getBoundingClientRect();
            word.textContent = text;
            word.style.top = at.top + at.height / 2 + 'px';
            word.style.left = 'calc(' + sidebar.getBoundingClientRect().right + 'px + .5rem)';
            word.hidden = false;
        };
        const named = '.nav__item, .user-card, [data-fold]';
        sidebar.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') say(target(e).closest(named)); });
        sidebar.addEventListener('pointerleave', hush);
        sidebar.addEventListener('focusin', (e) => { if (target(e).matches(':focus-visible')) say(target(e).closest(named)); });
        ['focusout', 'pointerdown', 'scroll'].forEach((what) => sidebar.addEventListener(what, hush, { passive: true }));
    })();

    // ---- Small hints ----------------------------------------------------------
    // data-tip="..." (or an empty data-tip: the aria-label) says in a small label what something stands for: under the
    // mouse, at the keyboard's focus, and after a tap on what does nothing else, like a day in the calendar of spending.
    (function hints() {
        const label = document.createElement('div');
        let about: HTMLElement | null = null, by = '';
        label.className = 'menu-word tip-word';
        label.setAttribute('aria-hidden', 'true');
        label.hidden = true;
        document.body.append(label);
        const hush = () => { about?.classList.remove('is-told'); about = null; label.hidden = true; };
        const of = (e: Event): HTMLElement | null => target(e).closest?.('[data-tip]') ?? null;
        const tell = (el: HTMLElement | null) => {
            if (el === about) return;
            hush();
            const inMenu = el?.closest('.sidebar') && document.body.classList.contains('is-folded');   // (it has its own label)
            const text = el && !inMenu ? el.dataset.tip || el.getAttribute('aria-label') : '';
            if (!el || !text) return;
            about = el;
            el.classList.add('is-told');
            label.textContent = text;
            label.hidden = false;
            const at = el.getBoundingClientRect(), own = label.getBoundingClientRect(), gap = 8, above = at.top - own.height - gap;
            label.style.left = Math.max(gap, Math.min(window.innerWidth - own.width - gap, at.left + (at.width - own.width) / 2)) + 'px';
            label.style.top = (above >= gap ? above : at.bottom + gap) + 'px';
        };
        document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') tell(of(e)); });
        document.addEventListener('focusin', (e) => { if (target(e).matches(':focus-visible')) tell(of(e)); });
        document.addEventListener('pointerdown', (e) => { by = e.pointerType; hush(); });
        document.addEventListener('click', (e) => { const el = of(e); if (by !== 'mouse' && el && !el.closest('a, button, label')) tell(el); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hush(); });
        ['focusout', 'page:renewed'].forEach((what) => document.addEventListener(what, hush));
        document.documentElement.addEventListener('pointerleave', hush);
        window.addEventListener('scroll', hush, { passive: true, capture: true });
    })();

    // ---- Topbar shadow on scroll ---------------------------------------------
    const topbar = $('.topbar');
    if (topbar) {
        const onScroll = () => topbar.classList.toggle('is-scrolled', window.scrollY > 4);
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
    }

    // ---- No scrolling for nothing ---------------------------------------------
    // .page keeps room free at its end, so that the Add button (on phones: the tab bar) never covers
    // the last line. When everything already is in view above it, that room alone would make the page
    // scroll, so then it goes (.is-fitting).
    (function fitPage() {
        const page = $('.page');
        if (!page || !('ResizeObserver' in window)) return;
        const root = document.documentElement;
        // The cards and lines themselves, not the rows and columns that only hold them
        const blocks = (el: Element): HTMLElement[] => Array.from(el.children as Iterable<HTMLElement>).flatMap((k) => (k.matches(':is(.grid, .stack, .row-between, .cards-box, .cards):not(.card)') ? blocks(k) : [k]));
        // From the layout, not from what is on the screen now: cards may still be sliding in.
        const place = (el: HTMLElement) => {
            let x = 0;
            let y = 0;
            for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) { x += n.offsetLeft; y += n.offsetTop; }
            return { right: x + el.offsetWidth, bottom: y + el.offsetHeight };
        };
        const check = () => {
            const air = parseFloat(getComputedStyle(root).fontSize) || 16;
            const cover = $$('.fab, .tabbar').find((e) => e.offsetWidth);
            page.classList.toggle('is-fitting', blocks(page).every((el) => {
                if (!el.offsetHeight) return true;
                const at = place(el);
                return at.bottom + air <= root.clientHeight
                    && (!cover || at.bottom + air / 2 <= cover.offsetTop || at.right <= cover.offsetLeft);
            }));
        };
        let frame = 0;
        const queue = () => { frame = frame || requestAnimationFrame(() => { frame = 0; check(); }); };
        check();   // before the page is first drawn
        new ResizeObserver(queue).observe(page);
        window.addEventListener('resize', queue);
        document.addEventListener('page:renewed', queue);
    })();

    // ---- Page scrollbar (computers) -------------------------------------------
    // theme.css hides the browser's page scrollbar on computers, because it sits in
    // a plain strip ("box") down the right edge. This draws the same green pill
    // floating over the page instead, and it behaves like the normal bar: drag the
    // pill, or click above/below it to move one screen. Phones/tablets and Windows
    // contrast themes keep the browser's own bar. The media query is the one in
    // theme.css and is watched live, so a laptop switching to tablet mode (or a
    // contrast theme switched on) never ends up with two bars or with none.
    (function pageScrollbar() {
        if (!('ResizeObserver' in window)) return;
        const mq = window.matchMedia('(hover: hover) and (pointer: fine) and (forced-colors: none)');
        const root = document.documentElement;
        let bar: HTMLElement;       // (made once there is a mouse)
        let thumb: HTMLElement;
        let frame = 0;
        let drag: { y: number; top: number; per: number } | null = null;

        const measure = () => {
            const view = root.clientHeight;
            const full = root.scrollHeight;
            const track = bar.clientHeight;
            const least = 2.25 * (parseFloat(getComputedStyle(root).fontSize) || 16);   // 36px on a laptop
            const size = Math.min(track, Math.max(least, Math.round(track * view / Math.max(full, 1))));
            return { max: full - view, room: track - size, size };
        };
        const draw = () => {
            frame = 0;
            const m = measure();
            // Not a mouse/touchpad screen now, nothing to scroll, or a dialog locked the page.
            const off = !mq.matches || m.max < 2 || document.body.classList.contains('modal-open');
            bar.classList.toggle('is-off', off);
            if (off) return;
            const at = Math.min(1, Math.max(0, window.scrollY / m.max));
            thumb.style.height = m.size + 'px';
            thumb.style.transform = 'translateY(' + Math.round(m.room * at) + 'px)';
        };
        const queue = () => { if (bar && !frame) frame = requestAnimationFrame(draw); };

        const build = () => {
            bar = document.createElement('div');
            thumb = document.createElement('div');
            bar.className = 'page-scroll is-off';
            bar.setAttribute('aria-hidden', 'true');
            thumb.className = 'page-scroll__thumb';
            bar.append(thumb);
            document.body.append(bar);
            window.addEventListener('scroll', queue, { passive: true });
            window.addEventListener('resize', queue);
            window.addEventListener('load', queue);
            window.addEventListener('pageshow', queue);
            new ResizeObserver(queue).observe(document.body);
            new MutationObserver(queue).observe(document.body, { attributes: true, attributeFilter: ['class'] });

            bar.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                if (e.target !== thumb) {
                    // Track above/below the pill: one screen up or down, like the normal bar.
                    const up = e.clientY < thumb.getBoundingClientRect().top;
                    window.scrollBy({ top: (up ? -1 : 1) * Math.max(40, root.clientHeight - 60), behavior: 'smooth' });
                    return;
                }
                const m = measure();
                drag = { y: e.clientY, top: window.scrollY, per: m.room > 0 ? m.max / m.room : 0 };
                thumb.setPointerCapture(e.pointerId);
                bar.classList.add('is-dragging');
            });
            thumb.addEventListener('pointermove', (e) => {
                if (drag) window.scrollTo({ top: drag.top + (e.clientY - drag.y) * drag.per, behavior: 'instant' });
            });
            const stop = () => { drag = null; bar.classList.remove('is-dragging'); };
            thumb.addEventListener('pointerup', stop);
            thumb.addEventListener('pointercancel', stop);
            thumb.addEventListener('lostpointercapture', stop);
            // Using the bar is not a click on the page: open menus stay open.
            bar.addEventListener('click', (e) => e.stopPropagation());
            draw();
        };

        if (mq.matches) build();
        // Older Safari has no addEventListener on media queries; the pill just stays as built there.
        if (mq.addEventListener) mq.addEventListener('change', () => { if (!bar && mq.matches) build(); else queue(); });
    })();

    // ---- Transaction form: expense / income / transfer ----------------------
    function syncTxForm(form: HTMLElement) {
        const kind = (form.querySelector('input[name="kind"]:checked') || {}).value || 'expense';
        $$('[data-show-for]', form).forEach((el) => {
            const show = el.dataset.showFor!.split(' ').includes(kind);
            el.hidden = !show;
            $$<Field>('select, input', el).forEach((i) => { i.disabled = !show; });
        });
        const label = $('[data-account-label]', form);
        if (label) label.textContent = t(kind === 'transfer' ? 'From account' : 'Account');
        const cat = $('select[name="category_id"]', form);
        if (cat) {
            let valid = false;
            $$('option[data-type]', cat).forEach((o) => {
                o.hidden = o.dataset.type !== kind;
                o.disabled = o.hidden;
                if (!o.hidden && o.selected) valid = true;
            });
            if (!valid && cat.value !== '') cat.value = '';
        }
        syncTxCurrency(form);
    }

    /** The amount is in the account's currency; a transfer to another currency also asks what arrives. */
    function syncTxCurrency(form: HTMLElement) {
        const field = (name: string) => form.querySelector<HTMLInputElement>('[name="' + name + '"]');
        const side = (name: string) => {
            const o = (field(name) as HTMLSelectElement | null)?.selectedOptions[0];
            const cur = o?.dataset.cur || 'IDR';
            return { chosen: !!o?.value, cur, rate: cur === 'IDR' ? 1 : Number(o!.dataset.rate) || 0, name: o?.text.split(' · ').slice(0, -1).join(' · ') ?? '' };
        };
        const from = side('account_id'), to = side('to_account_id'), amount = field('amount')!;
        setCurrency(amount, from.cur);
        const chips = $('.chips', amount.closest('.field')!);
        if (chips) chips.hidden = from.cur !== 'IDR';
        const n = parseAmount(amount.value, from.cur) || 0;

        const box = $('[data-received]', form);
        const kind = (form.querySelector('input[name="kind"]:checked') || {}).value;
        const across = !!box && kind === 'transfer' && from.chosen && to.chosen && from.cur !== to.cur;
        if (box) {
            const got = field('received')!;
            box.hidden = !across;
            got.disabled = !across;
            got.required = across;
            setCurrency(got, to.cur);
            const est = across && to.rate ? n * from.rate / to.rate : 0;
            const chip = $('[data-use-rate]', box)!;
            chip.hidden = !(est > 0);
            chip.dataset.useRate = est > 0 ? est.toFixed(to.cur === 'IDR' ? 0 : CUR[to.cur][1]) : '';
            chip.textContent = est > 0 ? t('At today\'s rate: {amount}', { amount: money(Number(chip.dataset.useRate), to.cur) }) : '';
        }
        const costs = $('[data-fee]', form);
        if (costs) {   // one of the two accounts pays the fee: what each of them loses and gets stands below it
            const [bySender, byReceiver] = $$<HTMLInputElement>('input', costs), fee = field('fee')!, payer = byReceiver.checked ? to : from;
            setCurrency(fee, payer.cur);
            const cost = parseAmount(fee.value, payer.cur) || 0, out = n + (payer === from ? cost : 0);
            const into = (across ? parseAmount(field('received')!.value, to.cur) || 0 : n) - (payer === to ? cost : 0);
            costs.hidden = kind !== 'transfer' || !(cost > 0) || !from.chosen || !to.chosen;
            bySender.nextElementSibling!.textContent = from.name;
            byReceiver.nextElementSibling!.textContent = to.name;
            const sums = [n > 0 && from.name + ' ' + money(-out, from.cur), into > 0 && to.name + ' +' + money(into, to.cur)];
            $('[data-fee-sum]', costs)!.replaceChildren(...sums.filter(Boolean).map((text) => Object.assign(document.createElement('span'), { textContent: text })));
        }
        const hint = $('[data-rp-hint]', form);
        if (hint) {
            hint.hidden = across || from.cur === 'IDR' || !(n > 0) || !from.rate;
            hint.textContent = hint.hidden ? '' : '≈ ' + rp(Math.round(n * from.rate));
        }
    }
    document.addEventListener('change', (e) => {
        const form = target(e).closest('[data-tx-form]');
        const { name } = target<Field>(e);
        if (form && name === 'to_account_id') {   // a top-up of an e-wallet costs something there; a bank charges the sender
            const payer = target<HTMLSelectElement>(e).selectedOptions[0]?.dataset.wallet === undefined ? 'account_id' : 'to_account_id';
            $$<HTMLInputElement>('input[name="fee_from"]', form).forEach((side) => { side.checked = side.value === payer; });
        }
        if (form && name === 'kind') syncTxForm(form);
        else if (form && /account_id$|^fee_from$/.test(name)) syncTxCurrency(form);
        if (target(e).matches('[data-currency-for]')) {
            const money = target<Field>(e).form!.querySelector<HTMLInputElement>('[name="' + CSS.escape(target(e).dataset.currencyFor!) + '"]');
            if (money) setCurrency(money, target<Field>(e).value);
        }
    });
    document.addEventListener('input', (e) => {
        const form = /^(amount|fee|received)$/.test(target<Field>(e).name) && target(e).closest('[data-tx-form]');
        if (form) syncTxCurrency(form);
    });
    document.addEventListener('click', (e) => {
        const chip = target(e).closest('[data-use-rate]');
        const got = chip && chip.closest('.field')!.querySelector('input[data-money]');
        if (!got) return;
        got.value = plain(Number(chip.dataset.useRate), curOf(got));
        got.dispatchEvent(new Event('input', { bubbles: true }));
        got.focus();
    });
    document.addEventListener('modal:open', (e) => {
        const form = $('[data-tx-form]', target(e));
        if (form) syncTxForm(form);
    }, true);
    $$('[data-tx-form]').forEach(syncTxForm);
    document.addEventListener('page:renewed', () => $$('[data-tx-form]').forEach(syncTxForm));   // (accounts and categories may be others now)
    document.addEventListener('click', (e) => {
        const chip = target(e).closest('[data-quick-amount]');
        if (!chip) return;
        const input = chip.closest('.field')!.querySelector('input[data-money]')!;
        input.value = plain(parseRp(input.value) + Number(chip.dataset.quickAmount), 'IDR');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
    });

    const asked = $('[data-in-view]');
    if (asked && performance.getEntriesByType('navigation')[0]?.type === 'navigate' && asked.getBoundingClientRect().top > innerHeight * .55) {
        asked.scrollIntoView({ block: 'start', behavior: 'instant' });
    }

    // ---- One entry in full (Transactions) ------------------------------------
    // Its row knows everything: what it shows, data-facts, and its buttons, which come back here with their names.
    const detail = $('#entry-detail');
    let here = 0;   // the row stays marked for a moment after the details are closed
    function showEntry(row: HTMLElement) {
        const opener = $('.list-row__open', row), amount = $('.amount', row)!, big = $('.detail__amount', detail!)!;
        const kind = /amount--(income|expense|transfer)/.exec(amount.className)?.[1];
        clearTimeout(here);
        $$('.is-here').forEach((r) => r.classList.remove('is-here'));
        row.classList.add('is-here');
        $('.detail', detail!)!.dataset.tone = kind || row.id.split('-')[1];
        $('.detail__tile', detail!)!.replaceChildren($('.icon-tile', row)!.cloneNode(true));
        $('.detail__title', detail!)!.textContent = $('.list-row__title', row)!.textContent;
        big.className = 'stat__value detail__amount ' + (kind ? 'amount--' + kind : '');
        figure(big, amount.textContent);
        $('.amount-note', detail!)!.textContent = $('.amount-note', row)?.textContent || '';
        $('[data-when-scheduled]', detail!)!.hidden = !row.matches('.is-scheduled');
        const facts = { ...JSON.parse(opener!.dataset.facts!), date: row.parentElement!.dataset.date };
        $$('[data-fact]', detail!).forEach((el) => {
            const said = facts[el.dataset.fact!];
            el.hidden = !said;
            ($('dd', el) || el).textContent = said || '';
        });
        $('.modal__foot', detail!)!.replaceChildren(...$$('.list-row__actions > *', row).map((el) => {
            const b = el.cloneNode(true) as HTMLElement, name = el.getAttribute('aria-label');
            b.className = 'btn ' + (!name ? 'btn-secondary' : el.matches('[data-confirm]') ? 'btn-danger-ghost' : 'btn-primary');
            b.hidden = false;
            ['tabindex', 'aria-label', 'data-open'].forEach((a) => b.removeAttribute(a));
            if (name) b.append(' ' + name);
            if (el.dataset.open) b.addEventListener('click', () => { closeModal(detail); el.click(); });   // the form takes the place of the details
            return b;
        }));
        openModal(detail, opener);
        $('.modal__body', detail!)!.scrollTop = 0;
    }
    detail?.addEventListener('modal:close', () => { here = setTimeout(() => $('.is-here')?.classList.remove('is-here'), 1500); });
    document.addEventListener('click', (e) => {
        const row = target(e).closest('.tx-list .list-row');
        if (row && !target(e).closest('.list-row__actions')) showEntry(row);
        // (the fee's way to its transfer, when that is on this page)
        const link = detail?.contains(target(e)) && target(e).closest('a[href*="#entry-"]');
        const there = link && document.getElementById(link.hash.slice(1));
        if (there) { e.preventDefault(); showEntry(there); }
    });

    // ---- Keyboard shortcut: "n" opens the quick-add form ----------------------
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
        if (target(e).closest('input, textarea, select, [contenteditable]')) return;
        if ($$('.modal').some((m) => !m.hidden)) return;
        const m = document.getElementById('tx-modal');
        if (m) { e.preventDefault(); openModal(m, $('.fab')); }
    });

    // ---- Password show/hide + strength meter ---------------------------------
    document.addEventListener('click', (e) => {
        const b = target(e).closest('[data-toggle-password]');
        if (!b) return;
        const input = b.parentElement!.querySelector('input')!;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        b.innerHTML = '<i class="ti ti-' + (show ? 'eye-off' : 'eye') + '"></i>';
        b.setAttribute('aria-label', t(show ? 'Hide password' : 'Show password'));
    });
    document.addEventListener('input', (e) => {
        if (!target(e).matches('[data-strength]')) return;
        const meter = document.getElementById(target(e).dataset.strength!);
        if (!meter) return;
        const v = target<HTMLInputElement>(e).value;
        let s = 0;
        if (v.length >= 8) s++;
        if (/[a-z]/.test(v) && /[A-Z]/.test(v)) s++;
        if (/\d/.test(v)) s++;
        if (/[^A-Za-z0-9]/.test(v) || v.length >= 12) s++;
        meter.dataset.level = String(v ? Math.max(1, s) : 0);
        const label = meter.parentElement!.querySelector('[data-strength-label]');
        if (label) label.textContent = v ? t(['Weak', 'Weak', 'Fair', 'Good', 'Strong'][s]) : '';
    });

    // ---- Copy buttons: <button data-copy="id"> copies a field, or the text of an element -------
    document.addEventListener('click', (e) => {
        const btn = target(e).closest('[data-copy]');
        const from = btn && document.getElementById(btn.dataset.copy!) as HTMLInputElement | null;   // (or any other element)
        if (!from) return;
        const copied = () => {
            toast('success', t('Copied.'));
            const sign = $('.ti-copy', btn);   // a tick for a moment, where one is looking
            if (!sign) return;
            sign.classList.replace('ti-copy', 'ti-check');
            setTimeout(() => sign.classList.replace('ti-check', 'ti-copy'), 2000);
        };
        const byHand = () => { if (from.select) { from.focus(); from.select(); } else getSelection()!.selectAllChildren(from); };   // still selected for Ctrl+C
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText((from.value ?? from.textContent).trim()).then(copied, byHand);
        } else {
            byHand();
            try { if (document.execCommand('copy')) copied(); } catch (_) { /* selected: copy by hand */ }
        }
    });

    // ---- Tab bars that scroll sideways (phones): the chosen tab is in view -----------
    const showTabs = () => $$('.tabs').forEach((bar) => {
        const on = $('.tab.is-active', bar);
        if (!on || bar.scrollWidth <= bar.clientWidth) return;
        const b = bar.getBoundingClientRect();
        const a = on.getBoundingClientRect();
        bar.scrollLeft += (a.left + a.width / 2) - (b.left + b.width / 2);
    });
    showTabs();
    document.fonts?.ready.then(showTabs);   // the names get their real width with the font
    document.addEventListener('page:renewed', (e) => { if (e.detail.changed.some((el) => el.closest('.tabs'))) showTabs(); });

    // ---- Print buttons (no inline onclick: the CSP blocks inline handlers) --------
    // On paper always the light look: dark boxes cost ink, and the light text on them can't be read. The charts change
    // before the print window opens: drawn again inside "beforeprint", they wipe everything behind them off the paper.
    const root = document.documentElement;
    let fromDark = false;
    const print = () => {
        if (root.dataset.theme !== 'dark') { window.print(); return; }
        fromDark = true;
        root.dataset.theme = 'light';
        window.Finote.charts?.redraw();
        requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
    };
    document.addEventListener('click', (e) => { if (target(e).closest('[data-print]')) print(); });
    document.addEventListener('keydown', (e) => {
        if (root.dataset.theme !== 'dark' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'p') return;
        e.preventDefault();
        print();
    });
    window.addEventListener('beforeprint', () => { if (root.dataset.theme === 'dark') { fromDark = true; root.dataset.theme = 'light'; } });   // from the browser's own menu
    window.addEventListener('afterprint', () => {
        if (!fromDark) return;
        fromDark = false;
        root.dataset.theme = 'dark';
        window.Finote.charts?.redraw();
    });

    // ---- Fields that appear only when another field changes ------------------------
    //   <div data-reveal-for="p-email" hidden> ... </div>  shows (and requires) its input
    //   once the input #p-email no longer holds its original value.
    const syncReveal = (box: HTMLElement) => {
        const src = document.getElementById(box.dataset.revealFor!) as HTMLInputElement | null;
        if (!src) return;
        const changed = src.value.trim().toLowerCase() !== src.defaultValue.trim().toLowerCase();
        box.hidden = !changed;
        box.querySelectorAll('input').forEach((i) => { i.required = changed; });
    };
    $$('[data-reveal-for]').forEach(syncReveal);
    document.addEventListener('input', (e) => {
        if (!target(e).id) return;
        $$('[data-reveal-for="' + CSS.escape(target(e).id) + '"]').forEach(syncReveal);
    });

    // ---- Phones: the on-screen keyboard -----------------------------------------------
    // It covers the bottom of the page, where a dialog's fields and buttons are. --kb is how much it
    // covers, and theme.css puts the dialog above that.
    const view = window.visualViewport;
    if (view && TOUCH) {
        const covered = () => {
            const kb = view.scale > 1.01 ? 0 : Math.round(window.innerHeight - view.height - view.offsetTop);   // 0 while zoomed in
            document.documentElement.style.setProperty('--kb', (kb > 80 ? kb : 0) + 'px');
        };
        view.addEventListener('scroll', covered);
        view.addEventListener('resize', () => {
            covered();
            const at = document.activeElement;
            if (at?.closest('.modal__body')) requestAnimationFrame(() => at.scrollIntoView({ block: 'nearest' }));
        });
    }

    // ---- A thin line at the top while the next page is on its way ------------------------
    // (the installed app has no browser bar that shows it).
    let line: HTMLElement | null = null;
    let lineTimer = 0;
    function loadingLine(on: boolean) {
        clearTimeout(lineTimer);
        if (!on) { line?.remove(); line = null; return; }
        lineTimer = setTimeout(() => {   // not for pages that come at once
            line = line || document.createElement('div');
            line.className = 'loading-line';
            line.setAttribute('aria-hidden', 'true');
            document.body.append(line);
            lineTimer = setTimeout(loadingLine, 30000, false);
        }, 150);
    }
    document.addEventListener('click', (e) => {
        const a = target(e).closest('a[href]');
        if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        if (a.target === '_blank' || a.matches('[download]') || a.origin !== location.origin) return;
        if (a.hash && a.pathname === location.pathname && a.search === location.search) return;   // a place on this page
        loadingLine(true);
    });
    document.addEventListener('submit', (e) => { if (!e.defaultPrevented) loadingLine(true); });

    // "Back" leads to the page somebody came from, as they left it: a debt is opened from Debts, Budgets, the Dashboard and
    // Transactions. The address in the link is for whoever came another way.
    const back = $<HTMLAnchorElement>('a[data-back]'), before = back && document.referrer ? new URL(document.referrer) : null;
    if (back && before?.origin === location.origin && ['/account', ...$$<HTMLAnchorElement>('.nav__item').map((a) => a.pathname)].includes(before.pathname)) {
        back.href = before.href;
        back.addEventListener('click', (e) => {
            if (history.length < 2 || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;   // a tab of its own has nothing to go back to
            e.preventDefault();
            loadingLine(true);
            history.back();
        });
    }
    window.addEventListener('pageshow', () => loadingLine(false));   // back to a page the browser kept
    window.addEventListener('finote-in-browser', () => {   // the Windows app opened Google's page there (src/desktop/main.ts)
        loadingLine(false);
        $$('.is-loading').forEach((b) => busy(b as HTMLButtonElement, false));
        toast('info', t('Go on in your browser. Finlora comes back here by itself.'));
    });

    // ---- The next page ahead of time -----------------------------------------------------
    // While the mouse rests on a link to another page (on a phone: as soon as a finger touches it), the
    // browser already asks the server for that page, so after the click it only has to show it. Opening
    // a page never changes anything (the language links do, so not those). What was asked for ahead is
    // dropped together with this page, after every saved form (forgetAhead), and after half a minute,
    // because an AI app or another device may have added something meanwhile.
    let forgetAhead = () => {};
    if (document.body.matches('.app-body') && !navigator.connection?.saveData && window.HTMLScriptElement.supports?.('speculationrules')) {
        let rules: HTMLScriptElement | null = null;
        let since = 0;
        const renew = (age: number) => {
            if (rules && Date.now() - since < age) return;
            rules?.remove();   // and with it what was asked for ...
            since = Date.now();
            rules = document.createElement('script');
            rules.type = 'speculationrules';
            rules.nonce = $('script[nonce]')?.nonce || '';
            rules.textContent = JSON.stringify({ prefetch: [{
                where: { and: [
                    { href_matches: { pathname: '/(dashboard|transactions|accounts?|budgets|savings|debts?|reports|money-health|settings)' } },
                    { not: { selector_matches: '[aria-current], [hreflang], [href*="lang="], [target], [download]' } },
                ] },
                eagerness: TOUCH ? 'conservative' : 'moderate',
            }] });
            setTimeout(() => document.head.append(rules!), 0);   // ... but not when the new ones are there at once
        };
        forgetAhead = () => { rules?.remove(); rules = null; };
        renew(0);
        const onLink = (kind: 'pointerover' | 'pointerdown', age: number) => document.addEventListener(kind, (e) => { if (target(e).closest?.('a[href]')) renew(age); }, { capture: true, passive: true });
        onLink('pointerover', 20000);
        onLink('pointerdown', 40000);
    }

    // ---- The Dashboard's balance rolls on from what it was when it was last shown (data-roll) --------
    const CALM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let still = () => {};   // it is there at once (before live.ts changes the page)
    function rollOn() {
        const roll = $('[data-roll]');
        if (!roll || CALM || roll.textContent.includes('-')) return;
        const from = Number(roll.dataset.roll), to = parseRp(roll.textContent), kept = [...roll.childNodes];
        if (!(from >= 0) || from === to) return;
        const face = document.createElement('span'), read = document.createElement('span');
        face.setAttribute('aria-hidden', 'true');
        face.append(...kept.map((n) => n.cloneNode(true)));
        read.className = 'sr-only';   // a screen reader only ever meets the real amount
        read.textContent = roll.textContent;
        roll.replaceChildren(face, read);
        let start = 0;
        let over = false;
        still = () => { if (!over) roll.replaceChildren(...kept); over = true; };
        const step = (now: number) => {
            if (over) return;
            start = start || now;
            const x = Math.min(1, (now - start) / 900);
            face.lastChild!.textContent = NBSP + nf.format(Math.round(from + (to - from) * (1 - (1 - x) ** 4)));
            if (x < 1) requestAnimationFrame(step); else still();
        };
        step(0);   // the old amount at once; the time runs from the first frame on
    }
    rollOn();
    document.addEventListener('page:renewed', rollOn);

    // ---- What moves by itself --------------------------------------------------------------------------
    // Lights run along the money streams, a glow wanders over the gradient cards, the small cards of the front page float.
    // The graphics chip only moves ready-made pictures, as often as the screen can show a new one (60, 120 or more times a
    // second: that is what makes it smooth), and the page itself has nothing to do for it. What is so slow that a step is
    // less than half a point wide is calm: 30 steps a second, all such things at the same moments. Nobody can tell, and in
    // between the chip has nothing to do. They all rest out of sight, under a dialog and when nobody is there. (Two
    // movements of one element at the same time, and the browser takes them all away from the graphics chip for good:
    // whatever else moves such an element has to be over first, or sit around it.)
    const BEAT = 1000 / 30;
    /** Goes on from where it is, on the beat. */
    const play = (a: Animation) => {
        const at = +(a.currentTime || 0);
        a.play();
        a.startTime = Math.round((+document.timeline.currentTime! - at) / BEAT) * BEAT;
    };
    /** Round and round. at(0 ... 1): where it is; ahead (0 ... 1): how far it already is; places: how many of them the browser
     *  is told, it finds the way between them by itself. */
    function move(el: Element, seconds: number, at: (part: number) => Keyframe, ahead: number, calm = false, places = 60) {
        const beat = calm && noChip() ? 2 * BEAT : BEAT;   // (without a chip every step is work for the processor)
        calm ||= noChip();
        const steps = Math.max(1, Math.round(seconds * 1000 / places / beat)), ms = calm ? places * steps * beat : seconds * 1000;
        const a = el.animate(Array.from({ length: places + 1 }, (_, k) => ({ ...at(k / places), easing: calm ? 'steps(' + steps + ')' : 'linear' })), { duration: ms, iterations: Infinity });
        a.startTime = -Math.round(ahead * ms / BEAT) * BEAT;   // on the beat
        return a;
    }
    // A page that was only left open must not keep a laptop busy: when nobody has touched it for three minutes, all of this
    // rests (page:rest), and with the next touch it goes on from where it was.
    const REST = 180000;
    let touched = performance.now(), resting = false;
    const rest = (now: boolean) => { resting = now; document.dispatchEvent(new CustomEvent('page:rest', { detail: now })); };
    const watch = () => { const left = touched + REST - performance.now(); if (left > 0) setTimeout(watch, left); else rest(true); };
    const touch = () => { touched = performance.now(); if (resting) { rest(false); watch(); } };
    if (!CALM) {
        for (const what of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'focus', 'visibilitychange']) window.addEventListener(what, touch, { passive: true, capture: true });
        watch();
    }
    const extra = (parent: Element, tag: string, name: string) => { const el = document.createElement(tag); el.className = name; el.setAttribute('aria-hidden', 'true'); parent.append(el); return el; };
    const MOVES: FinoteTools['MOVES'] = {
        /** data-way of a ribbon (flowDiagram() in src/server/visuals.ts): colour, thickness, then the points of its middle line. */
        '.flow': (box) => {
            $$('.lights', box).forEach((l) => l.remove());
            const svg = $$('svg', box).find((s) => s.clientWidth);   // the wide or the narrow drawing
            if (!svg) return [];
            const { width, height } = svg.viewBox.baseVal, kx = svg.clientWidth / width, ky = svg.clientHeight / height;
            let k = 0;
            return $$('[data-way]', svg).flatMap((ribbon) => {
                const [colour, thick, ...way] = ribbon.dataset.way!.split(' '), p = way.map((v, i) => +v * (i % 2 ? ky : kx)), curves = (p.length - 2) / 6;
                const group = extra(svg.parentElement!, 'span', 'lights');
                group.style.setProperty('--c', colour);
                return Array.from({ length: Math.min(6, 1 + Math.floor(+thick / 30)) }, () => {
                    k += 1;
                    const across = ((k * .618) % 1 - .5) * .6 * +thick * ky;   // each one has its own lane, pace and start
                    const pace = Math.max(4.5, (p.at(-2)! - p[0]) / 90) * (1 + (k * .382) % 1 * .6);
                    return move(extra(group, 'i', ''), pace, (way01) => {
                        const c = Math.min(curves - 1, Math.floor(way01 * curves)), t = way01 * curves - c, u = 1 - t;
                        const on = (i: number) => u * u * u * p[c * 6 + i] + 3 * u * u * t * p[c * 6 + i + 2] + 3 * u * t * t * p[c * 6 + i + 4] + t * t * t * p[c * 6 + i + 6];
                        return { transform: 'translate(' + on(0).toFixed(1) + 'px,' + (on(1) + across).toFixed(1) + 'px)', opacity: Math.min(1, way01 * 10, (1 - way01) * 10).toFixed(2) };
                    }, (k * .755) % 1);
                });
            });
        },
        '.card-hero': (card) => {
            const w = card.clientWidth, h = card.clientHeight, glow = $('.hero-glow', card) || extra(card, 'i', 'hero-glow');
            return [move(glow, 26, (x) => ({
                transform: 'translate(' + (w * (.5 + .42 * Math.cos(x * 2 * Math.PI))).toFixed(1) + 'px,' + (h * (.5 + .5 * Math.sin(x * 4 * Math.PI))).toFixed(1) + 'px)',
            }), .1, true)];
        },
        '.lp-float': (box) => $$('.lp-float__c', box).map((card, i) => move(card, 6.5 + i, (x) => {
            const up = (1 - Math.cos(x * 2 * Math.PI)) / 2;
            return { transform: 'translateY(' + (-14 * up).toFixed(2) + 'px) rotate(' + up.toFixed(3) + 'deg)' };
        }, 0, true)),
    };
    if (!CALM && window.ResizeObserver && window.IntersectionObserver && document.timeline) {
        const all: Map<Element, { make: (el: HTMLElement) => Animation[]; list: Animation[]; seen: boolean }> = new Map();   // element -> { make, list: its animations, seen }
        const settle = () => all.forEach(({ list, seen }) => {
            const on = seen && !resting && !document.body.classList.contains('modal-open');
            list.forEach((a) => { if (on === (a.playState !== 'paused')) return; if (on) play(a); else a.pause(); });
        });
        const size = new ResizeObserver((seen) => {
            seen.forEach(({ target: el }) => { const m = all.get(el)!; m.list.forEach((a) => a.cancel()); m.list = m.make(el as HTMLElement); });
            settle();
        });
        const sight = new IntersectionObserver((seen) => { seen.forEach((s) => { all.get(s.target)!.seen = s.isIntersecting; }); settle(); });
        const met = new WeakSet();
        const begin = (changed: Element[]) => Object.entries(MOVES).forEach(([what, make]) => $$(what).forEach(async (el) => {
            const m = all.get(el);
            if (m && m.list.length && el.matches('.flow') && changed.some((c) => el.contains(c))) {
                // other streams now: the lights go, and come back in their new lanes once the drawing stands still
                m.list.forEach((a) => a.cancel());
                m.list = [];
                $$('.lights', el).forEach((l) => l.remove());
                setTimeout(() => { m.list.forEach((a) => a.cancel()); m.list = make(el); settle(); }, 600);
            }
            if (met.has(el)) return;
            met.add(el);
            await Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished));
            all.set(el, { make, list: [], seen: false });
            size.observe(el);
            sight.observe(el);
        }));
        // (after what comes in when a page opens: that is still moving, and more urgent)
        setTimeout(begin, 1500, []);
        document.addEventListener('page:renewed', (e) => {
            all.forEach(({ list }, el) => {
                if (el.isConnected) return;
                list.forEach((a) => a.cancel());
                size.unobserve(el);
                sight.unobserve(el);
                all.delete(el);
            });
            begin(e.detail.changed);
        });
        ['modal:open', 'modal:close', 'page:rest'].forEach((e) => document.addEventListener(e, settle, true));
    }

    // ---- A light follows the mouse over the green cards --------------------------------------------------
    // (one ready-made picture that is only moved, so it costs next to nothing)
    if (!CALM && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
        const lights = () => $$('.card-hero').filter((card) => !$('.hero-light', card)).forEach((card) => {
            const light = document.createElement('i');
            light.className = 'hero-light';
            light.setAttribute('aria-hidden', 'true');
            card.append(light);
            card.addEventListener('pointermove', (e) => {
                const at = card.getBoundingClientRect();
                light.style.transform = 'translate(' + Math.round(e.clientX - at.left) + 'px,' + Math.round(e.clientY - at.top) + 'px)';
            }, { passive: true });
        });
        lights();
        document.addEventListener('page:renewed', lights);
    }

    // ---- Finlora as an app ------------------------------------------------------------------
    // (manifest.webmanifest; installHere() in src/server/apps.ts has the button.) The browser asks with a window of its own and makes
    // the app itself. Chrome and Edge on a computer let our button start that at any time (navigator.install), other browsers only
    // once they offer it (beforeinstallprompt), and where nothing comes, [data-by-hand] says how it goes.
    let offer: InstallQuestion | null = null, waiting = false;   // waiting: the button was tapped before the browser offered it
    const show = (which: string) => $$('[data-by-hand], [data-ready], [data-installed]').forEach((el) => { el.hidden = !el.matches(which); });
    const ask = () => { offer!.prompt(); offer = null; waiting = false; };   // a browser lets it be asked once; the next page gets a new one
    const installed = () => {
        const button = $('[data-install-now]');
        $('#install-hint')?.remove();
        if (!button) toast('success', t('Finlora is installed. Open it from its own icon.'));
        else if (!button.hidden) { button.hidden = true; show('[data-installed]'); }
    };
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        offer = e;
        if (waiting && navigator.userActivation?.isActive) ask();   // the tap was a moment ago and still counts
        else if (waiting) show('[data-ready]');
    });
    window.addEventListener('appinstalled', installed);
    document.addEventListener('click', (e) => {
        const b = target(e).closest('[data-install-link], [data-install-now]');
        if (!b) return;
        const here = b.matches('[data-install-now]'), byHand = () => { if (here) show('[data-by-hand]'); else location.href = (b as HTMLAnchorElement).href; };
        if (!navigator.install && !offer) {   // (a link then opens the page that has the button)
            if (here) { waiting = true; byHand(); }
            return;
        }
        e.preventDefault();
        loadingLine(false);   // no page is on its way after all
        if (!navigator.install) return ask();
        const asked = performance.now();   // "no" from a person takes a moment; at once it comes from a browser that can't do it here (a private window)
        navigator.install().then(installed, (no: Error) => { if (no.name !== 'AbortError' || performance.now() - asked < 400) byHand(); });
    });

    // An app stays signed in, so in it the box is ticked to begin with.
    function tickInApp() {
        if (asApp()) $$('input[data-on-in-app]').forEach((i) => { i.checked = true; i.removeAttribute('data-on-in-app'); });
    }
    tickInApp();
    OWN_WINDOW.addEventListener?.('change', tickInApp);

    // On phones the Dashboard says how to put Finlora among the apps, until that is closed (not when the app is in use).
    const hint = $('#install-hint');
    if (hint && !asApp() && kept('finote-install') !== 'no') {
        hint.hidden = false;
        $('[data-hint-close]', hint)!.addEventListener('click', () => { keep('finote-install', 'no'); hint.remove(); });
    }

    // What an address opens: #add the form for a new transaction ("Add a transaction", held on the app's icon),
    // #entry-tx-12 the details of that entry (a click on it on the Dashboard), #budget-3 of that budget, #adjust-3 "Adjust balance" of that account.
    function openFromAddress() {
        const form = document.getElementById('tx-modal'), entry = /^#(entry-[a-z]+-\d+)$/.exec(location.hash)?.[1];
        const adjust = /^#adjust-\d+$/.test(location.hash) && $(location.hash);
        const budget = /^#budget-\d+$/.test(location.hash) && $('[data-open="' + location.hash.slice(1) + '"]');
        if (!(location.hash === '#add' && form) && !(entry && detail) && !adjust && !budget) return;
        history.replaceState(null, '', location.pathname + location.search);   // or it would open again after saving
        if (budget) {
            budget.closest('.card')!.scrollIntoView({ block: 'center', behavior: 'instant' });
            openModal(document.getElementById(budget.dataset.open!), budget);
            return;
        }
        if (!entry) { openModal(adjust ? document.getElementById(adjust.dataset.open!) : form, adjust || $('.fab')); return; }
        const row = document.getElementById(entry);
        if (!row) { toast('warning', t('That entry is not in this list.')); return; }
        row.scrollIntoView({ block: 'center', behavior: 'instant' });
        showEntry(row);
    }
    window.addEventListener('hashchange', openFromAddress);
    document.addEventListener('DOMContentLoaded', openFromAddress);   // or earlier: forms.ts calls it as soon as it is ready

    // For the service worker's screens (sw.js), which have no page to look these up in.
    keep('finote-lang', document.documentElement.lang);
    if (document.body.matches('.app-body')) keep('finote-theme', document.documentElement.dataset.theme!);
    if (location.protocol === 'https:' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js').catch(() => { /* the website works without it */ });
    }

    // ---- Messages from the server ---------------------------------------------
    const flashes = (page: Document): Said[] => { try { return JSON.parse($('#finote-flash', page)!.textContent) || []; } catch (e) { return []; } };
    flashes(document).forEach((f) => toast(f.type, f.message));

    window.Finote = { toast, rp, rpShort, money, figure, parseRp, openModal, closeModal, fillForm, csrf, t, $, $$,
        openFromAddress, busy, confirmFirst, wake, quiet, asApp, loadingLine, heard: (yes: boolean) => { heard = yes ? Date.now() : 0; }, forgetAhead: () => forgetAhead(),
        onBack, offBack, keep, CALM, BEAT, play, move, MOVES, sent, every, flashes, still: () => still(), own: { on: 0, n: 0 } };   // (own: forms on their way, and how many went)
})();

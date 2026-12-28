/* The owner's form for a wallet address (Settings -> Hyperliquid): a private key pasted by mistake doesn't even leave the browser. */
window.addEventListener('submit', (e) => {
    const form = e.target as HTMLFormElement;
    if (form.id !== 'wallet-form') return;
    const field = form.elements.namedItem('address') as HTMLInputElement, typed = field.value.trim();
    if (/^0x[0-9a-f]{40}$/i.test(typed)) return;
    e.preventDefault();
    const secret = /^(0x)?[0-9a-f]{64}$/i.test(typed) || typed.split(/\s+/).length > 11;
    if (secret) field.value = '';
    window.Finote.toast('error', secret ? form.dataset.secret! : form.dataset.wrong!);
    field.focus();
}, true);

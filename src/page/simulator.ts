/* The savings simulator (Money health): what an amount now and one every month grow into. */
import { $ } from './lib/dom';

const F = window.Finote;

const typed = (id: string): string => $<HTMLInputElement>('#' + id)!.value;

function show(): void {
    const start = F.parseRp(typed('sim-start')), monthly = F.parseRp(typed('sim-monthly'));
    const months = Math.max(1, Math.min(40, parseInt(typed('sim-years'), 10) || 1)) * 12, rate = Math.max(0, parseFloat(typed('sim-rate')) || 0) / 100 / 12;
    let total = start;
    for (let i = 0; i < months; i++) total = total * (1 + rate) + monthly;
    const put = start + monthly * months;
    F.figure($('[data-sim-in]')!, F.rp(put));
    F.figure($('[data-sim-growth]')!, '+' + F.rp(Math.round(total - put)));
    F.figure($('[data-sim-total]')!, F.rp(Math.round(total)));
}
$('[data-sim]')!.addEventListener('input', () => setTimeout(show, 0));   // (after app.ts has put the dots into the amount)
document.addEventListener('page:renewed', show);
show();

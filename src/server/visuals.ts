/** Drawings: the money-flow diagram, the score gauge, charts, and the small pictures inside cards (look: assets/css/theme.css). */
import { sum } from './finance.ts';
import { each, html, raw, type Html } from './html.ts';
import { fmtDayMonth, monthName, t } from './i18n.ts';
import { cut, perRequest } from './ctx.ts';
import { money, moneyShort, round } from './money.ts';
import { dayOf, daysIn, monthBounds, today, yearMonth } from './time.ts';
import { paletteKey } from './ui.ts';

/** A place in a drawing, with one decimal. */
const at = (n: number): string => round(n, 1).toFixed(1);
/** A share, for CSS: 12.5% */
const share = (part: number, decimals = 1): string => round(part * 100, decimals) + '%';

// ---------------------------------------------------------------------------
// Streams of money
// ---------------------------------------------------------------------------
export interface Flow { name: string; amount: number; color: string }
/**
 * Money flow: one bar splitting into ribbons whose thickness is the amount. It is drawn twice, wide and narrow; CSS shows the one
 * that fits its container. data-way is for the lights that app.ts lets run along a ribbon: its colour, its thickness and its
 * middle line (the points of its curves).
 */
export function flowDiagram(all: Flow[], source = t('Income')): Html | '' {
    const flows = all.filter((f) => f.amount > 0);
    if (!flows.length) return '';
    return html`<div class="flow">${flowDrawing(flows, source, 'floww', { width: 1080, height: 300, from: 200, to: 720, gap: 24, narrow: false })}${
        flowDrawing(flows, source, 'flown', { width: 330, height: 240, from: 10, to: 172, gap: 42, narrow: true })}<span class="sr-only">${/* gap 42: every name + amount keeps clear of the next */
        t('{source} {total} splits into {parts}', { source, total: money(sum(flows.map((f) => f.amount))), parts: flows.map((f) => `${f.name} ${money(f.amount)}`).join(', ') })}</span></div>`;
}

interface FlowSize { width: number; height: number; from: number; to: number; gap: number; narrow: boolean }
function flowDrawing(flows: Flow[], source: string, id: string, { width, height, from, to, gap, narrow }: FlowSize): Html {
    const total = sum(flows.map((f) => f.amount)), thick = flows.map((f) => Math.max(4, f.amount / total * height)), all = sum(thick);
    const high = all + gap * (flows.length - 1) + 24, top = (high - all) / 2, mid = (from + to) / 2;
    const shown = (n: number): string => n >= 1e9 ? moneyShort(n) : money(n);   // longer than this it would run into the name
    let left = top, right = 12;   // where the next ribbon begins on each side
    const parts = flows.map(({ name, amount, color }, i) => {
        const [y1, y2, w] = [left, right, thick[i]], [a, b] = [y1 + w / 2, y2 + w / 2];
        left += w;
        right += w + gap;
        const edges = `M${from} ${at(y1)}C${mid} ${at(y1)} ${mid} ${at(y2)} ${to} ${at(y2)}V${at(y2 + w)}C${mid} ${at(y2 + w)} ${mid} ${at(y1 + w)} ${from} ${at(y1 + w)}Z`;
        const way = `${color} ${at(w)} ${from} ${at(a)} ${mid} ${at(a)} ${mid} ${at(b)} ${to} ${at(b)}`, x = to + 20;
        const label = name.length > 17 ? cut(name, 16) + '…' : name;
        return {
            colors: html`<linearGradient id="${id}${i}" gradientUnits="userSpaceOnUse" x1="${from}" y1="0" x2="${to}" y2="0"><stop stop-color="${color}" stop-opacity=".26"/><stop offset="1" stop-color="${color}" stop-opacity=".92"/></linearGradient>`,
            ribbon: html`<g class="flow__part" style="--i:${i}"><path class="flow__ribbon" d="${edges}" fill="url(#${id}${i})" data-way="${way}"/><rect x="${to}" y="${at(y2)}" width="8" height="${at(w)}" rx="4" fill="${color}"/>${narrow
                ? html`<text x="${x}" y="${at(b - 3)}" class="flow__name">${label}</text><text x="${x}" y="${at(b + 13)}" class="flow__amt">${shown(amount)}</text>`
                : html`<text x="${x}" y="${at(b + 5)}" class="flow__name">${label}</text><text x="${width}" y="${at(b + 5)}" text-anchor="end" class="flow__amt">${shown(amount)}</text>`}</g>`,
        };
    });
    return html`<div class="flow__draw flow__draw--${narrow ? 'narrow' : 'wide'}" aria-hidden="true"><svg class="flow__svg" viewBox="0 0 ${width} ${at(high)}"><defs>${parts.map((p) => p.colors)}</defs>${parts.map((p) => p.ribbon)}<rect x="${from - 10}" y="${at(top)}" width="12" height="${at(all)}" rx="6" fill="#17684B"/>${!narrow
        && html`<text x="${from - 28}" y="${at(high / 2 - 6)}" text-anchor="end" class="flow__name">${source}</text><text x="${from - 28}" y="${at(high / 2 + 20)}" text-anchor="end" class="flow__total">${shown(total)}</text>`}</svg></div>`;
}

/** Behind the sign-in card: money comes in as one stream and leaves in many (a picture without figures, so nobody takes it for someone's data). */
export function authStreams(): Html {
    const streams: [color: string, thick: number, end: number][] = [   // end: its upper edge at the right side
        ['#9C4A7F', 32, 44], ['#E2569B', 32, 166], ['#D3C62C', 20, 286], ['#84B814', 16, 386], ['#16A08A', 18, 476], ['#2590E0', 34, 574], ['#1E7F5C', 52, 712]];
    let left = 560, middle = 350;   // its upper edge at the left side, where it is a quarter thicker, and behind the card
    const n = (v: number): string => String(round(v, 1));
    const parts = streams.map(([color, w, end], i) => {
        const [a, b, c] = [[left, left + w * 1.25], [middle, middle + w], [end, end + w * 1.3]];
        left = a[1];
        middle = b[1];
        const [[a0, a1, am], [b0, b1, bm], [c0, c1, cm]] = [a, b, c].map(([y1, y2]) => [n(y1), n(y2), n((y1 + y2) / 2)]);   // (the last one: its middle line, see flowDiagram())
        return {
            colors: html`<linearGradient id="as${i}"><stop stop-color="#1E9A6B" stop-opacity=".36"/><stop offset=".42" stop-color="#5DBB8F" stop-opacity=".3"/><stop offset=".62" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity=".62"/></linearGradient>`,
            path: html`<path d="M0 ${a0}C300 ${a0} 400 ${b0} 720 ${b0}S1130 ${c0} 1440 ${c0}V${c1}C1130 ${c1} 1040 ${b1} 720 ${b1}S300 ${a1} 0 ${a1}Z" fill="url(#as${i})" data-way="${color} ${w} 0 ${am} 300 ${am} 400 ${bm} 720 ${bm} 1040 ${bm} 1130 ${cm} 1440 ${cm}"/>`,
        };
    });
    return html`<div class="auth__streams" aria-hidden="true"><svg viewBox="0 0 1440 900" preserveAspectRatio="none"><defs>${parts.map((p) => p.colors)}</defs>${parts.map((p) => p.path)}</svg></div>`;
}

// ---------------------------------------------------------------------------
// Charts and the gauge
// ---------------------------------------------------------------------------
/**
 * A chart (Chart.js). Its figures stand in data-chart; src/page/charts.ts draws them, and lets the chart move on when others
 * come (live.ts). chart: type (line, bar, doughnut) and what that type takes there.
 */
export const chart = (id: string, label: string, chart: { type: 'line' | 'bar' | 'doughnut' } & Record<string, unknown>): Html =>
    html`<canvas id="${id}" role="img" aria-label="${label}" data-chart="${JSON.stringify(chart)}"></canvas>`;

/** Half a circle for a score of 0 to 100. */
export function gauge(score: number): Html {
    const arc = raw('d="M14 104a86 86 0 0 1 172 0" fill="none" stroke-width="18" stroke-linecap="round"');
    return html`<div class="gauge" role="img" aria-label="${t('{score} out of 100', { score })}"><svg viewBox="0 0 200 116" aria-hidden="true"><defs><linearGradient id="gauge-g"><stop stop-color="#E89AC0"/><stop offset=".5" stop-color="#C9DE6A"/><stop offset="1" stop-color="#1E9A6B"/></linearGradient></defs><path class="gauge__track" ${arc} stroke="#fff" stroke-opacity=".85"/>${score > 0
        && html`<path class="gauge__arc" pathLength="100" stroke-dasharray="${Math.min(100, score)} 200" ${arc} stroke="url(#gauge-g)"/>`}</svg><b>${score}</b></div>`;
}

// ---------------------------------------------------------------------------
// Small pictures in cards. Each is '' when there is nothing to draw.
// ---------------------------------------------------------------------------
/** A soft line through points that never swings past them (monotone cubic), as an SVG path. x must rise. */
export function smoothPath(points: [x: number, y: number][]): string {
    const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
    let d = `M${at(points[0][0])} ${at(points[0][1])}`, from = slope[0] ?? 0;
    slope.forEach((s, i) => {
        const [[x1, y1], [x2, y2]] = [points[i], points[i + 1]], next = slope[i + 1] ?? s, step = (x2 - x1) / 3;
        const to = s * next <= 0 ? 0 : 2 * s * next / (s + next);
        d += `C${at(x1 + step)} ${at(y1 + from * step)} ${at(x2 - step)} ${at(y2 - to * step)} ${at(x2)} ${at(y2)}`;
        from = to;
    });
    return d;
}

const sparks = perRequest(() => ({ count: 0 }));
/** Amounts over time as a line without axes; it fills its box, in its text colour. flat: a straight line when nothing moved. */
export function sparkLine(amounts: Iterable<number>, extra = '', flat = false): Html | '' {
    const all = [...amounts], low = Math.min(...all), span = Math.max(...all) - low;
    if (all.length < 2 || (span <= 0 && !flat)) return '';
    const d = smoothPath(all.map((n, i) => [i * 600 / (all.length - 1), span > 0 ? 96 - (n - low) / span * 88 : 60])), id = `spark${++sparks().count}`;
    return html`<svg class="spark-line${extra && ' ' + extra}" viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".34"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path fill="url(#${id})" d="${d}V100H0Z"/><path class="spark-line__line" d="${d}"/></svg>`;
}

/** Amounts per month as small bars, with the names under them where there is room; the last one is now. */
export function sparkBars(months: { month: number; amount: number }[], tone: 'income' | 'expense'): Html | '' {
    const most = Math.max(0, ...months.map((m) => m.amount));
    if (!most) return '';
    return html`<span class="spark spark--${tone}" aria-hidden="true">${months.map((m, i) =>
        html`<i style="--i:${i};--h:${share(Math.max(0, m.amount) / most)}"><b></b><small>${monthName(m.month, true)}</small></i>`)}</span>`;
}

/** The days of a month as a strip of small cells, darker for more (quarters of the biggest day, like the calendar in the reports). */
export function dayStrip(perDay: Map<string, number>, tone: 'income' | 'expense'): Html | '' {
    const most = Math.max(0, ...perDay.values());
    if (!most) return '';
    return html`<span class="day-strip day-strip--${tone}" aria-hidden="true">${[...perDay].map(([day, n], i) =>
        html`<i data-l="${n > 0 ? Math.ceil(n / most * 4) : 0}"${day > today() && html` class="is-next"`} style="--i:${i}"></i>`)}</span>`;
}

/** The days of this month as small bars: the ones that are over, today, the ones to come. */
export const sparkDays = (): Html => html`<span class="spark spark--days" aria-hidden="true">${Array.from({ length: daysIn() }, (_, i) =>
    html`<i class="${i + 1 < dayOf() ? 'is-over' : i + 1 === dayOf() ? 'is-now' : ''}" style="--i:${i + 1}"></i>`)}</span>`;

/** One bar made of parts, each in its own colour and as wide as its share. */
export function splitBar(parts: { color: string; amount: number }[]): Html | '' {
    const some = parts.filter((p) => p.amount > 0);
    return some.length ? html`<div class="split" aria-hidden="true">${some.map((p) => html`<i class="c-${paletteKey(p.color)}" style="flex-grow:${round(p.amount, 2)}"></i>`)}</div>` : '';
}

/** How many months the money would last, as blocks that fill up one after the other. */
export const monthBlocks = (months: number, of = 6): Html => html`<div class="blocks" aria-hidden="true">${Array.from({ length: of }, (_, i) => {
    const full = Math.max(0, Math.min(1, months - i));
    return html`<i${full > .45 && html` class="is-full"`} style="--i:${i};--h:${share(full, 0)}"><b></b><span>${i + 1}</span></i>`;
})}</div>`;

/** This month as a line up to today, with a mark on every day something is planned. */
export function monthLine(marks: { date: string; income: boolean }[]): Html {
    const place = (day: number): string => share((day - .5) / daysIn(), 2), [first, last] = monthBounds(...yearMonth());
    return html`<div class="month-line" aria-hidden="true" style="--now:${place(dayOf())}"><div class="month-line__track"><i class="month-line__gone"></i>${each(marks, ({ date, income }) =>
        html`<i class="month-line__mark is-${income ? 'income' : 'expense'}" style="left:${place(dayOf(date))}"></i>`)}<i class="month-line__now">${dayOf()}</i></div><div class="month-line__days"><span>${fmtDayMonth(first)}</span><span>${fmtDayMonth(last)}</span></div></div>`;
}

/** A day as a leaf of a calendar: 28 under DES. */
export const dateTile = (day: string, tone: 'income' | 'expense' | 'warning' | 'primary'): Html =>
    html`<span class="date-tile is-${tone}" aria-hidden="true"><small>${monthName(yearMonth(day)[1], true)}</small><b>${dayOf(day)}</b></span>`;

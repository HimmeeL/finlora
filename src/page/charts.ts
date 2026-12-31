/* =============================================================================
   Finlora's charts (Chart.js 4). Loaded only on pages that ask for them (charts: true in appPage()).

   A chart is a <canvas data-chart='{"type": "line" | "bar" | "doughnut", ...}'>, see chart() in
   src/server/visuals.ts; what else each type takes stands at line(), bar() and doughnut() below. When the page
   changes in place (live.ts) and other figures stand there, the chart moves on to them.
   Finote.charts.redraw(): all of them again, in the colours of now.
   ============================================================================= */
import { $, $$ } from './lib/dom';

/** A chart as the page asks for it, in data-chart. */
interface Asked {
    type: 'line' | 'bar' | 'doughnut';
    labels: string[];
    /** line and bar */
    datasets: Series[];
    stacked?: boolean;
    cur?: string;
    titles?: string[];
    notes?: string[];
    fit?: boolean;
    running?: boolean;
    /** doughnut */
    data: number[];
    colors: string[];
}
interface Series { label: string; data: number[]; color: string; fill?: boolean; dashed?: boolean }
type Colors = Record<string, string>;
type Build = (c: Colors, u: number) => Config;
interface Drawn { canvas: HTMLCanvasElement; said: string; build: Build; chart: ChartJs }

// ---- What is used here of Chart.js 4 ----
interface Config { type: string; data: { labels: string[]; datasets: object[] }; options: object; plugins?: object[] }
interface ChartJs {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    chartArea: { top: number; bottom: number; left: number };
    config: { type: string };
    data: { labels: string[]; datasets: { data: number[]; real?: number[] }[] };
    options: object;
    getDatasetMeta(index: number): { data: { x: number; y: number }[] };
    getActiveElements(): { index: number }[];
    update(): void;
    destroy(): void;
}
/** One point (or bar) under the mouse, and what is being painted. */
interface Point { dataset: { label?: string }; parsed: { y: number }; dataIndex: number }
interface Area { chart: { ctx: CanvasRenderingContext2D; chartArea?: { top: number; bottom: number } } }
declare const Chart: {
    new (canvas: HTMLCanvasElement, config: Config): ChartJs;
    defaults: {
        font: { family: string; size: number };
        color: string;
        borderColor: string;
        maintainAspectRatio: boolean;
        animation: false | { duration: number };
        plugins: { legend: { display: boolean }; tooltip: Record<string, string | number | boolean | object> };
    };
};

(function () {
    'use strict';
    if (!window.Chart) return;
    const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const registry: Drawn[] = [];
    /** Layout unit: 1 on phones and laptops, more on big screens (the root text size in app.css). Sizes below are × u. */
    const unit = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;

    function colors(): Colors {
        return {
            text: css('--text'), text2: css('--text-2'), text3: css('--text-3'),
            grid: css('--chart-grid'), rest: css('--chart-rest'), surface: css('--surface'), border: css('--border'),
            primary: css('--primary'), income: css('--income'), expense: css('--expense'), balance: css('--balance'), warning: css('--warning'),
        };
    }

    function applyDefaults() {
        const c = colors(), u = unit();
        Chart.defaults.font.family = "'Plus Jakarta Sans', system-ui, sans-serif";
        Chart.defaults.font.size = 12 * u;
        Chart.defaults.color = c.text3;
        Chart.defaults.borderColor = c.grid;
        Chart.defaults.plugins.legend.display = false;
        Chart.defaults.plugins.tooltip.backgroundColor = c.surface;
        Chart.defaults.plugins.tooltip.titleColor = c.text;
        Chart.defaults.plugins.tooltip.bodyColor = c.text2;
        Chart.defaults.plugins.tooltip.footerColor = c.text3;
        Chart.defaults.plugins.tooltip.footerFont = { weight: 500 };
        Chart.defaults.plugins.tooltip.borderColor = c.border;
        Chart.defaults.plugins.tooltip.borderWidth = 1;
        Chart.defaults.plugins.tooltip.padding = 12 * u;
        Chart.defaults.plugins.tooltip.cornerRadius = 10 * u;
        Chart.defaults.plugins.tooltip.boxPadding = 4 * u;
        Chart.defaults.plugins.tooltip.usePointStyle = true;
        Chart.defaults.maintainAspectRatio = false;
        if (Chart.defaults.animation) Chart.defaults.animation.duration = 500;
    }
    applyDefaults();

    /** Without any amount yet the axis still shows sensible steps (0, 50 rb, 100 rb) instead of 0, 1, 1. */
    const empty = (datasets: Series[]) => (datasets.every((d) => d.data.every((v) => !v)) ? { suggestedMax: 100000 } : {});
    const rpTick = (v: number | string) => window.Finote.rpShort(v).replace(/Rp\s/, '');
    /** Axis and tooltip texts for amounts in another currency (cfg.cur, e.g. "USDC"). */
    const curTick = (cur: string) => (v: number) => window.Finote.money(v, cur).replace(cur, '').replace('US$', '').trim();
    const curLabel = (cur: string) => (ctx: Point) => ' ' + (ctx.dataset.label ? ctx.dataset.label + ': ' : '') + window.Finote.money(ctx.parsed.y, cur);
    const rpLabel = (ctx: Point) => ' ' + (ctx.dataset.label ? ctx.dataset.label + ': ' : '') + window.Finote.rp(ctx.parsed.y);

    /** Vertical gradient: full colour at the top, faded (and lightened) at the bottom. */
    function fade(hex: string, bottom: number, top = 1) {
        const rgba = (a: number) => hex + Math.round(a * 255).toString(16).padStart(2, '0');
        return (ctx: Area) => {
            const area = ctx.chart.chartArea;
            if (!area) return hex;
            const g = ctx.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
            g.addColorStop(0, rgba(top));
            g.addColorStop(1, rgba(bottom));
            return g;
        };
    }

    // Each of these returns what Chart.js needs, for the colours c and the layout unit u of now.
    /** cfg: { labels, datasets: [{label, data, color: 'income'|'expense'|'primary'|hex}] , stacked } */
    function bar(cfg: Asked): Build {
        return (c, u) => ({
            type: 'bar',
            data: {
                labels: cfg.labels,
                datasets: cfg.datasets.map((d) => ({
                    label: d.label, data: d.data,
                    backgroundColor: fade(c[d.color] || d.color, 0.45), borderRadius: 9 * u, borderSkipped: false,
                    maxBarThickness: 24 * u, categoryPercentage: 0.62, barPercentage: 0.9,
                })),
            },
            options: {
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: { grid: { display: false }, border: { display: false }, stacked: !!cfg.stacked, ticks: { maxRotation: 0, autoSkipPadding: 10 * u } },
                    y: { grid: { color: c.grid }, border: { display: false }, ticks: { callback: rpTick, maxTicksLimit: 5 }, beginAtZero: true, stacked: !!cfg.stacked, ...empty(cfg.datasets) },
                },
                plugins: { tooltip: { callbacks: { label: rpLabel } } },
            },
        });
    }

    /** Writes the part under the mouse (or the last one tapped) into the middle of the ring, where its count stands otherwise. */
    const inTheMiddle = {
        id: 'inTheMiddle',
        afterEvent(chart: ChartJs) {
            const wrap = chart.canvas.closest('.donut-wrap'), part = chart.getActiveElements()[0]?.index;
            wrap?.classList.toggle('is-on', part !== undefined);
            if (!wrap || part === undefined) return;
            const all = chart.data.datasets[0].real!, share = all[part] / (all.reduce((a, b) => a + b, 0) || 1) * 100;
            let box = $('.donut-center--part', wrap);
            if (!box) {
                box = document.createElement('div');
                box.className = 'donut-center donut-center--part';
                box.append(document.createElement('div'));
                box.firstElementChild!.append(...['small', 'strong', 'small'].map((tag) => document.createElement(tag)));
                wrap.append(box);
            }
            [chart.data.labels[part], window.Finote.rpShort(all[part]), share.toFixed(1).replace('.', ',') + '%'].forEach((text, i) => { box.firstElementChild!.children[i].textContent = text; });
        },
    };

    /** cfg: { labels, data, colors } */
    function doughnut(cfg: Asked): Build {
        const parts = cfg.data.filter((n) => n > 0).length > 1;   // (one alone is a whole ring)
        const least = cfg.data.reduce((a, b) => a + b, 0) * 0.016, data = cfg.data.map((n) => (n > 0 ? Math.max(n, least) : 0));   // (a tiny one would be a hairline)
        return (c, u) => ({
            type: 'doughnut',
            plugins: [inTheMiddle],
            data: { labels: cfg.labels, datasets: [{ data, real: cfg.data, backgroundColor: cfg.colors.map((k) => c[k as keyof Colors] ?? k), hoverBackgroundColor: cfg.colors.map((k) => c[k as keyof Colors] ?? k), borderWidth: 0, spacing: parts ? 4 * u : 0, borderRadius: parts ? 8 * u : 0, hoverOffset: parts ? 6 * u : 0 }] },
            options: {
                cutout: '72%',
                layout: { padding: parts ? 4 * u : 0 },   // (room for the part under the mouse, which comes out a little)
                plugins: { tooltip: { enabled: false } },
            },
        });
    }

    /** Axis limits for a line that moves around a big number: near its lowest value instead of at zero, but
        never so tight that a small change looks like a big one. */
    function fitted(values: number[]) {
        const lo = Math.min(...values), hi = Math.max(...values);
        const span = Math.max(hi - lo, Math.max(Math.abs(lo), Math.abs(hi)) * 0.25) || 1;
        const room = (span - (hi - lo)) / 2 + span * 0.2;
        return { suggestedMin: lo >= 0 ? Math.max(0, lo - room) : lo - room, suggestedMax: hi <= 0 ? Math.min(0, hi + room) : hi + room };
    }

    /** Where the newest value is: the days to come have none. */
    const newest = (values: (number | null)[]) => { let at = values.length - 1; while (at > 0 && values[at] === null) at--; return at; };

    /** Writes the newest value beside the last point: under it when the line comes from above, else over it. */
    const endLabel = {
        id: 'endLabel',
        afterDatasetsDraw(chart: ChartJs) {
            const { ctx, chartArea: area } = chart, points = chart.getDatasetMeta(0).data, c = colors(), u = unit(), at = newest(chart.data.datasets[0].data);
            const last = points[at], before = points[at - 1];
            if (!last) return;
            const under = before && before.y < last.y - 1 && last.y + 28 * u < area.bottom;
            const text = window.Finote.rpShort(chart.data.datasets[0].data[at]);
            ctx.save();
            ctx.font = '800 ' + 13 * u + 'px ' + Chart.defaults.font.family;
            ctx.textAlign = 'right';
            ctx.textBaseline = under ? 'top' : 'bottom';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 4 * u;
            ctx.strokeStyle = c.surface;
            ctx.fillStyle = c.text;
            const y = last.y + (under ? 10 : -10) * u, x = Math.max(last.x + 5 * u, area.left + ctx.measureText(text).width + 2 * u);   // (the first days of a month are close to the axis)
            ctx.strokeText(text, x, y);
            ctx.fillText(text, x, y);
            ctx.restore();
        },
    };

    /** cfg: { labels, datasets: [{label, data, color, fill, dashed}], cur, titles, notes, fit }
        titles, notes: the tooltip's title and extra line for each point.
        fit: for one total over time: axis around the values (fitted), the last point marked with its value.
        running: a total that grows from nothing through the days of a month. The line begins at zero, before the first day (or the 1st
        would be a point without a line), and its newest point is marked with its value. */
    function line(cfg: Asked): Build {
        const foreign = cfg.cur && cfg.cur !== 'IDR', marked = cfg.fit || cfg.running, first = cfg.running ? 1 : 0;   // first: where the first label is
        return (c, u) => ({
            type: 'line',
            plugins: marked ? [endLabel] : [],
            data: {
                labels: first ? ['', ...cfg.labels] : cfg.labels,
                datasets: cfg.datasets.map((d, i) => {
                    const col = c[d.color] || d.color, data = first ? [0, ...d.data] : d.data, at = newest(data);
                    return {
                        label: d.label, data, borderColor: col, borderWidth: 2.5 * u, cubicInterpolationMode: 'monotone',   // (so that a running total never seems to go down)
                        pointRadius: 0, pointHoverRadius: (ctx: Point) => (ctx.dataIndex < first ? 0 : 5 * u), pointBackgroundColor: col, spanGaps: true,
                        borderDash: d.dashed ? [6 * u, 6 * u] : [],
                        fill: d.fill ? 'origin' : false, backgroundColor: d.fill ? fade(col, 0, 0.35) : col,
                        ...(marked && !i ? {
                            clip: false,
                            pointRadius: (ctx: Point) => (ctx.dataIndex === at ? 5 * u : 0), pointBorderColor: c.surface, pointBorderWidth: 2 * u,
                        } : {}),
                    };
                }),
            },
            options: {
                interaction: { mode: 'index', intersect: false },
                layout: marked ? { padding: { right: 8 * u, top: (first ? 22 : 4) * u } } : {},   // (room for the value over a point at the very top)
                scales: {
                    // flat labels; a phone shows fewer of them instead of tilting them
                    x: { grid: { display: false }, border: { display: false }, ticks: first ? { autoSkip: false, maxRotation: 0, callback: (_: unknown, i: number) => (i === 1 || i && !(i % 5) ? cfg.labels[i - 1] : '') }
                        : { maxTicksLimit: matchMedia('(max-width: 45em)').matches ? 5 : 8, maxRotation: 0, autoSkipPadding: 14 * u } },
                    y: { grid: { color: c.grid }, border: { display: false }, ticks: { callback: foreign ? curTick(cfg.cur!) : rpTick, maxTicksLimit: 5 },
                        ...(cfg.fit ? fitted(cfg.datasets[0].data) : { beginAtZero: true }) },
                },
                plugins: { tooltip: { filter: (item: Point) => item.dataIndex >= first, callbacks: {
                    label: foreign ? curLabel(cfg.cur!) : rpLabel,
                    ...(cfg.titles ? { title: (items: Point[]) => (items.length ? cfg.titles![items[0].dataIndex - first] : '') } : {}),
                    ...(cfg.notes ? { footer: (items: Point[]) => cfg.notes![items[0].dataIndex] } : {}),
                } } },
            },
        });
    }

    /** Draws what stands in the page now: new charts, those with other figures (they move there), and none for a canvas that is gone. */
    function sync() {
        registry.filter((r) => !r.canvas.isConnected).forEach((r) => { r.chart.destroy(); registry.splice(registry.indexOf(r), 1); });
        $$('canvas[data-chart]').forEach((canvas) => {
            const said = canvas.dataset.chart!;
            let r = registry.find((x) => x.canvas === canvas);
            if (r?.said === said) return;
            const cfg: Asked = JSON.parse(said), build = { bar, line, doughnut }[cfg.type](cfg), next = build(colors(), unit());
            const had = r?.chart;
            if (!r) registry.push(r = { canvas } as Drawn);
            Object.assign(r, { said, build });
            if (had && had.config.type === next.type && had.data.datasets.length === next.data.datasets.length) {
                had.data.labels = next.data.labels;
                next.data.datasets.forEach((d, i) => Object.assign(had.data.datasets[i], d));
                had.options = next.options;
                had.update();
            } else {
                had?.destroy();
                r.chart = new Chart(canvas, next);
            }
        });
    }

    /** Every chart again with the colours and the text size of now, all at once (without growing in). */
    function redraw() {
        drawnAt = unit();
        applyDefaults();
        const { animation } = Chart.defaults;
        Chart.defaults.animation = false;
        registry.forEach((r) => { r.chart.destroy(); r.chart = new Chart(r.canvas, r.build(colors(), drawnAt)); });
        Chart.defaults.animation = animation;
    }

    // The window moved to another monitor or was resized across sizes: draw again with the new text size.
    let drawnAt = unit(), waiting = 0;
    window.addEventListener('resize', () => {
        clearTimeout(waiting);
        waiting = setTimeout(() => { if (Math.abs(unit() - drawnAt) >= 0.01) redraw(); }, 200);
    });

    sync();
    document.addEventListener('page:renewed', (e) => { sync(); if (e.detail.theme) redraw(); });
    window.Finote.charts = { redraw };
})();

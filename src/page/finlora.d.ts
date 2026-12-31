/* What the scripts of a page share with each other, and what a page of Finlora has for them. Types only: nothing of this
   file reaches a browser. */

type FindOne = import('./lib/dom').FindOne;
type FindAll = import('./lib/dom').FindAll;

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
/** A message at the top of the page. The server says them in this form too (flash() in src/server/forms.ts). */
interface Said { type: string; message: string }
/** A button in such a message, or in a line at the top of a form. */
interface Act { label: string; run: () => void }
/** A question before something is done: the data- attributes of a form or button (confirm: the question itself). */
interface Ask { confirm?: string; confirmLabel?: string; confirmTone?: string; confirmTitle?: string }
/** How a dialog was closed: Cancel or X, or a tap next to it, Esc and "back". '': by a script. */
type How = 'cancel' | 'away' | '';
/** The page as the server sent it, and the nodes of it that are on the screen. */
interface Sent { body: HTMLElement; nodes: Node[] }
/** What goes into the fields of a form, by their names. */
type Filling = Record<string, string | number | boolean | (string | number)[] | null>;
type Texts = Record<string, string | number>;

/** window.Finote (the app's first name, kept for the scripts). app.ts makes it; what stands under "later" the others add. */
interface FinoteTools {
    toast(type: string, message: string, stay?: boolean, act?: Act): () => void;
    rp(n: number | string): string;
    rpShort(n: number | string): string;
    money(n: number, cur: string): string;
    figure(el: HTMLElement, text: string): void;
    parseRp(text: string | null | undefined): number;
    openModal(modal: HTMLElement | null, trigger?: HTMLElement | null): void;
    closeModal(modal: HTMLElement | null, how?: How): void;
    fillForm(root: HTMLElement, data: Filling): void;
    csrf(): string;
    t(text: string, vars?: Texts): string;
    $: FindOne;
    $$: FindAll;
    openFromAddress(): void;
    busy(button: HTMLButtonElement, on: boolean): void;
    confirmFirst(ask: Ask, yes: () => void): void;
    wake(): Promise<boolean>;
    quiet(): boolean;
    asApp(): boolean;
    loadingLine(on: boolean): void;
    heard(yes: boolean): void;
    forgetAhead(): void;
    onBack(el: HTMLElement, close: () => void): void;
    offBack(el: HTMLElement): void;
    keep(key: string, value: string): void;
    CALM: boolean;
    BEAT: number;
    play(a: Animation): void;
    move(el: Element, seconds: number, at: (part: number) => Keyframe, ahead: number, calm?: boolean, places?: number): Animation;
    MOVES: Record<string, (el: HTMLElement) => Animation[]>;
    sent: Sent | null;
    every(root: Node): Node[];
    flashes(page: Document): Said[];
    still(): void;
    /** This page's own forms: on their way now, and how many went. */
    own: { on: number; n: number };

    // ---- later ----
    /** forms.ts */
    save?(form: HTMLFormElement, button: HTMLButtonElement | null): Promise<void>;
    leave?(to: string, say?: Said[]): void;
    typedOnPage?(): boolean;
    /** live.ts */
    renew?(address: string, aside?: boolean, say?: Said[]): Promise<number>;
    /** pick.ts */
    picking?(): boolean;
    /** charts.ts */
    charts?: { redraw(): void };
}

/** The browser's own "Install?" question. */
interface InstallQuestion extends Event { prompt(): Promise<unknown> }
interface Navigator {
    /** Asks that question at once. Only in Chrome and Edge on a computer, since version 158. */
    install?(): Promise<unknown>;
}

interface Window {
    Finote: FinoteTools;
    /** coin.ts: the coin of the landing page, once it can be drawn; null where it can't be. */
    FinloraCoin(canvas: HTMLCanvasElement): Promise<DrawCoin | null>;
    /** show.ts: what the app does by itself in the landing page's window (assets/show/*.js). */
    finloraShow(list: Scene[]): void;
    /** landing.ts: all of it runs (the page asks for it: src/server/pages/landing.ts) */
    FinloraLanding?: true;
    /** Chart.js, on the pages with charts */
    Chart?: unknown;
}
/** A step of the app's own show on the front page: after so many milliseconds, what, and with what (see show.ts). */
type Step = [ms: number, what: string, ...more: (string | number | boolean | null)[]];
interface Scene {
    name: string;
    ms: number;
    still: boolean;
    best: number;
    n: [root: number, body: number];
    root: Record<string, string>;
    body: Record<string, string>;
    /** the page itself, or the number of the scene that has the same one */
    html: string | number;
    steps: Step[];
}
/** Angles in radians; false when the graphics chip took the canvas away. */
type DrawCoin = (spin: number, tilt?: number, roll?: number, zoom?: number) => boolean;

interface DocumentEventMap {
    'page:renewed': CustomEvent<{ changed: Element[]; theme: boolean }>;
    /** detail: true when nobody has touched the page for a while (app.ts), false with the next touch */
    'page:rest': CustomEvent<boolean>;
    'modal:open': CustomEvent<{ trigger?: HTMLElement | null }>;
    'modal:close': CustomEvent<{ how: How }>;
}
interface HTMLElementEventMap {
    'modal:open': CustomEvent<{ trigger?: HTMLElement | null }>;
    'modal:close': CustomEvent<{ how: How }>;
}
interface WindowEventMap {
    beforeinstallprompt: InstallQuestion;
    'finote-in-browser': Event;
}

// closest() and the others know from the selector what they find, like $() in lib/dom.ts
interface Element { closest<S extends string>(selectors: S): import('./lib/dom').Found<S> | null }
interface ParentNode {
    querySelector<S extends string>(selectors: S): import('./lib/dom').Found<S> | null;
    querySelectorAll<S extends string>(selectors: S): NodeListOf<import('./lib/dom').Found<S>>;
}

// ---- What browsers can do that TypeScript doesn't know yet ----
interface Navigator {
    /** iPhone: opened from its own icon */
    readonly standalone?: boolean;
    readonly connection?: { readonly saveData?: boolean };
}
interface Performance { getEntriesByType(type: 'navigation'): (PerformanceNavigationTiming & { readonly deliveryType?: string })[] }
declare class CloseWatcher extends EventTarget {
    onclose: (() => void) | null;
    destroy(): void;
}

/* The parts of Electron that main.ts uses. Electron's own description comes only with its npm package, which would
   fetch the whole engine; build.ps1 gets that from Electron's releases already. More of it is needed? Add it here,
   from https://www.electronjs.org/docs/latest/api. */
declare module 'electron' {
    export interface Rectangle { x: number; y: number; width: number; height: number }
    export interface AppEvent { preventDefault(): void; readonly url: string; readonly isMainFrame: boolean }

    export interface MenuItem {
        role?: 'reload' | 'zoomIn' | 'zoomOut' | 'resetZoom' | 'togglefullscreen' | 'close' | 'cut' | 'copy' | 'paste' | 'selectAll';
        type?: 'separator';
        label?: string;
        accelerator?: string;
        submenu?: MenuItem[];
        click?: () => void;
    }
    export class Menu {
        static buildFromTemplate(items: MenuItem[]): Menu;
        static setApplicationMenu(menu: Menu | null): void;
        popup(options: { window: BrowserWindow }): void;
    }

    export interface WebContents {
        readonly navigationHistory: { clear(): void; canGoToOffset(n: number): boolean; goToOffset(n: number): void };
        getURL(): string;
        loadURL(url: string): Promise<void>;
        reload(): void;
        executeJavaScript(code: string): Promise<unknown>;
        setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' | 'allow' }): void;
        on(event: 'will-navigate' | 'will-redirect', listener: (e: AppEvent) => void): this;
        on(event: 'did-fail-load', listener: (e: AppEvent, code: number, text: string, url: string, isMainFrame: boolean) => void): this;
        on(event: 'did-navigate', listener: (e: AppEvent, url: string) => void): this;
        on(event: 'did-finish-load', listener: () => void): this;
        on(event: 'did-change-theme-color', listener: (e: AppEvent, color: string | null) => void): this;
        on(event: 'render-process-gone', listener: (e: AppEvent, details: { reason: string }) => void): this;
        on(event: 'context-menu', listener: (e: AppEvent, params: { isEditable: boolean; selectionText: string }) => void): this;
    }

    export interface WindowOptions extends Partial<Rectangle> {
        minWidth?: number;
        minHeight?: number;
        show?: boolean;
        title?: string;
        backgroundColor?: string;
        webPreferences?: { sandbox?: boolean; contextIsolation?: boolean; nodeIntegration?: boolean; spellcheck?: boolean; devTools?: boolean };
    }
    export class BrowserWindow {
        constructor(options: WindowOptions);
        readonly webContents: WebContents;
        loadFile(file: string, options?: { query?: Record<string, string> }): Promise<void>;
        loadURL(url: string): Promise<void>;
        setMenuBarVisibility(visible: boolean): void;
        setAccentColor(color: string): void;
        setBackgroundColor(color: string): void;
        setAlwaysOnTop(on: boolean): void;
        isMinimized(): boolean;
        isMaximized(): boolean;
        getNormalBounds(): Rectangle;
        maximize(): void;
        restore(): void;
        show(): void;
        focus(): void;
        once(event: 'ready-to-show', listener: () => void): this;
        on(event: 'resize' | 'move' | 'maximize' | 'unmaximize' | 'close' | 'session-end', listener: () => void): this;
        on(event: 'app-command', listener: (e: AppEvent, command: string) => void): this;
    }

    export interface Session {
        fetch(url: string, init?: RequestInit): Promise<Response>;
        setPermissionRequestHandler(handler: (contents: WebContents, permission: string, done: (granted: boolean) => void) => void): void;
        setPermissionCheckHandler(handler: (contents: WebContents | null, permission: string) => boolean): void;
    }
    export const session: { readonly defaultSession: Session };
    export const nativeTheme: { themeSource: 'light' | 'dark' | 'system' };
    export const screen: { getDisplayMatching(rect: Rectangle): { workArea: Rectangle }; getPrimaryDisplay(): { workArea: Rectangle } };
    export const shell: {
        openExternal(url: string): Promise<void>;
        writeShortcutLink(file: string, how: 'create' | 'update' | 'replace', link: { target: string; description?: string; appUserModelId?: string }): boolean;
    };
    export const app: {
        userAgentFallback: string;
        readonly commandLine: { removeSwitch(name: string): void };
        setAppUserModelId(id: string): void;
        enableSandbox(): void;
        getVersion(): string;
        getLocale(): string;
        getPath(name: 'userData' | 'appData' | 'desktop'): string;
        setPath(name: 'userData', folder: string): void;
        whenReady(): Promise<void>;
        requestSingleInstanceLock(): boolean;
        quit(): void;
        exit(): void;
        on(event: 'second-instance', listener: (e: AppEvent, argv: string[]) => void): void;
        on(event: 'window-all-closed' | 'quit', listener: () => void): void;
    };
}

declare namespace NodeJS {
    interface Process { readonly windowsStore?: boolean }   // Electron: true for what Windows installed from the Store
}

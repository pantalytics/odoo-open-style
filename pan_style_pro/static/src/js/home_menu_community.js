/** @odoo-module **/

import { Component, useState, useRef, onMounted, onWillUnmount } from "@odoo/owl";
import { useBus, useService } from "@web/core/utils/hooks";
import { useHotkey } from "@web/core/hotkeys/hotkey_hook";
import { useSortable } from "@web/core/utils/sortable_owl";
import { localization } from "@web/core/l10n/localization";
import { user } from "@web/core/user";

// The size of the menu on an app, to keep it inside the window.
const CONTEXT_MENU_WIDTH = 180;
const CONTEXT_MENU_HEIGHT = 48;

/**
 * What an app is remembered by (order, hidden): its xmlid. A menu an
 * administrator made by hand has none, and several of those must not count as
 * one app.
 */
export function appKey(app) {
    return app.xmlid || `menu-${app.id}`;
}

export class HomeMenuCommunity extends Component {
    static template = "pan_style_pro.HomeMenuCommunity";
    static props = {
        apps: { type: Array },
    };

    setup() {
        this.appKey = appKey;
        this.menus = useService("menu");
        this.command = useService("command");
        this.homeMenu = useService("home_menu");
        this.inputRef = useRef("input");
        this.appsRef = useRef("root");

        // Make apps reactive so drag reorder triggers re-render
        // Apply saved order from homemenu_config if available
        this._apps = useState(this._applyInitialOrder(this.props.apps));

        // Odoo draws from the menus it kept in the browser and fetches them
        // again behind that: a new app or a changed right shows when they are in.
        useBus(this.env.bus, "MENUS:APP-CHANGED", () => {
            this._apps.splice(0, this._apps.length, ...this._applyInitialOrder(this.menus.getApps()));
        });

        // Drag-and-drop reordering (same as Enterprise)
        useSortable({
            enable: () => true,
            ref: this.appsRef,
            elements: ".o_draggable",
            cursor: "move",
            delay: 500,
            tolerance: 10,
            onWillStartDrag: (params) => {
                params.addClass(params.element.children[0], "o_dragged_app");
            },
            onDrop: (params) => this._sortAppDrop(params),
        });

        this.state = useState({
            focusedIndex: null,
            showHiddenApps: false,
            contextMenu: { visible: false, x: 0, y: 0, app: null },
            hiddenXmlids: this._readHiddenXmlids(),
        });

        // Hotkeys, only while the keyboard is on the app grid. Tab is the
        // browser's own: apps, hidden apps and the navbar stay in reach, and
        // Enter on a button of the navbar presses that button.
        useHotkey("Escape", () => {
            if (this.state.contextMenu.visible) {
                this._closeContextMenu();
            } else {
                this.homeMenu.toggle(false);
            }
        });
        const onGrid = (target) =>
            target === document.body || target === this.inputRef.el || !!target?.closest?.(".pan-home-app");
        for (const [key, dir] of [
            ["ArrowDown", "down"],
            ["ArrowUp", "up"],
            ["ArrowLeft", localization.direction === "rtl" ? "right" : "left"],
            ["ArrowRight", localization.direction === "rtl" ? "left" : "right"],
        ]) {
            useHotkey(key, () => this._navigate(dir), { allowRepeat: true, isAvailable: onGrid });
        }
        useHotkey("Enter", () => this._selectFocused(), {
            isAvailable: (target) => onGrid(target) && this.state.focusedIndex !== null,
        });

        onMounted(() => {
            // Sync service state — we're visible
            this.homeMenu._setHasHomeMenu(true);
            if (this.inputRef.el) {
                this.inputRef.el.focus({ preventScroll: true });
            }
        });

        onWillUnmount(() => {
            this._closeContextMenu();
            // Sync service state — we're being replaced by an app action
            this.homeMenu._setHasHomeMenu(false);
        });
    }

    get maxColumns() {
        const w = window.innerWidth;
        if (w < 576) return 3;
        if (w < 768) return 4;
        return 6;
    }

    _navigate(dir) {
        const apps = this.visibleApps;
        const last = apps.length - 1;
        if (last < 0) return;

        let idx = this.state.focusedIndex;
        if (idx === null) {
            this.state.focusedIndex = 0;
            return;
        }

        const cols = this.maxColumns;
        switch (dir) {
            case "right":
                idx = idx >= last ? 0 : idx + 1;
                break;
            case "left":
                idx = idx <= 0 ? last : idx - 1;
                break;
            case "down":
                idx = idx + cols > last ? idx % cols : idx + cols;
                break;
            case "up":
                idx =
                    idx - cols < 0
                        ? Math.min(
                              last,
                              idx +
                                  (Math.ceil(apps.length / cols) - 1) * cols
                          )
                        : idx - cols;
                break;
        }
        this.state.focusedIndex = Math.min(idx, last);
        const el = this.appsRef.el?.children[this.state.focusedIndex];
        el?.scrollIntoView({ block: "nearest" });
        if (document.activeElement?.closest(".pan-home-app")) {
            // Tab had put the browser's focus on an app: take it along.
            el?.querySelector(".pan-home-app")?.focus();
        }
    }

    /** Typing anywhere on the grid searches, also after Tab moved to an app. */
    onAppKeydown(ev) {
        if (ev.key.length === 1 && ev.key !== " " && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
            this.inputRef.el?.focus({ preventScroll: true });
        }
    }

    _selectFocused() {
        const app = this.visibleApps[this.state.focusedIndex];
        if (app) this._openApp(app);
    }

    _openApp(app) {
        this.menus.selectMenu(app);
    }

    _onInputSearch(ev) {
        if (ev.isComposing || !this.inputRef.el.value) {
            // Half a character (Chinese, Japanese, an accent): the palette
            // takes the focus and would cut it off. compositionend follows;
            // Safari sends one more input after it, when the field is empty.
            return;
        }
        const searchValue = `/${this.inputRef.el.value.trim()}`;
        this.command.openMainPalette({ searchValue }, () => {
            if (this.inputRef.el) {
                this.inputRef.el.value = "";
                this.inputRef.el.focus();
            }
        });
    }

    getMenuItemHref(app) {
        return `/odoo/${app.actionPath || "action-" + app.actionID}`;
    }

    // ─── App ordering ─────────────────────────────────────────────────────

    _applyInitialOrder(apps) {
        const raw = user.settings?.homemenu_config;
        if (!raw) return [...apps];
        let savedOrder;
        try {
            savedOrder = typeof raw === "string" ? JSON.parse(raw) : raw;
        } catch {
            return [...apps];
        }
        if (!Array.isArray(savedOrder) || !savedOrder.length) return [...apps];

        const appsByXmlid = Object.fromEntries(apps.map((a) => [appKey(a), a]));
        const ordered = savedOrder.map((id) => appsByXmlid[id]).filter(Boolean);
        // Append any apps not in saved order (newly installed)
        const seen = new Set(savedOrder);
        for (const app of apps) {
            if (!seen.has(appKey(app))) ordered.push(app);
        }
        return ordered;
    }

    // ─── Drag and drop ────────────────────────────────────────────────────

    _sortAppDrop({ element, previous }) {
        const order = this._apps.map(appKey);
        const elementId = element.children[0].dataset.appKey;
        const elementIndex = order.indexOf(elementId);
        // Remove dragged element from order
        order.splice(elementIndex, 1);
        if (previous) {
            const prevIndex = order.indexOf(previous.children[0].dataset.appKey);
            order.splice(prevIndex + 1, 0, elementId);
        } else {
            order.splice(0, 0, elementId);
        }
        // Reorder the reactive apps array in place
        const appsByXmlid = Object.fromEntries(this._apps.map((a) => [appKey(a), a]));
        this._apps.splice(0, this._apps.length, ...order.map((id) => appsByXmlid[id]).filter(Boolean));
        // Persist to user settings
        user.setUserSettings("homemenu_config", JSON.stringify(order));
    }

    // ─── Hidden apps ────────────────────────────────────────────────────

    _readHiddenXmlids() {
        let hidden = user.settings?.hidden_apps;
        if (typeof hidden === "string") {
            try { hidden = JSON.parse(hidden); } catch { return []; }
        }
        // Anything else than a list ("null", an object) hides nothing.
        return Array.isArray(hidden) ? hidden : [];
    }

    get visibleApps() {
        return this._apps.filter((app) => !this.state.hiddenXmlids.includes(appKey(app)));
    }

    get hiddenApps() {
        return this._apps.filter((app) => this.state.hiddenXmlids.includes(appKey(app)));
    }

    async hideApp(app) {
        if (!app) return;
        this._closeContextMenu();
        if (!this.state.hiddenXmlids.includes(appKey(app))) {
            this.state.hiddenXmlids.push(appKey(app));
            await user.setUserSettings("hidden_apps", JSON.stringify(this.state.hiddenXmlids));
        }
    }

    async showApp(app) {
        const idx = this.state.hiddenXmlids.indexOf(appKey(app));
        if (idx !== -1) {
            this.state.hiddenXmlids.splice(idx, 1);
            await user.setUserSettings("hidden_apps", JSON.stringify(this.state.hiddenXmlids));
        }
    }

    toggleHiddenApps() {
        this.state.showHiddenApps = !this.state.showHiddenApps;
    }

    onAppContextMenu(app, ev) {
        ev.preventDefault();
        this._closeContextMenu();
        // Keep the menu inside the window; from the keyboard (menu key) it
        // opens on the app itself.
        const rect = ev.currentTarget.getBoundingClientRect();
        const x = ev.clientX || rect.left + rect.width / 2;
        const y = ev.clientY || rect.top + rect.height / 2;
        this.state.contextMenu = {
            visible: true,
            x: Math.max(0, Math.min(x, window.innerWidth - CONTEXT_MENU_WIDTH)),
            y: Math.max(0, Math.min(y, window.innerHeight - CONTEXT_MENU_HEIGHT)),
            app,
        };
        // pointerdown closes: it fires before click, so the menu's own button works.
        this._closeOnPointerDown = (e) => {
            if (!e.target.closest?.(".pan-context-menu")) {
                this._closeContextMenu();
            }
        };
        document.addEventListener("pointerdown", this._closeOnPointerDown, true);
    }

    _closeContextMenu() {
        document.removeEventListener("pointerdown", this._closeOnPointerDown, true);
        this._closeOnPointerDown = null;
        this.state.contextMenu = { visible: false, x: 0, y: 0, app: null };
    }
}

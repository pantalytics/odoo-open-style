/** @odoo-module **/

import { HomeMenu } from "@web_enterprise/webclient/home_menu/home_menu";
import { patch } from "@web/core/utils/patch";
import { user } from "@web/core/user";

// What an app is hidden by: its xmlid, or its id for a menu made by hand,
// which has none (as appKey in pan_style_pro's home_menu_community.js).
const appKey = (app) => app.xmlid || `menu-${app.id}`;

patch(HomeMenu.prototype, {
    setup() {
        super.setup();
        this.state.showHiddenApps = false;
        this.state.contextMenu = { visible: false, x: 0, y: 0, app: null };
        this.state.hiddenXmlids = this._parseHiddenXmlids();
    },

    _parseHiddenXmlids() {
        let hidden = user.settings?.hidden_apps;
        if (typeof hidden === "string") {
            try { hidden = JSON.parse(hidden); } catch { return []; }
        }
        // Anything else than a list ("null", an object) hides nothing.
        return Array.isArray(hidden) ? hidden : [];
    },

    _isAppHidden(app) {
        return this.state.hiddenXmlids.includes(appKey(app));
    },

    get displayedApps() {
        return this.props.apps.filter((app) => !this._isAppHidden(app));
    },

    get hiddenApps() {
        return this.props.apps.filter((app) => this._isAppHidden(app));
    },

    async hideApp(app) {
        if (!app) return;
        if (!this.state.hiddenXmlids.includes(appKey(app))) {
            this.state.hiddenXmlids.push(appKey(app));
            await user.setUserSettings("hidden_apps", JSON.stringify(this.state.hiddenXmlids));
        }
        this._closeContextMenu();
    },

    async showApp(app) {
        if (!app) return;
        const idx = this.state.hiddenXmlids.indexOf(appKey(app));
        if (idx !== -1) {
            this.state.hiddenXmlids.splice(idx, 1);
            await user.setUserSettings("hidden_apps", JSON.stringify(this.state.hiddenXmlids));
        }
        this._closeContextMenu();
    },

    toggleHiddenApps() {
        this.state.showHiddenApps = !this.state.showHiddenApps;
    },

    onAppContextMenu(app, ev) {
        ev.preventDefault();
        this.state.contextMenu = {
            visible: true,
            x: ev.clientX,
            y: ev.clientY,
            app,
        };
        const close = (e) => {
            if (e.target.closest && e.target.closest(".pan-context-menu")) return;
            this._closeContextMenu();
            document.removeEventListener("mousedown", close, true);
        };
        setTimeout(() => {
            document.addEventListener("mousedown", close, true);
        }, 0);
    },

    _closeContextMenu() {
        this.state.contextMenu = { visible: false, x: 0, y: 0, app: null };
    },

    _onSearchBarClick() {
        this.command.openMainPalette({ searchValue: "/" });
    },
});

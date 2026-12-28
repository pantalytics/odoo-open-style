/** @odoo-module **/

import { Component, xml } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { HomeMenuCommunity } from "./home_menu_community";
import { Mutex } from "@web/core/utils/concurrency";
import { NavBar } from "@web/webclient/navbar/navbar";
import { WebClient } from "@web/webclient/webclient";
import { patch } from "@web/core/utils/patch";

// Community-only home menu — removed from bundle by pan_style_pro_enterprise
{
    // Register the HomeMenu as an action component (type "menu")
    class HomeMenuAction extends Component {
        static template = xml`<HomeMenuCommunity apps="props.apps" />`;
        static components = { HomeMenuCommunity };
        static props = ["*"];

        setup() {
            const menuService = this.env.services.menu;
            this.props.apps = menuService.getApps();
        }
    }

    registry.category("actions").add("menu", HomeMenuAction);

    // Home menu service — manages toggle state
    const homeMenuService = {
        dependencies: ["action"],
        start(env) {
            let hasHomeMenu = false;
            const mutex = new Mutex();

            function toggle(show) {
                return mutex.exec(() => _toggle(show));
            }

            async function _toggle(show) {
                show = show === undefined ? !hasHomeMenu : Boolean(show);
                if (show === hasHomeMenu) return;

                if (show) {
                    await env.services.action.doAction("menu");
                } else {
                    try {
                        await env.services.action.restore();
                    } catch {
                        // Nothing to go back to (the first screen after login):
                        // the home menu stays, and so does its state.
                        return;
                    }
                }
                hasHomeMenu = show;
                document.body.classList.toggle(
                    "o_home_menu_background",
                    hasHomeMenu
                );
                env.bus.trigger("HOME-MENU:TOGGLED");
            }

            return {
                get hasHomeMenu() {
                    return hasHomeMenu;
                },
                toggle,
                // Called by HomeMenuCommunity on unmount to sync state
                _setHasHomeMenu(val) {
                    hasHomeMenu = val;
                    document.body.classList.toggle("o_home_menu_background", val);
                },
            };
        },
    };

    registry.category("services").add("home_menu", homeMenuService);

    // Patch WebClient to show home menu as default (like Enterprise)
    patch(WebClient.prototype, {
        _loadDefaultApp() {
            return this.env.services["home_menu"].toggle(true);
        },
    });

    // On a phone the side menu is the only way out of an app
    patch(NavBar.prototype, {
        onAllAppsBtnClick() {
            this._closeAppMenuSidebar();
            return this.env.services["home_menu"].toggle(true);
        },
        // On the home menu there is no app whose menu it can show: the list of apps
        _openAppMenuSidebar() {
            super._openAppMenuSidebar(...arguments);
            this.state.isAllAppsMenuOpened =
                this.state.isAppMenuSidebarOpened && this.env.services["home_menu"].hasHomeMenu;
        },
    });
}

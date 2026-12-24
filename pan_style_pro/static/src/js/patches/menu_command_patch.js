/** @odoo-module **/

import { registry } from "@web/core/registry";
import { patch } from "@web/core/utils/patch";
import "@web/webclient/menus/menu_providers";

const ADDRESS = /^data:image\/png;base64,(\/\w+\/static\/.+\..+)$/;

/**
 * The search takes every app icon for base64 and puts a prefix before it. Ours
 * are an address (see ir_ui_menu.py), and so is Odoo's placeholder for an app
 * without an icon: that prefix breaks both.
 */
patch(registry.category("command_provider").get("menu"), {
    async provide() {
        const commands = await super.provide(...arguments);
        for (const { props } of commands) {
            const address = props?.webIconData?.match(ADDRESS)?.[1];
            if (address) {
                props.webIconData = address;
            }
        }
        return commands;
    },
});

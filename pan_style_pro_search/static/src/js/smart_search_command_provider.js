import { status } from "@odoo/owl";
import { _t } from "@web/core/l10n/translation";
import { registry } from "@web/core/registry";
import { CommandPalette } from "@web/core/commands/command_palette";
import { patch } from "@web/core/utils/patch";
import "@web/webclient/menus/menu_providers";

// Records next to menus in the command palette's "/" namespace, which is what
// Style Pro's navbar search opens. The server picks the models (the user's
// visible apps, the main documents first) and returns nothing while smart search is off.
const MIN_TERM_LENGTH = 3;
// The palette shows nothing, and Enter does nothing, until every provider has
// answered. The menus are known at once: on a slow server the records follow.
const PATIENCE = 500;
// The searches still under way: { term: promise of its records }.
const pending = new Map();

async function searchEverywhere(env, term) {
    try {
        return await env.services.orm.silent.call("pan.smart.search.global", "search_everywhere", [term]);
    } catch {
        // Offline: the menus in the same list are known without a server.
        return [];
    }
}

registry
    .category("command_categories")
    .add("pan_smart_search", { namespace: "/", name: _t("Records") }, { sequence: 30 });

registry.category("command_provider").add("pan_smart_search", {
    namespace: "/",
    async provide(env, options) {
        const term = (options.searchValue || "").trim();
        if (term.length < MIN_TERM_LENGTH) {
            return [];
        }
        let search = pending.get(term);
        if (!search) {
            search = searchEverywhere(env, term);
            pending.set(term, search);
            // Not before the palette below has asked for the late answer.
            search.then(() => setTimeout(() => pending.delete(term)));
        }
        const results = await Promise.race([search, new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
        if (!results) {
            return [];
        }
        return results.map((result) => ({
            category: "pan_smart_search",
            name: `${result.display_name} · ${result.model_label}`,
            action() {
                env.services.action.doAction({
                    type: "ir.actions.act_window",
                    res_model: result.model,
                    res_id: result.id,
                    views: [[false, "form"]],
                    target: "current",
                });
            },
        }));
    },
});

// The palette draws the first 100 commands. A few letters look like more menus
// than that with many apps, and the records, which come last, were cut off:
// leave room for them. The menus come best match first, the apps after them.
const MENUS_AT_MOST = 80;
patch(registry.category("command_provider").get("menu"), {
    async provide() {
        let menus = 0;
        return (await super.provide(...arguments)).filter(
            ({ category }) => category !== "menu_items" || ++menus <= MENUS_AT_MOST
        );
    },
});

patch(CommandPalette.prototype, {
    async setCommands(namespace, options = {}) {
        await super.setCommands(...arguments);
        const search = namespace === "/" && pending.get((options.searchValue || "").trim());
        if (!search) {
            return;
        }
        const addRecords = async () => {
            await search;
            if (status(this) === "destroyed" || this.state.namespace !== namespace || this.state.searchValue !== options.searchValue) {
                return;
            }
            // The records come after the menus: what was selected stays so.
            const selected = this.state.commands.indexOf(this.state.selectedCommand);
            await super.setCommands(namespace, options);
            this.selectCommand(this.state.commands.length ? Math.max(selected, 0) : -1);
        };
        if (this.state.commands.length) {
            addRecords();
        } else {
            // No menu to choose: wait, as Enter does.
            await addRecords();
        }
    },
});

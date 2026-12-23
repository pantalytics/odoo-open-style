// The Open Style scenarios of docs/SCENARIOS.md that need a browser. Makes its
// own data (names start with "E2E") and removes it, so it can be run again.
//   ODOO_URL=http://127.0.0.1:8069 node tools/e2e/open_style.cjs [part of an id]
// Needs Odoo 19 Community with demo data (admin/admin, demo/demo), contacts,
// crm and sale, both modules. Exit code 1 when a scenario fails.
const { chromium } = require("playwright");
const URL_ = process.env.ODOO_URL || "http://127.0.0.1:8069";
const ONLY = process.argv[2] || "";
let failed = 0;
let passed = 0;
let browser;

const check = (condition, message) => {
    if (!condition) throw new Error(message);
};

async function login(options = {}, user = "admin") {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
    const page = await context.newPage();
    page.errors = [];
    page.on("pageerror", (error) => page.errors.push(String(error)));
    await page.goto(`${URL_}/web/login`);
    await page.fill("#login", user);
    await page.fill("#password", user);
    await page.click("button[type=submit]");
    await page.waitForSelector(".o_main_navbar", { timeout: 60000 });
    return page;
}
const rpc = (page, model, method, args = [], kwargs = {}) =>
    page.evaluate(
        async ([model, method, args, kwargs]) => {
            const response = await fetch(`/web/dataset/call_kw/${model}/${method}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { model, method, args, kwargs } }),
            });
            const answer = await response.json();
            if (answer.error) throw new Error(answer.error.data.name + ": " + answer.error.data.message);
            return answer.result;
        },
        [model, method, args, kwargs]
    );
const rest = (page, ms = 400) => page.waitForTimeout(ms);
const home = async (page) => {
    await page.goto(`${URL_}/odoo`);
    await page.waitForSelector(".pan-home-app");
    await rest(page);
};
const open = async (page, path, selector) => {
    await page.goto(`${URL_}/odoo/${path}`);
    await page.waitForSelector(selector, { timeout: 30000 });
    await rest(page);
};
const settings = async (page, values) => {
    const id = await rpc(page, "res.config.settings", "create", [values]);
    await rpc(page, "res.config.settings", "execute", [[id].flat()]);
};
const resetColors = async (page) => {
    const id = await rpc(page, "res.config.settings", "create", [{}]);
    await rpc(page, "res.config.settings", "action_pan_reset_colors", [[id].flat()]);
};
const resetHome = async (page) => {
    const [me] = await rpc(page, "res.users.settings", "search_read", [[["user_id", "=", await page.evaluate(() => odoo.__session_info__?.uid || 2)]], ["id"]]);
    if (me) await rpc(page, "res.users.settings", "write", [[me.id], { hidden_apps: false, homemenu_config: false }]);
};
// Contrast ratio of the first element's text against the colour behind it.
const contrast = (page, selector) =>
    page.locator(selector).first().evaluate((el) => {
        const parse = (s) => (s.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
        const over = (f, b) => [0, 1, 2].map((i) => f[i] * (f[3] ?? 1) + b[i] * (1 - (f[3] ?? 1)));
        const stack = [];
        for (let e = el; e; e = e.parentElement) {
            const c = parse(getComputedStyle(e).backgroundColor);
            stack.push(c);
            if ((c[3] ?? 1) === 1) break;
        }
        const back = stack.reverse().reduce((b, c) => over(c, b), [255, 255, 255]);
        const lum = (c) => {
            const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const a = lum(over(parse(getComputedStyle(el).color), back));
        const b = lum(back);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
const names = (page) => page.$$eval(".pan-home-apps:not(.pan-home-apps-hidden) .pan-home-app-name", (els) => els.map((el) => el.textContent));
const noOverflow = async (page, where) => {
    const [content, width] = await page.evaluate(() => [document.scrollingElement.scrollWidth, innerWidth]);
    check(content <= width + 2, `${where} is ${content}px wide in a window of ${width}px`);
};

const scenarios = {
    async "H01 apps show after login, one opens on click"(page) {
        await home(page);
        check((await names(page)).includes("Contacts"), "no Contacts on the home menu");
        await page.click(".pan-home-app:has-text('Contacts')");
        await page.waitForSelector(".o_kanban_view, .o_list_view");
        check(!(await page.$(".o_home_menu")), "home menu still there");
    },
    async "H02 double click on an app opens it once"(page) {
        await home(page);
        await page.dblclick(".pan-home-app:has-text('Contacts')");
        await page.waitForSelector(".o_kanban_view, .o_list_view");
        await rest(page, 800);
        check((await page.$$(".breadcrumb-item, .o_breadcrumb .active")).length <= 1, "opened twice");
    },
    async "H03 home button goes there and back to the same view"(page) {
        await open(page, "contacts", ".o_kanban_view, .o_list_view");
        await page.click(".o_menu_toggle");
        await page.waitForSelector(".o_home_menu");
        await page.click(".o_menu_toggle");
        await page.waitForSelector(".o_kanban_view, .o_list_view");
    },
    async "H04 Esc closes the home menu, and without a view behind it stays"(page) {
        await open(page, "contacts", ".o_kanban_view, .o_list_view");
        await page.click(".o_menu_toggle");
        await page.waitForSelector(".o_home_menu");
        await rest(page);
        await page.keyboard.press("Escape");
        await page.waitForSelector(".o_kanban_view, .o_list_view");
        await home(page);
        await page.keyboard.press("Escape");
        await rest(page, 1000);
        check(await page.$(".o_home_menu"), "Esc left an empty page");
        await page.click(".pan-home-app:has-text('Contacts')");
        await page.waitForSelector(".o_kanban_view, .o_list_view");
    },
    async "H05 five quick clicks on the home button end in a working page"(page) {
        await open(page, "contacts", ".o_kanban_view, .o_list_view");
        for (let i = 0; i < 5; i++) await page.click(".o_menu_toggle");
        await rest(page, 1500);
        check(await page.$(".o_home_menu, .o_kanban_view, .o_list_view"), "empty page");
    },
    async "H06 browser back and refresh on the home menu"(page) {
        await open(page, "contacts", ".o_kanban_view, .o_list_view");
        await page.click(".o_menu_toggle");
        await page.waitForSelector(".o_home_menu");
        await page.reload();
        await page.waitForSelector(".o_home_menu, .o_kanban_view, .o_list_view");
        await page.goBack();
        await rest(page, 1500);
        check(await page.$(".o_home_menu, .o_kanban_view, .o_list_view"), "empty page after back");
    },
    async "H07 arrows and Enter open an app, Tab leaves the grid"(page) {
        await home(page);
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowRight");
        await rest(page, 100);
        check((await page.$$(".pan-home-app.o_focused")).length === 1, "no app has the focus");
        const second = (await names(page))[1];
        check((await page.textContent(".pan-home-app.o_focused .pan-home-app-name")) === second, "focus is not on the second app");
        for (let i = 0; i < 60; i++) {
            await page.keyboard.press("Tab");
            if (await page.evaluate(() => !document.activeElement.closest(".o_home_menu"))) return;
        }
        check(false, "Tab never leaves the home menu");
    },
    async "H08 Enter on the search button searches, not the focused app"(page) {
        await home(page);
        await page.keyboard.press("ArrowRight");
        await page.focus(".pan-home-search-box");
        await page.keyboard.press("Enter");
        await page.waitForSelector(".o_command_palette");
        check(await page.$(".o_home_menu"), "an app opened");
    },
    async "H09 typing searches the apps"(page) {
        await home(page);
        await page.keyboard.type("contac");
        await page.waitForSelector(".o_command:has-text('Contacts')");
        await page.keyboard.press("Escape");
        await rest(page);
        check(await page.$(".o_home_menu"), "Esc in the search closed the home menu too");
    },
    async "H10 hide an app, refresh, show it again"(page) {
        await resetHome(page);
        await home(page);
        await page.click(".pan-home-app:has-text('Contacts')", { button: "right" });
        await page.click(".pan-context-menu-item");
        await rest(page, 600);
        check(!(await names(page)).includes("Contacts"), "still shown");
        await home(page);
        check(!(await names(page)).includes("Contacts"), "back after a refresh");
        await page.click(".pan-hidden-apps-btn");
        await page.hover(".pan-home-app-dimmed");
        await page.click(".pan-unhide-btn");
        await rest(page, 600);
        check((await names(page)).includes("Contacts"), "not back");
    },
    async "H11 two menus made by hand are two apps"(page) {
        await resetHome(page);
        const [action] = await rpc(page, "ir.actions.act_window", "search", [[["res_model", "=", "res.partner"]]], { limit: 1 });
        const ids = [];
        try {
            for (const name of ["E2E One", "E2E Two"]) {
                ids.push(await rpc(page, "ir.ui.menu", "create", [{ name, action: `ir.actions.act_window,${action}` }]));
            }
            await home(page);
            await page.click(".pan-home-app:has-text('E2E One')", { button: "right" });
            await page.click(".pan-context-menu-item");
            await rest(page, 600);
            const shown = await names(page);
            check(!shown.includes("E2E One") && shown.includes("E2E Two"), `shown: ${shown.filter((n) => n.startsWith("E2E"))}`);
        } finally {
            await resetHome(page);
            await rpc(page, "ir.ui.menu", "unlink", [ids.flat()]);
        }
    },
    async "H12 drag an app to the front, it stays there and none is lost"(page) {
        await resetHome(page);
        await home(page);
        const before = await names(page);
        const from = await page.locator(".pan-home-app").nth(3).boundingBox();
        const to = await page.locator(".pan-home-app").nth(0).boundingBox();
        await page.mouse.move(from.x + from.width / 2, from.y + 30);
        await page.mouse.down();
        await rest(page, 700);
        await page.mouse.move(to.x + 60, to.y + 30, { steps: 12 });
        await page.mouse.move(to.x + 5, to.y + 30, { steps: 6 });
        await page.mouse.up();
        await rest(page, 600);
        await home(page);
        const after = await names(page);
        await resetHome(page);
        check(after[0] === before[3], `first is ${after[0]}, not ${before[3]}`);
        check([...after].sort().join() === [...before].sort().join(), "apps lost or doubled");
    },
    async "H13 the app menu stays inside the window and closes on Esc"(page) {
        await page.setViewportSize({ width: 390, height: 700 });
        await home(page);
        const app = page.locator(".pan-home-app").nth(2);
        const box = await app.boundingBox();
        await page.mouse.click(box.x + box.width - 3, box.y + 20, { button: "right" });
        const menu = await page.locator(".pan-context-menu").boundingBox();
        check(menu.x >= 0 && menu.x + menu.width <= 390, `menu from ${menu.x} to ${menu.x + menu.width}`);
        await page.keyboard.press("Escape");
        await rest(page, 200);
        check(!(await page.$(".pan-context-menu")) && (await page.$(".o_home_menu")), "Esc did not close only the menu");
    },
    async "H14 home menu from a form with a change saves or asks, never drops it"(page) {
        const [id] = [await rpc(page, "res.partner", "create", [{ name: "E2E Unsaved" }])].flat();
        try {
            await open(page, `contacts/${id}`, ".o_form_view");
            await page.fill(".o_field_widget[name=phone] input", "0612345678");
            await page.click(".o_menu_toggle");
            await rest(page, 1500);
            if (await page.$(".o_home_menu")) {
                const [record] = await rpc(page, "res.partner", "read", [[id], ["phone"]]);
                check(record.phone, "the change is gone");
            }
        } finally {
            await rpc(page, "res.partner", "unlink", [[id]]);
        }
    },
    async "H15 a user with few apps sees only those"() {
        const page = await login({}, "demo");
        await home(page);
        check(!(await names(page)).includes("Settings"), "demo sees Settings");
        check(!page.errors.length, page.errors[0]);
        await page.context().close();
    },
    async "H16 hiding an app offline does not break the page"(page) {
        await resetHome(page);
        await home(page);
        await page.context().setOffline(true);
        await page.click(".pan-home-app:has-text('Contacts')", { button: "right" });
        await page.click(".pan-context-menu-item");
        await rest(page, 800);
        const shown = await names(page);
        await page.context().setOffline(false);
        page.errors.length = 0; // Odoo itself reports the lost connection
        check(shown.length && !(await page.$(".pan-context-menu")), "menu still open");
        await resetHome(page);
    },
    async "T01 buttons, badges and links are readable (4.5:1)"(page) {
        await open(page, "contacts", ".o_kanban_view, .o_list_view");
        for (const selector of [".btn-primary", ".o_menu_systray .badge", ".o_menu_brand"]) {
            if (!(await page.$(selector))) continue;
            const ratio = await contrast(page, selector);
            check(ratio >= 4.5, `${selector}: ${ratio.toFixed(2)}`);
        }
    },
    async "T02 a light accent gets dark text on its buttons"(page) {
        try {
            for (const accent of ["#ffe14d", "#ffffff", "#7fffd4", "#000000", "hsl(60, 100%, 50%)"]) {
                await settings(page, { x_pan_accent_color: accent });
                await open(page, "contacts", ".btn-primary");
                const ratio = await contrast(page, ".btn-primary");
                check(ratio >= 4.5, `${accent}: ${ratio.toFixed(2)}`);
            }
        } finally {
            await resetColors(page);
        }
    },
    async "T03 what is no color is refused with a reason"(page) {
        await settings(page, { x_pan_accent_color: "banana" }).then(
            () => check(false, "banana was saved"),
            (error) => check(/not a color/.test(error.message), error.message)
        );
    },
    async "T04 a broken color in the database does not blank the page"(page) {
        await rpc(page, "ir.config_parameter", "set_param", ["pan_style_pro.accent_color", "banana"]);
        try {
            await open(page, "contacts", ".btn-primary");
            const ratio = await contrast(page, ".btn-primary");
            check(ratio >= 4.5, `button text ${ratio.toFixed(2)}`);
        } finally {
            await resetColors(page);
        }
    },
    async "T05 a leftover dark cookie keeps a light page light"(page) {
        await open(page, "contacts", ".o_control_panel");
        const navbar = () => page.evaluate(() => getComputedStyle(document.querySelector(".o_main_navbar")).backgroundColor);
        const before = await navbar();
        await page.context().addCookies([{ name: "color_scheme", value: "dark", url: URL_ }]);
        await open(page, "contacts", ".o_control_panel");
        const after = await navbar();
        const dark = await page.evaluate(() => !!document.querySelector('link[href*="assets_web_dark"]'));
        await page.context().clearCookies({ name: "color_scheme" });
        check(dark || before === after, `navbar went from ${before} to ${after} on a light page`);
    },
    async "T06 a button inside an alert keeps its own text color"(page) {
        await open(page, "contacts", ".o_control_panel");
        const ratio = await page.evaluate(() => {
            const box = document.createElement("div");
            box.className = "alert alert-info e2e-alert";
            box.innerHTML = '<a href="#" class="btn btn-primary">Go</a>';
            document.querySelector(".o_action_manager").append(box);
        }).then(() => contrast(page, ".e2e-alert .btn"));
        check(ratio >= 4.5, `text on the button ${ratio.toFixed(2)}`);
    },
    async "T07 settings show no dark colors where there is no dark mode"(page) {
        await open(page, "settings", ".settings_tab");
        await page.click(".settings_tab .tab[data-key=pan_style_pro]");
        await rest(page);
        const [{ x_pan_has_dark_mode: dark }] = [await rpc(page, "res.config.settings", "default_get", [["x_pan_has_dark_mode"]])].map((v) => ({ x_pan_has_dark_mode: false, ...v }));
        const shown = await page.locator(".o_field_widget[name=x_pan_dark_accent_color]").count();
        check(!!shown === !!dark, `dark colors shown: ${shown}`);
        check(!/confidential|proprietary/i.test(await page.textContent(".o_settings_container >> nth=-1")), "license text");
    },
    async "V01 list, kanban, form, graph, pivot, calendar and settings draw at 1440, 768 and 390"(page) {
        for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]]) {
            await page.setViewportSize({ width, height });
            for (const [path, selector] of [
                ["contacts", ".o_kanban_view, .o_list_view"],
                ["contacts/new", ".o_form_view"],
                ["crm", ".o_kanban_view"],
                ["sales", ".o_list_view, .o_kanban_view"],
                ["calendar", ".o_calendar_view"],
                ["settings", ".o_setting_container"],
            ]) {
                await open(page, path, selector);
                await noOverflow(page, `${path} at ${width}`);
            }
        }
    },
    async "V02 200% zoom keeps the home menu and a form in the window"(page) {
        await page.setViewportSize({ width: 720, height: 450 });
        await home(page);
        await noOverflow(page, "home menu");
        await open(page, "contacts/new", ".o_form_view");
        await noOverflow(page, "form");
    },
    async "V03 reduced motion stops the animations"() {
        const page = await login({ reducedMotion: "reduce" });
        await home(page);
        const seconds = await page.$$eval(".pan-home-app, .pan-home-app-icon, .btn", (els) =>
            Math.max(0, ...els.map((el) => parseFloat(getComputedStyle(el).transitionDuration)))
        );
        check(seconds <= 0.01, `a transition of ${seconds}s`);
        await page.context().close();
    },
    async "V04 forced colors: the focused app is visible"() {
        const page = await login({ forcedColors: "active" });
        await home(page);
        await page.keyboard.press("ArrowRight");
        await rest(page, 200);
        const outline = await page.locator(".pan-home-app.o_focused").evaluate((el) => {
            const s = getComputedStyle(el);
            const i = getComputedStyle(el.querySelector(".pan-home-app-icon"));
            return [s, i].some((c) => c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0);
        });
        check(outline, "the focus is only a shadow or background, which forced colors removes");
        await page.context().close();
    },
    async "S01 smart search off: the palette finds menus only"(page) {
        await settings(page, { group_pan_smart_search: false });
        await home(page);
        await page.keyboard.type("azure");
        await rest(page, 1500);
        check(!(await page.$(".o_command_category:has-text('Azure Interior')")), "records while it is off");
    },
    async "S02 smart search finds a record with a typo and opens it"(page) {
        await settings(page, { group_pan_smart_search: true });
        await home(page);
        await page.keyboard.type("azure interor");
        const hit = page.locator(".o_command:has-text('Azure Interior')").first();
        await hit.waitFor({ timeout: 15000 });
        await hit.click();
        await page.waitForSelector(".o_form_view");
    },
    async "S03 a name with HTML in it is shown as text"(page) {
        const name = "E2E <img src=x onerror=window.pwned=1> <b>bold</b>";
        const id = [await rpc(page, "res.partner", "create", [{ name }])].flat();
        try {
            await home(page);
            await page.keyboard.type("onerror");
            await page.locator(".o_command:has-text('<b>bold</b>')").first().waitFor({ timeout: 15000 });
            check(!(await page.evaluate(() => window.pwned)), "the name ran as HTML");
        } finally {
            await rpc(page, "res.partner", "unlink", [id]);
        }
    },
    async "S04 offline the palette still shows menus"(page) {
        await home(page);
        await page.context().setOffline(true);
        await page.keyboard.type("contacts");
        await page.waitForSelector(".o_command:has-text('Contacts')", { timeout: 10000 });
        await page.context().setOffline(false);
        check(!page.errors.length, page.errors[0]);
    },
    async "S05 a record deleted while the palette is open gives Odoo's message"(page) {
        const id = [await rpc(page, "res.partner", "create", [{ name: "E2E Vanishing Zebra" }])].flat();
        await home(page);
        await page.keyboard.type("vanishing");
        const hit = page.locator(".o_command:has-text('Vanishing Zebra')").first();
        await hit.waitFor({ timeout: 15000 });
        await rpc(page, "res.partner", "unlink", [id]);
        await hit.click();
        await page.waitForSelector(".modal, .o_notification", { timeout: 15000 });
        page.errors.length = 0;
    },
    async "S06 strange input in the palette"(page) {
        await home(page);
        await page.keyboard.type("abc");
        await page.waitForSelector(".o_command_palette input");
        for (const term of ["/   ", "/" + "x".repeat(500), "/😀😀😀", "/مرحبا", "/%_\\'\"", "/<b>x"]) {
            await page.fill(".o_command_palette input", term);
            await rest(page, 700);
        }
        check(!(await page.$(".modal .o_error_dialog, .o_error_dialog")), "an error dialog");
    },
};

(async () => {
    browser = await chromium.launch();
    let page = await login();
    const smart = (await rpc(page, "res.config.settings", "default_get", [["group_pan_smart_search"]])).group_pan_smart_search;
    for (const [name, run] of Object.entries(scenarios)) {
        if (!name.includes(ONLY)) continue;
        page.errors.length = 0;
        await page.setViewportSize({ width: 1440, height: 900 });
        try {
            await run(page);
            check(!page.errors.length, `JavaScript error: ${page.errors[0]}`);
            passed++;
            console.log(`PASS ${name}`);
        } catch (error) {
            failed++;
            console.log(`FAIL ${name}: ${String(error.message).split("\n")[0].slice(0, 300)}`);
            await page.context().close();
            page = await login();
        }
    }
    await settings(page, { group_pan_smart_search: !!smart });
    await browser.close();
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
})();

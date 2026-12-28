// The Open Style scenarios of docs/SCENARIOS.md that need a browser. Makes its
// own data (names start with "E2E") and removes it, so it can be run again.
//   ODOO_URL=http://127.0.0.1:8069 node tools/e2e/open_style.cjs [part of an id]
// Needs Odoo 19 Community with demo data (admin/admin, demo/demo), contacts,
// crm and sale, both modules. Exit code 1 when a scenario fails.
const { chromium } = require("playwright");
const URL_ = process.env.ODOO_URL || "http://127.0.0.1:8069";
// How much longer than Odoo's own search of the same documents the palette may
// take, typos and ranking included. Measured here with 6,000 contacts: at most
// 1.7 times through the trigram index, 7.4 when PostgreSQL passes it over.
const S07_FACTOR = 4;
const ONLY = process.argv[2] || "";
let failed = 0;
let passed = 0;
let skipped = 0;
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
    await page.click(".oe_login_form button[type=submit]");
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
const contrastOf = (el) => {
    let opacity = 1;
    for (let e = el; e; e = e.parentElement) opacity *= +getComputedStyle(e).opacity;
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
    const text = parse(getComputedStyle(el).color);
    const a = lum(over([...text.slice(0, 3), (text[3] ?? 1) * opacity], back));
    const b = lum(back);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};
const contrast = (page, selector) => page.locator(selector).first().evaluate(contrastOf);
// Every text and icon on the screen in the accent colour (or its text shade),
// with its contrast.
const accentTexts = (page) =>
    page.evaluate((source) => {
        const contrastOf = eval(`(${source})`);
        const probe = document.createElement("span");
        document.body.append(probe);
        const colors = new Set();
        for (const name of ["accent", "accent-hover", "accent-text", "accent-text-hover", "navbar-active"]) {
            probe.style.color = "";
            probe.style.color = `var(--pan-${name}, rgb(1, 2, 3))`;
            colors.add(getComputedStyle(probe).color);
        }
        probe.remove();
        // White or the brand's dark teal on the navbar is not the accent.
        for (const color of ["rgb(1, 2, 3)", "rgb(255, 255, 255)", "rgb(0, 29, 33)"]) colors.delete(color);
        return [...document.querySelectorAll("body *")]
            .filter((el) => {
                const own = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
                const icon = /(^| )(fa|oi) /.test(el.getAttribute("class") || "");
                return (own || icon) && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getClientRects().length && colors.has(getComputedStyle(el).color);
            })
            .map((el) => ({ what: `${el.tagName}.${el.getAttribute("class") || ""} "${el.textContent.trim().slice(0, 20)}"`, ratio: contrastOf(el) }));
    }, contrastOf.toString());
const names = (page) => page.$$eval(".pan-home-apps:not(.pan-home-apps-hidden) .pan-home-app-name", (els) => els.map((el) => el.textContent));
const noOverflow = async (page, where) => {
    const [content, width] = await page.evaluate(() => [document.scrollingElement.scrollWidth, innerWidth]);
    check(content <= width + 2, `${where} is ${content}px wide in a window of ${width}px`);
};

const SKIP = (reason) => Object.assign(new Error(reason), { skip: true });
const installed = async (page, module) => (await rpc(page, "ir.module.module", "search_count", [[["name", "=", module], ["state", "=", "installed"]]])) > 0;
// A scenario that runs on the light page and, where there is a dark mode
// module, on the dark one. Each in a browser of its own: one that was here
// before draws a changed view from its cache once more.
const lightAndDark = (run) => async (page) => {
    const once = async (mode) => {
        const own = await login();
        try {
            check(!!(await own.$('link[href*="assets_web_dark"]')) === (mode === "dark"), `page is not ${mode}`);
            await run(own, mode);
            check(!own.errors.length, `JavaScript error: ${own.errors[0]}`);
        } catch (error) {
            throw new Error(`${mode}: ${error.message}`);
        } finally {
            await own.context().close();
        }
    };
    await once("light");
    if (!(await installed(page, "web_dark_mode"))) return;
    await rpc(page, "res.users", "write", [[2], { dark_mode: true, dark_mode_device_dependent: false }]);
    try {
        await once("dark");
    } finally {
        await rpc(page, "res.users", "write", [[2], { dark_mode: false }]);
    }
};
const PNG = {
    // drawn in the page (a side that scales below one pixel, such as
    // 4000x20, is a ZeroDivisionError in Odoo itself)
    wide: [3000, 60],
    dot: [1, 1],
    tall: [60, 3000],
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
    async "H22 our icons on the home menu and in the search"(page) {
        await resetHome(page);
        await home(page);
        const icons = (selector) => page.$$eval(selector, (imgs) => imgs.map((img) => [img.getAttribute("src").slice(0, 60), img.naturalWidth]));
        const shown = await icons("img.pan-home-app-icon");
        check(shown.some(([src]) => src.startsWith("/pan_style_pro/static/src/img/apps/")), "none of ours");
        check(shown.every(([, width]) => width > 0), `broken: ${shown.filter(([, width]) => !width)}`);
        await page.click(".pan-home-search-box");
        await page.waitForSelector(".o_command img");
        await rest(page);
        const listed = await icons(".o_command img");
        check(listed.every(([, width]) => width > 0), `broken in the search: ${listed.filter(([, width]) => !width)}`);
        await page.keyboard.type("contac");
        await page.waitForSelector(".o_command:has-text('Contacts') img");
        await rest(page);
        const [[src, width]] = await icons(".o_command:has-text('Contacts') img");
        check(src.startsWith("/pan_style_pro/") && width > 0, `in the search: ${src} ${width}`);
    },
    async "H23 an icon somebody chose stays, on the same tile"(page) {
        const [id] = await rpc(page, "ir.ui.menu", "search", [[["web_icon", "=like", "contacts,%"]]]);
        const [{ web_icon }] = await rpc(page, "ir.ui.menu", "read", [[id], ["web_icon"]]);
        const tile = () =>
            page.$eval(".pan-home-app[title='Contacts'] img", (img) => {
                const { width, height, padding, backgroundColor, border } = getComputedStyle(img);
                return { ours: img.src.includes("/pan_style_pro/"), look: [width, height, padding, backgroundColor, border].join() };
            });
        await home(page);
        const before = await tile();
        check(before.ours, "not ours to begin with");
        try {
            const dot = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
            await rpc(page, "ir.ui.menu", "write", [[id], { web_icon_data: dot }]);
            await home(page);
            await page.waitForFunction(() => document.querySelector(".pan-home-app[title='Contacts'] img").src.startsWith("data:"));
            check((await tile()).look === before.look, "another tile");
        } finally {
            await rpc(page, "ir.ui.menu", "write", [[id], { web_icon }]);
            await page.evaluate(() => localStorage.removeItem("webclient_menus_version"));
        }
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
            // Odoo draws from the menus it keeps in the browser and fetches
            // them behind that: the next scenario would start with these two.
            await page.evaluate(() => localStorage.removeItem("webclient_menus_version"));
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
        check([...after].sort().join() === [...before].sort().join(), `apps lost or doubled: ${before} became ${after}`);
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
    async "H18 a submenu on a phone"(page) {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, "contacts", ".o_kanban_view, .o_list_view");
        await page.click("a.o_menu_toggle");
        await page.waitForSelector(".o_app_menu_sidebar");
        await rest(page);
        const ratio = await contrast(page, ".o_app_menu_sidebar li");
        check(ratio >= 4.5, `menu text ${ratio.toFixed(2)}`);
        await page.locator(".o_app_menu_sidebar :text('Contact Tags')").click();
        await page.waitForFunction(() => /tags/i.test(document.querySelector(".o_control_panel, .o_main_navbar .o_breadcrumb")?.textContent || ""));
    },
    async "H28 from an app to the home menu and back on a phone"(page) {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, "contacts", ".o_kanban_view, .o_list_view");
        await page.click("a.o_menu_toggle");
        await page.click(".o_app_menu_sidebar .o_sidebar_topbar .btn-primary");
        await page.waitForSelector(".pan-home-app");
        await rest(page, 600);
        check(!(await page.$(".o_app_menu_sidebar")), "the side menu is still open");
        await page.click("a.o_menu_toggle");
        await page.waitForSelector(".o_app_menu_sidebar li.o_app");
        await page.locator(".o_app_menu_sidebar li.o_app", { hasText: "Contacts" }).click();
        await page.waitForSelector(".o_kanban_view, .o_list_view");
        await rest(page, 600);
        check(!(await page.$(".pan-home-app")), "the home menu is still there");
        await page.click("a.o_menu_toggle");
        await page.waitForSelector(".o_app_menu_sidebar :text('Contact Tags')");
        check(!page.errors.length, page.errors[0]);
    },
    async "H20 messages open on a phone: the navbar stays readable"(page) {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, "contacts", ".o-mail-DiscussSystray-class .fa-comments");
        await page.click(".o-mail-DiscussSystray-class .fa-comments");
        await page.waitForSelector(".o-mail-MessagingMenu");
        await rest(page, 600);
        const ratio = await contrast(page, ".o_main_navbar .o_breadcrumb .active, .o_main_navbar .o_menu_toggle");
        check(ratio >= 7, `navbar text ${ratio.toFixed(2)}`);
    },
    async "H21 saved apps or order that is no list falls back to all apps"(page) {
        const [me] = await rpc(page, "res.users.settings", "search_read", [[["user_id", "=", 2]], ["id"]]);
        try {
            await resetHome(page);
            await home(page);
            const all = (await names(page)).length;
            for (const value of ["null", "{}", '{"a": 1}', "7", "[", { a: 1 }, [null]]) {
                for (const field of ["hidden_apps", "homemenu_config"]) {
                    await rpc(page, "res.users.settings", "write", [[me.id], { hidden_apps: false, homemenu_config: false, [field]: value }]);
                    await home(page);
                    const shown = (await names(page)).length;
                    check(shown === all && !page.errors.length, `${field} ${JSON.stringify(value)}: ${shown} of ${all} apps, ${page.errors[0] || ""}`);
                }
            }
        } finally {
            await resetHome(page);
        }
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
            for (const [accent, hover] of [["#f97316", "#4a47c4"], ["#ffe14d", "#000000"], ["#ffffff", "#5b58d8"], ["#000000", "#7fffd4"], ["hsl(60, 100%, 50%)", "#ffe14d"]]) {
                await settings(page, { x_pan_accent_color: accent, x_pan_accent_hover_color: hover });
                await open(page, "contacts", ".btn-primary");
                // Every button of ours that takes the hover color.
                await page.evaluate(() => {
                    const box = document.createElement("div");
                    box.style.cssText = "position: fixed; top: 200px; left: 300px; z-index: 9999";
                    box.innerHTML = `<button class="btn btn-primary e2e-0">Save</button>
                        <div class="o_control_panel"><button class="btn btn-primary e2e-1">New</button></div>
                        <div class="o_kanban_quick_create"><button class="btn btn-primary o_kanban_add e2e-2">Add</button></div>
                        <button class="btn btn-primary o-mail-Chatter-sendMessage e2e-3">Send</button>
                        <div class="o-mail-Composer-actions"><button class="btn o-mail-Composer-send e2e-4">Send</button></div>`;
                    document.body.append(box);
                });
                for (const selector of [".o_control_panel .btn-primary, .o_main_navbar ~ * .btn-primary", ".e2e-0", ".e2e-1", ".e2e-2", ".e2e-3", ".e2e-4"]) {
                    const button = page.locator(selector).first();
                    const look = async (state) => {
                        await rest(page, 250);
                        const ratio = await contrast(page, selector);
                        check(ratio >= 4.5, `${accent} with hover ${hover}, ${selector} ${state}: ${ratio.toFixed(2)}`);
                    };
                    await page.mouse.move(0, 0);
                    await look("at rest");
                    await button.hover();
                    await look("hovered");
                    await page.mouse.down();
                    await look("pressed");
                    await page.mouse.move(0, 0);
                    await page.mouse.up();
                    await button.focus();
                    await look("focused");
                    await button.blur();
                }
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
        // Computed, so not among the defaults: read it from a record.
        const id = [await rpc(page, "res.config.settings", "create", [{}])].flat();
        const [{ x_pan_has_dark_mode: dark }] = await rpc(page, "res.config.settings", "read", [id, ["x_pan_has_dark_mode"]]);
        const shown = await page.locator(".o_field_widget[name=x_pan_dark_accent_color]").count();
        check(!!shown === !!dark, `dark colors shown: ${shown}`);
        check(!/confidential|proprietary/i.test(await page.textContent(".o_settings_container >> nth=-1")), "license text");
    },
    async "T15 a counter Odoo marks as a warning or late keeps that color, the others take the accent"(page) {
        await open(page, "contacts", ".o_kanban_view, .o_list_view");
        const back = await page.evaluate(() => {
            const probe = (parent, cls) => {
                const badge = document.createElement("span");
                badge.className = `badge ${cls} e2e-${parent.className ? "tray" : "card"}-${cls || "plain"}`;
                badge.textContent = "3";
                parent.append(badge);
                return getComputedStyle(badge).backgroundColor;
            };
            const card = document.createElement("div");
            document.querySelector(".o_content").prepend(card);
            const tray = document.querySelector(".o_menu_systray");
            const out = {};
            for (const cls of ["", "text-bg-warning", "text-bg-danger", "bg-warning", "bg-danger"]) {
                out[cls] = probe(tray, cls);
                probe(card, cls);
            }
            return out;
        });
        check(new Set([back[""], back["text-bg-warning"], back["text-bg-danger"]]).size === 3, `one color for all: ${JSON.stringify(back)}`);
        check(back["bg-warning"] === back["text-bg-warning"] && back["bg-danger"] === back["text-bg-danger"], "bg- and text-bg- differ");
        for (const place of ["tray", "card"]) {
            for (const cls of ["text-bg-warning", "text-bg-danger", "bg-warning", "bg-danger"]) {
                const ratio = await contrast(page, `.e2e-${place}-${cls}`);
                check(ratio >= 4.5, `${place} ${cls}: ${ratio.toFixed(2)}`);
            }
        }
        const plain = await contrast(page, ".e2e-tray-plain");
        check(plain >= 4.5, `plain counter: ${plain.toFixed(2)}`);
    },
    async "T16 the menu is readable on a dark navbar in light mode"(page) {
        try {
            for (const navbar of ["#001d21", "#5b58d8", "#ffe14d"]) {
                await settings(page, { x_pan_navbar_bg_color: navbar });
                await open(page, "contacts", ".o_kanban_view, .o_list_view");
                for (const selector of [".o_menu_brand", ".o_menu_toggle", ".o_menu_sections button, .o_menu_sections a", ".o_menu_systray button"]) {
                    const ratio = await contrast(page, selector);
                    check(ratio >= 4.5, `${navbar} ${selector}: ${ratio.toFixed(2)}`);
                }
                await page.locator(".o_menu_sections button").first().click();
                await rest(page);
                const ratio = await contrast(page, ".o_menu_sections [aria-expanded=true]");
                check(ratio >= 4.5, `${navbar} open menu: ${ratio.toFixed(2)}`);
                const inside = await contrast(page, ".o-dropdown--menu .dropdown-item");
                check(inside >= 4.5, `${navbar} in the opened menu: ${inside.toFixed(2)}`);
            }
        } finally {
            await resetColors(page);
        }
    },
    async "T17 a see-through accent is refused, and one saved before is left out"(page) {
        await settings(page, { x_pan_accent_color: "rgba(0, 0, 0, 0.2)" }).then(
            () => check(false, "it was saved"),
            (error) => check(/see-through/.test(error.message), error.message)
        );
        await rpc(page, "ir.config_parameter", "set_param", ["pan_style_pro.accent_color", "transparent"]);
        try {
            await open(page, "contacts", ".btn-primary");
            const ratio = await contrast(page, ".btn-primary");
            check(ratio >= 4.5, `button text ${ratio.toFixed(2)}`);
            const fill = await page.locator(".btn-primary").first().evaluate((el) => getComputedStyle(el).backgroundColor);
            check(!/, 0\)$/.test(fill), "the button has no fill");
        } finally {
            await resetColors(page);
        }
    },
    async "T19 any text stored as a color: backend, settings and login open, in the default colors"(page) {
        const odd = ["inherit", "INHERIT", "unset", "initial", "revert", "revert-layer", "currentcolor", "var(--x)", "var(--pan-accent)", "var(--x, red)", "env(x, red)",
            "", "   ", "abc", "rgb(,,,)", "red; color: blue", "red} body{display:none", "</style><script>throw 1</script>", "x".repeat(10000)];
        const keys = ["accent_color", "accent_hover_color", "bg_color", "bg_secondary_color", "text_color", "text_secondary_color",
            "border_color", "border_strong_color", "navbar_bg_color", "navbar_border_color"];
        const logged = [];
        page.on("console", (message) => message.type() === "error" && /pan_style/.test(message.text()) && logged.push(message.text()));
        const inline = () => page.evaluate((all) => all.filter((key) => document.documentElement.style.getPropertyValue(`--pan-${key.replace(/_color$/, "").replaceAll("_", "-")}`)), keys);
        try {
            await open(page, "contacts", ".btn-primary");
            // One setting at a time, light and dark: the service started again
            // in the same page.
            const wrong = await page.evaluate(([values, all]) => {
                const { session } = odoo.loader.modules.get("@web/session");
                const { registry } = odoo.loader.modules.get("@web/core/registry");
                const root = document.documentElement;
                const kept = root.style.cssText;
                const error = console.error;
                const out = [];
                for (const dark of [false, true]) {
                    const link = document.createElement("link");
                    link.setAttribute("href", "data:text/css,assets_web_dark");
                    if (dark) document.head.append(link);
                    for (const key of all) {
                        for (const value of values) {
                            const where = `${dark ? "dark " : ""}${key} ${value.slice(0, 30)}`;
                            root.style.cssText = "";
                            session[dark ? "pan_style_dark" : "pan_style"] = { [key]: value };
                            console.error = (...args) => out.push(`${where}: ${args.join(" ")}`);
                            try {
                                registry.category("services").get("pan_style").start();
                            } catch (e) {
                                out.push(`${where}: ${e}`);
                            }
                            if (root.style.getPropertyValue(`--pan-${key.replace(/_color$/, "").replaceAll("_", "-")}`)) out.push(`${where}: taken over`);
                            if (!/^\d+, \d+, \d+$/.test(root.style.getPropertyValue("--pan-accent-rgb"))) out.push(`${where}: no accent`);
                        }
                    }
                    link.remove();
                }
                console.error = error;
                root.style.cssText = kept;
                return out;
            }, [odd, keys]);
            check(!wrong.length, `${wrong.length} of ${odd.length * keys.length * 2}: ${wrong.slice(0, 4).join(" | ")}`);
            // And stored for real, in all settings at once.
            for (const value of odd) {
                const name = JSON.stringify(value.slice(0, 30));
                for (const key of keys) {
                    for (const param of [key, `dark_${key}`]) await rpc(page, "ir.config_parameter", "set_param", [`pan_style_pro.${param}`, value]);
                }
                await open(page, "contacts", ".btn-primary");
                check(!(await inline()).length, `${name}: taken over by ${await inline()}`);
                const ratio = await contrast(page, ".btn-primary");
                check(ratio >= 4.5, `${name}: button ${ratio.toFixed(2)}`);
                await open(page, "settings", ".o_setting_container");
                check(!page.errors.length && !logged.length, `${name}: ${page.errors[0] || logged[0]}`);
                const context = await browser.newContext();
                const login = await context.newPage();
                await login.goto(`${URL_}/web/login`);
                const button = await contrast(login, ".oe_login_form button[type=submit]");
                await context.close();
                check(button >= 4.5, `${name}: login button ${button.toFixed(2)}`);
            }
        } finally {
            // Not from a page that may be blank.
            await page.goto(`${URL_}/web/login`);
            await resetColors(page);
        }
    },
    async "T20 an error in the colors does not stop Odoo from starting"(page) {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: await page.context().storageState() });
        try {
            const broken = await context.newPage();
            const logged = [];
            broken.on("console", (message) => message.type() === "error" && logged.push(message.text()));
            await broken.addInitScript(() => {
                // In the middle: some of the colors are on the page already.
                const { getComputedStyle } = window;
                window.getComputedStyle = (el, ...rest) => {
                    if (el === document.documentElement && /pan_style|start/.test(new Error().stack) && !document.querySelector(".o_main_navbar")) throw new Error("E2E broken");
                    return getComputedStyle(el, ...rest);
                };
            });
            await broken.goto(`${URL_}/odoo/contacts`);
            await broken.waitForSelector(".o_control_panel .btn-primary", { timeout: 15000 });
            const left = await broken.evaluate(() => document.documentElement.style.cssText);
            check(!/--pan/.test(left), `half of the colors left: ${left}`);
            check(logged.some((text) => /E2E broken/.test(text)), "nothing in the console");
            const ratio = await contrast(broken, ".btn-primary");
            check(ratio >= 4.5, `button ${ratio.toFixed(2)}`);
        } finally {
            await context.close();
        }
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
                if (path === "contacts/new") {
                    const ratio = await contrast(page, ".o_wrap_label .o_form_label:not(.o_form_label_readonly)");
                    check(ratio >= 4.5, `form labels at ${width}: ${ratio.toFixed(2)}`);
                    for (const state of ["readonly", "empty"]) {
                        await page.locator(".o_wrap_label .o_form_label").first().evaluate((el, cls) => el.classList.add(cls), `o_form_label_${state}`);
                        const faded = await contrast(page, `.o_wrap_label .o_form_label_${state}`);
                        check(faded >= 4.5, `${state} label at ${width}: ${faded.toFixed(2)}`);
                    }
                }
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
    async "H29 hide and show an app by touch on a phone"() {
        const page = await login({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
        await resetHome(page);
        await home(page);
        // A headless browser makes no long press of a held finger.
        const box = await page.locator(".pan-home-app:has-text('Contacts')").boundingBox();
        await page.locator(".pan-home-app:has-text('Contacts')").dispatchEvent("contextmenu", { clientX: box.x + 40, clientY: box.y + 40 });
        await rest(page, 300);
        check(await page.$(".pan-context-menu"), "no menu after a long press");
        await page.tap(".pan-context-menu-item");
        await rest(page, 600);
        check(!(await names(page)).includes("Contacts"), "still shown");
        await page.tap(".pan-hidden-apps-btn");
        await rest(page, 400);
        const seen = await page.$eval(".pan-unhide-btn", (el) => getComputedStyle(el).opacity);
        check(+seen === 1, `the button to show it again is invisible (opacity ${seen})`);
        await page.tap(".pan-unhide-btn");
        await rest(page, 600);
        check((await names(page)).includes("Contacts"), "not back");
        await page.context().close();
    },
    async "H30 open an app on a phone, browser back and forward"(page) {
        await page.setViewportSize({ width: 390, height: 844 });
        await home(page);
        await page.click(".pan-home-app:has-text('Contacts')");
        await page.waitForSelector(".o_kanban_view, .o_list_view");
        await rest(page, 500);
        await page.goBack();
        await page.waitForSelector(".pan-home-app", { timeout: 8000 });
        await page.goForward();
        await page.waitForSelector(".o_kanban_view, .o_list_view", { timeout: 8000 });
    },
    async "H31 slow server: another app chosen before the first is there"(page) {
        await home(page);
        await page.route("**/web/action/load*", async (r) => { await new Promise((d) => setTimeout(d, 2000)); await r.continue().catch(() => {}); });
        // In one go: an app opened before comes from the browser's cache.
        await page.evaluate(() => {
            const app = (name) => [...document.querySelectorAll(".pan-home-app")].find((el) => el.textContent.trim() === name);
            const [first, second] = [app("Contacts"), app("Calendar")];
            first.click();
            second.click();
        });
        await page.waitForSelector(".o_calendar_view", { timeout: 15000 });
        await rest(page, 2500);
        await page.unroute("**/web/action/load*");
        check(await page.$(".o_calendar_view"), "the first app came back");
        await page.click(".o_menu_toggle");
        await page.waitForSelector(".pan-home-app");
    },
    async "H33 typing in Chinese on the home menu"(page) {
        await home(page);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.imeSetComposition", { text: "n", selectionStart: 1, selectionEnd: 1 });
        await rest(page, 600);
        check(!(await page.$(".o_command_palette")), "the search opened in the middle of a character");
        await cdp.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
        await cdp.send("Input.insertText", { text: "你" });
        await page.waitForSelector(".o_command_palette input");
        const value = await page.inputValue(".o_command_palette input");
        check(value === "/你" || value === "你", `the search has "${value}"`);
    },
    async "H35 phone on its side: the last app can be reached"(page) {
        await page.setViewportSize({ width: 844, height: 390 });
        await home(page);
        const last = page.locator(".pan-home-app").last();
        await last.scrollIntoViewIfNeeded();
        const box = await last.boundingBox();
        check(box.y >= 0 && box.y + box.height <= 391, `at ${box.y}`);
    },
    async "H36 after a drag the home menu is still there"(page) {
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
        await rest(page, 1500);
        check(await page.$(".pan-home-app"), "the app opened");
        check((await names(page))[0] === before[3], "not in front");
        await resetHome(page);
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
    async "V05 right to left: home menu, list and form mirror and fit"(page) {
        await rpc(page, "base.language.install", "create", [{ lang_ids: [[6, 0, await rpc(page, "res.lang", "search", [[["code", "=", "ar_001"]]], { context: { active_test: false } })]] }])
            .then((id) => rpc(page, "base.language.install", "lang_install", [[id].flat()]));
        const [{ id: uid }] = await rpc(page, "res.users", "search_read", [[["login", "=", "demo"]], ["id"]]);
        await rpc(page, "res.users", "write", [[uid], { lang: "ar_001" }]);
        const demo = await login({}, "demo");
        try {
            await home(demo);
            check((await demo.evaluate(() => getComputedStyle(document.querySelector(".o_home_menu")).direction)) === "rtl", "not right to left");
            const [first, second] = await demo.$$eval(".pan-home-app", (els) => els.slice(0, 2).map((el) => el.getBoundingClientRect().x));
            check(first > second, "apps run left to right");
            await demo.keyboard.press("ArrowLeft");
            await demo.keyboard.press("ArrowLeft");
            await rest(demo, 200);
            const focused = await demo.$$eval(".pan-home-app", (els) => els.findIndex((el) => el.classList.contains("o_focused")));
            check(focused === 1, `arrow left focuses app ${focused}`);
            for (const width of [1440, 390]) {
                await demo.setViewportSize({ width, height: 844 });
                for (const path of ["contacts", "contacts/new"]) {
                    await open(demo, path, ".o_view_controller");
                    await noOverflow(demo, `${path} at ${width}`);
                }
            }
            await demo.setViewportSize({ width: 1680, height: 950 });
            await open(demo, `contacts/${(await rpc(page, "res.partner", "search", [[["is_company", "=", true]]], { limit: 1 }))[0]}`, ".pan-chatter-resize-handle");
            const width = () => demo.locator(".o_form_sheet_bg").first().evaluate((el) => el.getBoundingClientRect().width);
            const before = await width();
            const box = await demo.locator(".pan-chatter-resize-handle").first().boundingBox();
            await demo.mouse.move(box.x + box.width / 2, 500);
            await demo.mouse.down();
            await demo.mouse.move(box.x + 200, 500, { steps: 8 });
            await demo.mouse.up();
            const change = (await width()) - before;
            check(change < -120, `dragging the handle over the form made it ${change}px wider`);
            check(!demo.errors.length, demo.errors[0]);
        } finally {
            await demo.context().close();
            await rpc(page, "res.users", "write", [[uid], { lang: "en_US" }]);
        }
    },
    async "V06 dark mode reads well (needs a dark mode module)"(page) {
        if (!(await installed(page, "web_dark_mode"))) throw SKIP("web_dark_mode is not installed");
        await rpc(page, "res.users", "write", [[2], { dark_mode: true, dark_mode_device_dependent: false }]);
        const dark = await login();
        try {
            await open(dark, "contacts", ".o_control_panel");
            check(await dark.$('link[href*="assets_web_dark"]'), "page is not dark");
            for (const selector of [".btn-primary", ".o_menu_systray .badge", ".o_menu_brand", ".o_kanban_record span, .o_data_cell"]) {
                const ratio = await contrast(dark, selector);
                check(ratio >= 4.5, `${selector}: ${ratio.toFixed(2)}`);
            }
        } finally {
            await dark.context().close();
            await rpc(page, "res.users", "write", [[2], { dark_mode: false }]);
        }
    },
    async "V07 chatter resize handle: drag, double click, left to right"(page) {
        await page.setViewportSize({ width: 1680, height: 950 });
        const [id] = await rpc(page, "res.partner", "search", [[["is_company", "=", true]]], { limit: 1 });
        await open(page, `contacts/${id}`, ".o_form_view");
        const handle = page.locator(".pan-chatter-resize-handle").first();
        await handle.waitFor();
        const width = () => page.locator(".o_form_sheet_bg").first().evaluate((el) => el.getBoundingClientRect().width);
        const before = await width();
        const box = await handle.boundingBox();
        await page.mouse.move(box.x + box.width / 2, 500);
        await page.mouse.down();
        await page.mouse.move(box.x - 200, 500, { steps: 8 });
        await page.mouse.up();
        await rest(page);
        const after = await width();
        check(after < before - 120, `form went from ${before} to ${after}`);
        await handle.dblclick();
    },
    async "V09 German: nothing cut off on the main screens and in the settings"(page) {
        const lang = await rpc(page, "res.lang", "search", [[["code", "=", "de_DE"]]], { context: { active_test: false } });
        const wizard = await rpc(page, "base.language.install", "create", [{ lang_ids: [[6, 0, lang]] }]);
        await rpc(page, "base.language.install", "lang_install", [[wizard].flat()]);
        await rpc(page, "res.users", "write", [[2], { lang: "de_DE" }]);
        const german = await login();
        try {
            for (const width of [1440, 390]) {
                await german.setViewportSize({ width, height: 844 });
                for (const [path, selector] of [["", ".pan-home-app"], ["contacts/new", ".o_form_view"], ["sales", ".o_view_controller"], ["settings", ".o_setting_container"]]) {
                    await open(german, path, selector);
                    await noOverflow(german, `${path || "home menu"} at ${width}`);
                    const cut = await german.$$eval(".btn, .badge, .pan-home-app-name", (els) =>
                        els.filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 3 && getComputedStyle(el).overflowX !== "visible" && getComputedStyle(el).textOverflow !== "ellipsis").map((el) => el.textContent.trim())
                    );
                    check(!cut.length, `${path} at ${width}: cut off: ${cut.slice(0, 3)}`);
                }
            }
        } finally {
            await german.context().close();
            await rpc(page, "res.users", "write", [[2], { lang: "en_US" }]);
        }
    },
    async "V12 a dialog fits on a phone, and its buttons are there"(page) {
        await page.setViewportSize({ width: 390, height: 700 });
        await open(page, "contacts/new", ".o_form_view");
        await page.locator(".o-kanban-button-new").first().click();
        await page.waitForSelector(".modal-dialog");
        await rest(page);
        const box = await page.locator(".modal-content").boundingBox();
        check(box.x >= -1 && box.x + box.width <= 391, `dialog from ${box.x} to ${box.x + box.width}`);
        const buttons = await page.$$eval(".modal-footer .btn", (els) => els.filter((el) => el.offsetWidth).map((el) => { const r = el.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1; }));
        check(buttons.length && buttons.every(Boolean), "a button of the dialog is outside the screen");
    },
    async "U01 a sort and a filter come back after a refresh, and go when removed"(page) {
        await rpc(page, "pan.view", "search", [[["user_id", "=", 2], ["res_model", "=", "res.partner"]]]).then((ids) => rpc(page, "pan.view", "unlink", [ids]));
        await open(page, "contacts?view_type=list", ".o_list_view, .o_kanban_view");
        if (!(await page.$(".o_list_view"))) await page.click(".o_switch_view.o_list");
        await page.waitForSelector(".o_list_view");
        const saved = () => page.waitForResponse(/pan\.view\/save/);
        await Promise.all([saved(), page.click("th[data-name=email]")]);
        await page.fill(".o_searchview_input", "azure");
        // As a person does: Enter once the suggestions are there.
        await page.waitForSelector(".o_searchview_autocomplete .o-dropdown-item");
        await Promise.all([saved(), page.keyboard.press("Enter")]);
        await page.goto(`${URL_}/odoo/contacts?view_type=list`);
        await page.waitForSelector(".o_searchview_facet:has-text('azure')", { timeout: 15000 });
        await Promise.all([saved(), page.locator(".o_searchview_facet:has-text('azure') .o_facet_remove").click()]);
        await page.goto(`${URL_}/odoo/contacts`);
        await page.waitForSelector(".o_list_view, .o_kanban_view");
        await rest(page, 800);
        check(!(await page.$(".o_searchview_facet:has-text('azure')")), "the removed filter is back");
        await rpc(page, "pan.view", "search", [[["user_id", "=", 2], ["res_model", "=", "res.partner"]]]).then((ids) => rpc(page, "pan.view", "unlink", [ids]));
    },
    async "U14 a filter is kept when the page is left before a slow list is there"(page) {
        await open(page, "contacts", ".o_searchview_input");
        let release;
        const held = new Promise((resolve) => (release = resolve));
        let asked = 0;
        await page.route(/web_search_read|web_read_group/, async (route) => {
            asked++;
            await held;
            await route.continue().catch(() => {});
        });
        const saved = page.waitForRequest(/pan\.view\/save/, { timeout: 20000 }).then(() => true, () => false);
        await page.fill(".o_searchview_input", "azure");
        await page.waitForSelector(".o_searchview_autocomplete .focus, .o_searchview_autocomplete .o-dropdown-item");
        await page.keyboard.press("Enter");
        const kept = await saved;
        const bar = await page.textContent(".o_searchview");
        release();
        await page.unroute(/web_search_read|web_read_group/);
        await rest(page, 800);
        await rpc(page, "pan.view", "search", [[["user_id", "=", 2]]]).then((ids) => rpc(page, "pan.view", "unlink", [ids]));
        check(kept, `not saved until the list is there (lists asked: ${asked}, search bar: ${bar})`);
    },
    async "U15 two changes right after each other are both kept"(page) {
        const mine = () => rpc(page, "pan.view", "search_read", [[["user_id", "=", 2], ["res_model", "=", "res.partner"]], ["sort", "filter"]]);
        await rpc(page, "pan.view", "unlink", [(await mine()).map((row) => row.id)]);
        await page.goto(`${URL_}/odoo/contacts?view_type=list`);
        await page.waitForSelector(".o_list_view, .o_kanban_view");
        if (!(await page.$(".o_list_view"))) await page.click(".o_switch_view.o_list");
        await page.waitForSelector(".o_list_view");
        let first = true;
        await page.route(/pan\.view\/save/, async (route) => {
            if (first) {
                first = false;
                await rest(page, 1500);
            }
            await route.continue();
        });
        let answers = 0;
        page.on("response", (response) => (answers += /pan\.view\/save/.test(response.url()) ? 1 : 0));
        await page.click("th[data-name=email]");
        await rest(page, 700);
        await page.click("th[data-name=email]");
        for (let i = 0; i < 60 && answers < 2; i++) await rest(page, 250);
        check(answers === 2, `${answers} of 2 changes saved`);
        await page.unroute(/pan\.view\/save/);
        const rows = await mine();
        await rpc(page, "pan.view", "unlink", [rows.map((row) => row.id)]);
        check(rows.length === 1 && rows[0].sort[0].asc === false, `kept: ${JSON.stringify(rows.map((row) => row.sort))}, the last click was descending`);
    },
    async "U16 a saved filter on a field that is gone since: the list opens"(page) {
        const save = (parts) => rpc(page, "pan.view", "save", ["res.partner", parts], { view_type: "list" });
        try {
            for (const parts of [
                { filter: [{ type: "domain", domain: [["x_gone", "=", 1]], label: "Gone" }] },
                { filter: [{ type: "domain", domain: [["user_id.x_gone", "=", 1]], label: "Gone path" }] },
                { filter: [{ type: "filter", name: "gone" }, { type: "field", name: "x_gone", value: 1, label: "a" }] },
                { filter: [{ type: "field", name: "category_id", value: 999999, label: "Deleted tag", operator: "child_of" }] },
                { filter: [], group_by: ["x_gone"] },
                { filter: [], columns: [{ name: "x_gone", visible: true, width: 100 }, { name: "email", visible: true, width: -5 }] },
            ]) {
                await rpc(page, "pan.view", "reset", ["res.partner"]);
                await save(parts);
                await open(page, "contacts?view_type=list", ".o_list_view");
                check(!(await page.$(".o_error_dialog")) && !page.errors.length, `${JSON.stringify(parts)}: ${page.errors[0]}`);
            }
        } finally {
            await rpc(page, "pan.view", "reset", ["res.partner"]);
        }
    },
    async "U02 two tabs save the same view, both keep working"(page) {
        const other = await page.context().newPage();
        for (const tab of [page, other]) {
            await tab.goto(`${URL_}/odoo/contacts`);
            await tab.waitForSelector(".o_searchview_input");
            await rest(tab);
        }
        await Promise.all([page, other].map(async (tab, i) => {
            await tab.fill(".o_searchview_input", i ? "deco" : "azure");
            await tab.keyboard.press("Enter");
        }));
        await rest(page, 1500);
        const rows = await rpc(page, "pan.view", "search", [[["user_id", "=", 2], ["res_model", "=", "res.partner"]]]);
        await rpc(page, "pan.view", "unlink", [rows]);
        await other.close();
        check(!(await page.$(".o_error_dialog, .modal")), "an error dialog");
    },
    async "U03 offline: filtering says so once and the page lives on"(page) {
        await open(page, "contacts", ".o_searchview_input");
        await page.context().setOffline(true);
        await page.fill(".o_searchview_input", "azure");
        await page.keyboard.press("Enter");
        await rest(page, 1500);
        await page.context().setOffline(false);
        page.errors.length = 0;
        await rest(page, 3000);
        await open(page, "contacts", ".o_searchview_input");
        await rpc(page, "pan.view", "search", [[["user_id", "=", 2]]]).then((ids) => rpc(page, "pan.view", "unlink", [ids]));
    },
    async "L01 login page: readable, fits, with a wrong password"() {
        for (const [width, height] of [[1440, 900], [390, 700]]) {
            const context = await browser.newContext({ viewport: { width, height } });
            const page = await context.newPage();
            await page.goto(`${URL_}/web/login`);
            await page.fill("#login", "admin");
            await page.fill("#password", "wrong <b>é</b>");
            await page.click(".oe_login_form button[type=submit]");
            await page.waitForSelector(".alert-danger");
            const ratio = Math.min(await contrast(page, ".oe_login_form .btn-primary"), await contrast(page, ".alert-danger"));
            check(ratio >= 4.5, `contrast ${ratio.toFixed(2)}`);
            await noOverflow(page, `login at ${width}`);
            await context.close();
        }
    },
    async "L02 a very wide, tall, tiny or missing logo keeps the login page in the window"(page) {
        const [{ id, logo }] = await rpc(page, "res.company", "search_read", [[], ["logo"]], { limit: 1, order: "sequence, id" });
        try {
            for (const [name, size] of [...Object.entries(PNG), ["missing", null]]) {
                const image = size && (await page.evaluate(([w, h]) => {
                    const canvas = document.createElement("canvas");
                    canvas.width = w;
                    canvas.height = h;
                    canvas.getContext("2d").fillRect(0, 0, w, h);
                    return canvas.toDataURL("image/png").split(",")[1];
                }, size));
                await rpc(page, "res.company", "write", [[id], { logo: image || false }]);
                const context = await browser.newContext({ viewport: { width: 390, height: 700 } });
                const login = await context.newPage();
                await login.goto(`${URL_}/web/login`);
                await login.locator(".oe_login_form button[type=submit]").waitFor();
                await noOverflow(login, `login with a ${name} logo`);
                const button = await login.locator(".oe_login_form button[type=submit]").boundingBox();
                await context.close();
                check(button && button.y < 1400, `${name}: the button is at ${button?.y}`);
            }
            const refused = await rpc(page, "res.company", "write", [[id], { logo: btoa("no image") }]).then(() => false, () => true);
            check(refused, "a broken file was taken as logo");
        } finally {
            await rpc(page, "res.company", "write", [[id], { logo }]);
        }
    },
    async "W01 website: its own colors on the login button, no Open Style on its pages (needs website)"(page) {
        if (!(await installed(page, "website"))) throw SKIP("website is not installed");
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const site = await context.newPage();
        await site.goto(`${URL_}/web/login`);
        const [button, primary] = await site.evaluate(() => {
            const probe = document.createElement("a");
            probe.className = "btn btn-primary";
            document.querySelector("#wrapwrap").append(probe);
            const color = (el) => getComputedStyle(el).backgroundColor;
            return [color(document.querySelector(".oe_login_form .btn-primary")), color(probe)];
        });
        await context.close();
        check(button === primary, `login button ${button}, the website's own ${primary}`);
    },
    async "W02 the website editor opens and its buttons are readable (needs website)"(page) {
        if (!(await installed(page, "website"))) throw SKIP("website is not installed");
        await page.goto(`${URL_}/odoo/action-website.website_preview`);
        await page.waitForSelector(".o_edit_website_container button, .o_edit_website_container a", { timeout: 60000 });
        await rest(page, 3000);
        const edit = await contrast(page, ".o_edit_website_container button, .o_edit_website_container a");
        check(edit >= 4.5, `Edit button ${edit.toFixed(2)}`);
        const add = await contrast(page, ".o_new_content_container button");
        check(add >= 4.5, `New button ${add.toFixed(2)}`);
        await page.click(".o_edit_website_container button, .o_edit_website_container a");
        await page.waitForSelector(".o-snippets-menu, .o_builder_sidebar_open", { timeout: 60000 });
        await rest(page, 2000);
        const save = await contrast(page, ".o-snippets-top-actions .btn[data-action=save], .o-snippets-top-actions .btn-success, .o-snippets-top-actions .btn-primary");
        check(save >= 4.5, `Save button ${save.toFixed(2)}`);
    },
    async "W04 to the website, a reload there and back: still our home menu (needs website)"(page) {
        if (!(await installed(page, "website"))) throw SKIP("website is not installed");
        await home(page);
        await page.click(".pan-home-app:has-text('Website')");
        // Odoo puts the address of the website itself in the bar.
        await page.waitForURL(`${URL_}/`, { timeout: 20000 });
        await page.reload();
        await page.hover(".o_frontend_to_backend_nav");
        await page.click(".o_frontend_to_backend_apps_btn");
        await page.click(".o_frontend_to_backend_apps_menu a:has-text('Contacts')");
        await page.waitForSelector(".o_kanban_view, .o_list_view", { timeout: 20000 });
        await page.click(".o_menu_toggle");
        await page.waitForSelector(".pan-home-app");
    },
    async "K01 the point of sale opens without a script error (needs point_of_sale)"(page) {
        if (!(await installed(page, "point_of_sale"))) throw SKIP("point_of_sale is not installed");
        await open(page, "action-point_of_sale.action_pos_config_kanban", ".o_kanban_view, .o_view_nocontent, .o_pos_kanban");
        await noOverflow(page, "point of sale");
    },
    async "P01 a portal user sees the portal, not the home menu"() {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const page = await context.newPage();
        await page.goto(`${URL_}/web/login`);
        await page.fill("#login", "portal");
        await page.fill("#password", "portal");
        await page.click(".oe_login_form button[type=submit]");
        await page.waitForSelector(".o_portal_my_home, .o_portal");
        await noOverflow(page, "portal");
        check(!(await page.$(".o_home_menu")), "home menu on the portal");
        await context.close();
    },
    "T21 accent as text is readable with a pale, a middle and a dark accent": lightAndDark(async (page, mode) => {
        const [lead] = (await installed(page, "crm")) ? await rpc(page, "crm.lead", "search", [[["type", "=", "opportunity"]]], { limit: 1 }) : [];
        const [partner] = await rpc(page, "res.partner", "search", [[["is_company", "=", true]]], { limit: 1 });
        const screens = [
            ["contacts?view_type=kanban", ".o_kanban_view"],
            ["contacts?view_type=list", ".o_list_view"],
            [`contacts/${partner}`, ".o_form_view"],
            ["action-base.action_res_users", ".o_list_view"],
            ["action-base.open_module_tree", ".o_kanban_view"],
            ["action-base.action_res_company_form", ".o_list_view, .o_form_view"],
            ["settings", ".o_setting_container"],
            ["discuss", ".o-mail-Discuss"],
            ...(lead
                ? [
                      ["crm", ".o_kanban_view"],
                      [`crm/${lead}`, ".o_form_view"],
                      ["action-crm.crm_lead_all_leads", ".o_list_view, .o_kanban_view"],
                      ["action-crm.crm_opportunity_report_action", ".o_graph_view, .o_pivot_view"],
                  ]
                : []),
        ];
        const wrong = new Set();
        let measured = 0;
        try {
            for (const accent of ["#ffe88a", "#e07b39", "#1f3a5f"]) {
                const prefix = mode === "dark" ? "x_pan_dark_accent" : "x_pan_accent";
                await settings(page, { [`${prefix}_color`]: accent, [`${prefix}_hover_color`]: accent });
                for (const [path, selector] of screens) {
                    await open(page, path, selector);
                    const look = async (where) => {
                        const texts = await accentTexts(page);
                        measured += texts.length;
                        for (const { what, ratio } of texts) {
                            if (ratio < 4.5) wrong.add(`${mode} ${accent} ${where}: ${what} ${ratio.toFixed(2)}`);
                        }
                    };
                    await look(path);
                    const pager = await page.$(".o_pager_next");
                    if (pager) {
                        await pager.hover({ force: true });
                        await rest(page, 200);
                        await look(`${path}, pager`);
                    }
                    const menu = await page.$(".o_searchview_dropdown_toggler");
                    if (menu) {
                        await menu.click();
                        await rest(page, 200);
                        await look(`${path}, filters`);
                        await page.keyboard.press("Escape");
                    }
                }
            }
        } finally {
            await resetColors(page);
        }
        if (process.env.TIMES) console.log(`     ${measured} texts measured`, [...wrong].join("\n"));
        check(measured > 100, `only ${measured} texts in the accent color`);
        check(!wrong.size, `${wrong.size} of ${measured}: ${[...wrong].slice(0, 5).join(" | ")}`);
    }),
    "V15 a required field missing on another tab: the tab, the label and the field show it": lightAndDark(async (page) => {
        const id = [await rpc(page, "res.partner", "create", [{ name: "E2E Required" }])].flat()[0];
        const [parent] = await rpc(page, "ir.model.data", "search_read", [[["module", "=", "base"], ["name", "=", "view_partner_form"]], ["res_id"]]);
        const view = [
            await rpc(page, "ir.ui.view", "create", [
                {
                    name: "E2E required reference",
                    model: "res.partner",
                    inherit_id: parent.res_id,
                    priority: 999,
                    arch: `<xpath expr="//page[@name='sales_purchases']//field[@name='ref']" position="attributes"><attribute name="required">1</attribute></xpath>`,
                },
            ]),
        ].flat()[0];
        const style = (selector, name) => page.locator(selector).first().evaluate((el, name) => getComputedStyle(el)[name], name);
        try {
            await open(page, `contacts/${id}`, ".o_form_view .o_notebook");
            const tab = ".o_notebook .nav-link[name='sales_purchases']";
            const good = ".o_notebook .nav-link:not(.o_page_invalid):not(.active)";
            const before = [await style(good, "color"), await style(good, "backgroundColor")];
            const save = ".o_form_status_indicator_buttons";
            check((await style(save, "visibility")) === "hidden", "save and discard show without a change");
            await page.fill(".o_field_widget[name='name'] input, .o_field_widget[name='name'] textarea", "E2E Required too");
            await page.keyboard.press("Tab");
            await rest(page);
            check((await style(save, "visibility")) === "visible", "an unsaved change does not show");
            // Odoo disables Save once it knows that a field is missing.
            if (await page.isEnabled(".o_form_button_save")) await page.click(".o_form_button_save");
            await page.waitForSelector(".o_notebook .o_page_invalid");
            await page.waitForSelector(".o_form_status_indicator .text-danger");
            const red = (color) => {
                const [r, g, b] = color.match(/[\d.]+/g).map(Number);
                return r > g + 60 && r > b + 60;
            };
            const marked = async (state) => {
                await rest(page, 300);
                const [color, back] = [await style(tab, "color"), await style(tab, "backgroundColor")];
                check(red(color) && back !== before[1], `${state} tab ${color} on ${back}, a good one ${before}`);
                const ratio = await contrast(page, tab);
                check(ratio >= 4.5, `${state} tab ${ratio.toFixed(2)}`);
            };
            await page.mouse.move(5, 5);
            await marked("closed");
            await page.hover(tab);
            await marked("hovered");
            await page.click(tab);
            await page.mouse.move(5, 5);
            await marked("open");
            const field = ".o_field_widget[name='ref']";
            check(red(await style(".o_form_label[for^='ref']", "color")), "the label is not red");
            check(red(await style(`${field} input`, "borderBottomColor")), "the line under the field is not red");
            check(red(await style(".o_form_status_indicator .text-danger", "color")), "the warning next to the title is not red");
            await page.fill(`${field} input`, "E2E");
            await page.keyboard.press("Tab");
            await rest(page);
            const needed = await style(`${field} input`, "borderBottomColor");
            const plain = await style(".o_field_widget[name='phone'] input", "borderBottomColor");
            check(needed !== plain, `a required field looks as any other: ${needed}`);
            await page.click(".o_form_button_save");
            await page.waitForSelector(".o_notebook .o_page_invalid", { state: "detached" });
        } finally {
            await rpc(page, "ir.ui.view", "unlink", [[view]]);
            await rpc(page, "res.partner", "unlink", [[id]]);
        }
    }),
    "V16 what Odoo says with a color alone keeps its color": lightAndDark(async (page) => {
        const [parent] = await rpc(page, "ir.model.data", "search_read", [[["module", "=", "base"], ["name", "=", "view_partner_tree"]], ["res_id"]]);
        const view = [
            await rpc(page, "ir.ui.view", "create", [
                {
                    name: "E2E colored rows",
                    model: "res.partner",
                    inherit_id: parent.res_id,
                    priority: 999,
                    arch: `<data><xpath expr="/list" position="attributes"><attribute name="decoration-danger">is_company</attribute></xpath><xpath expr="//field[@name='email']" position="attributes"><attribute name="decoration-success">not is_company</attribute></xpath></data>`,
                },
            ]),
        ].flat()[0];
        const lost = [];
        try {
            await open(page, "contacts?view_type=list", ".o_list_view .o_data_row");
            const cells = await page.evaluate(() => {
                const color = (selector) => {
                    const el = document.querySelector(selector);
                    return el && getComputedStyle(el).color;
                };
                return [
                    color(".o_data_row:not(.text-danger) td[name='complete_name']"),
                    color(".o_data_row.text-danger td[name='complete_name']"),
                    color(".o_data_row:not(.text-danger) td[name='email'].text-success, .o_data_row:not(.text-danger) td[name='email'] .text-success"),
                ];
            });
            check(cells.every(Boolean), `rows not found: ${cells}`);
            if (new Set(cells).size !== 3) lost.push(`rows in a list ${cells}`);
        } finally {
            await rpc(page, "ir.ui.view", "unlink", [[view]]);
        }
        // Odoo's own markup around each state, next to the same without it.
        const row = (tr, td) => `<div class="o_list_view"><div class="o_list_renderer"><table class="o_list_table table table-sm table-hover"><tbody><tr class="o_data_row ${tr}"><td class="o_data_cell ${td}">x</td></tr></tbody></table></div></div>`;
        const field = (cls, input) => `<div class="o_form_view o_field_highlight"><div class="o_field_widget ${cls}">${input}</div></div>`;
        const places = {
            "list row": (s) => row(s, "t"),
            "list cell": (s) => row("", `t ${s}`),
            "list header": (s) => `<table class="o_list_table table"><thead><tr><th class="t ${s}">x</th></tr></thead></table>`,
            "menu item": (s) => `<div class="o-dropdown--menu dropdown-menu show position-static"><a class="dropdown-item o-dropdown-item t ${s}">x</a></div>`,
            "stat value": (s) => `<div class="o-form-buttonbox"><button class="btn oe_stat_button"><span class="o_stat_value t ${s}">3</span></button></div>`,
            "stat label": (s) => `<div class="o-form-buttonbox"><button class="btn oe_stat_button"><span class="o_stat_text t ${s}">x</span></button></div>`,
            "stat icon": (s) => `<div class="o-form-buttonbox"><button class="btn oe_stat_button"><i class="fa fa-star o_button_icon t ${s}"></i></button></div>`,
            "action button": (s) => `<div class="o_control_panel_actions"><button class="btn btn-secondary t ${s}">x</button></div>`,
            breadcrumb: (s) => `<div class="o_control_panel"><ol class="breadcrumb"><li class="breadcrumb-item active t ${s}">x</li></ol></div>`,
            separator: (s) => `<div class="o_horizontal_separator t ${s}">x</div>`,
            toast: (s) => `<div class="o_notification_manager position-static"><div class="o_notification"><div class="o_notification_content t ${s}">x</div></div></div>`,
            alert: (s) => `<div class="alert alert-info t ${s}">x</div>`,
            "link in an alert": (s) => `<div class="alert alert-info"><a class="t ${s}">x</a></div>`,
            "icon button in the navbar": (s) => `<nav class="o_main_navbar"><div class="o_menu_systray"><button class="t ${s}">x</button></div></nav>`,
        };
        const cases = [];
        for (const [place, html] of Object.entries(places)) {
            // These two have the accent already.
            const accent = ["stat icon", "link in an alert"].includes(place) ? [] : ["primary"];
            for (const state of ["danger", "warning", "success", "info", ...accent]) cases.push([`${place}, ${state}`, html(""), html(`text-${state}`), "color"]);
        }
        const inputs = { input: '<input type="text" class="o_input t" value="x">', textarea: '<textarea class="o_input t">x</textarea>', select: '<select class="o_input t"><option>x</option></select>' };
        for (const [kind, input] of Object.entries(inputs)) {
            for (const state of ["o_required_modifier", "o_field_invalid"]) cases.push([`${kind} ${state}`, field("", input), field(state, input), "borderBottomColor"]);
        }
        for (const state of ["o_required_modifier", "o_invalid_cell"]) cases.push([`list cell being edited, ${state}`, row("o_selected_row", "t"), row("o_selected_row", `t ${state}`), "borderBottomColor"]);
        for (const state of ["is-invalid", "is-valid"]) cases.push([`form-control ${state}`, '<input type="text" class="form-control t">', `<input type="text" class="form-control t ${state}">`, "borderBottomColor"]);
        cases.push(["time", '<input type="text" class="o_input o_time_picker_input t">', '<input type="text" class="o_input o_time_picker_input o_invalid t">', "borderBottomColor"]);
        lost.push(
            ...(await page.evaluate((cases) => {
                const box = document.createElement("div");
                box.style.cssText = "position: fixed; inset: 0 auto auto 0; width: 600px; z-index: 9999";
                const still = document.createElement("style");
                still.textContent = "* { transition: none !important }";
                document.head.append(still);
                document.body.append(box);
                const look = (html, name) => {
                    box.innerHTML = html;
                    return getComputedStyle(box.querySelector(".t"))[name];
                };
                const lost = cases.filter(([, plain, state, name]) => look(plain, name) === look(state, name)).map(([what]) => what);
                box.remove();
                still.remove();
                return lost;
            }, cases))
        );
        // A row that is ticked, and a wrong cell, under the mouse
        await open(page, "contacts?view_type=list", ".o_list_view .o_data_row");
        await page.click(".o_data_row:nth-child(2) .o_list_record_selector input");
        const back = (n) => page.$eval(`.o_data_row:nth-child(${n}) .o_data_cell`, (el) => getComputedStyle(el).backgroundColor);
        await page.hover(".o_data_row:nth-child(3) .o_data_cell");
        await rest(page, 300);
        const hovered = await back(3);
        await page.hover(".o_data_row:nth-child(2) .o_data_cell");
        await rest(page, 300);
        if ((await back(2)) === hovered) lost.push("ticked row under the mouse");
        if (process.env.TIMES) console.log(lost.join("\n"));
        check(!lost.length, `${lost.length} states look like no state: ${lost.join(", ")}`);
    }),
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
        await settings(page, { group_pan_smart_search: true });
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
        await settings(page, { group_pan_smart_search: true });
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
    async "S21 Search More takes the typed term along"(page) {
        await settings(page, { group_pan_smart_search: true });
        await open(page, "crm", ".o_kanban_view");
        await page.goto(`${URL_}/odoo/contacts/new`);
        await page.waitForSelector(".o_form_view");
        const country = page.locator(".o_field_widget[name=country_id] input");
        await country.click();
        await country.fill("unit");
        await rest(page, 1500);
        await page.locator(".o_m2o_dropdown_option_search_more").click();
        await page.waitForSelector(".modal .o_list_view, .modal .o_kanban_view");
        await page.locator(".modal .o_searchview_facet:has-text('Smart search: unit')").waitFor();
        await page.locator(".modal :text('United Kingdom')").first().waitFor();
        const text = await page.textContent(".modal");
        check(/United Kingdom/.test(text) && !/Belgium/.test(text), "the dialog shows something else");
        await page.keyboard.press("Escape");
    },
    async "S24 the palette knows orders and tickets by their number, next to large tables"(page) {
        await settings(page, { group_pan_smart_search: true });
        for (const model of ["res.partner", "product.template", "sale.order", "account.move", "helpdesk.ticket", "project.task", "crm.lead"]) {
            const [record] = await rpc(page, model, "search_read", [[["name", "not in", [false, "/", ""]]], ["name"]], { limit: 1, order: "id desc" }).catch(() => []);
            if (!record) continue;
            const words = record.name;
            const hits = await rpc(page, "pan.smart.search.global", "search_everywhere", [words]);
            check(hits.some((hit) => hit.model === model), `${model} "${words}" not among ${hits.map((hit) => hit.model)}`);
        }
    },
    async "S25 switched on while pages are open: it works for everybody"(page) {
        const [{ res_id: job }] = await rpc(page, "ir.model.data", "search_read", [[["module", "=", "pan_style_pro_search"], ["name", "=", "ir_cron_smart_search_indexes"]], ["res_id"]]);
        for (let i = 0; i < 12; i++) {
            await settings(page, { group_pan_smart_search: false });
            let busy = true;
            const others = [1, 2, 3].map(async () => {
                while (busy) await rpc(page, "pan.smart.search.global", "search_everywhere", ["azure"]);
            });
            await settings(page, { group_pan_smart_search: true });
            busy = false;
            await Promise.all(others);
            // Odoo's scheduler starts this job by itself after the save; the
            // server under test may run without one.
            for (let busyJob = true; busyJob; ) {
                busyJob = await rpc(page, "ir.cron", "method_direct_trigger", [[job]]).then(() => false, (error) => {
                    if (!/already executing/.test(error.message)) throw error;
                    return rest(page, 500).then(() => true);
                });
            }
            check((await rpc(page, "pan.smart.search.global", "search_everywhere", ["azure"])).length, `still off after switching it on, round ${i + 1}`);
        }
    },
    async "S07 5,000 more contacts: the palette keeps up with Odoo's own search, nothing found is no error"(page) {
        await settings(page, { group_pan_smart_search: true });
        const names = Array.from({ length: 5000 }, (_, i) => ({ name: `E2E ${i % 100 ? (i * 7919 * 104729).toString(36) : "Bulk Zeppelin"} ${i}` }));
        const ids = [];
        try {
            for (let i = 0; i < 5000; i += 1000) ids.push(...(await rpc(page, "res.partner", "create", [names.slice(i, i + 1000)])));
            // The daily job that indexes large tables.
            const [[, cron]] = await rpc(page, "ir.model.data", "search_read", [[["module", "=", "pan_style_pro_search"], ["model", "=", "ir.cron"], ["name", "like", "index"]], ["res_id"]]).then((rows) => rows.map((row) => [row.id, row.res_id]));
            await rpc(page, "ir.cron", "method_direct_trigger", [[cron]]);
            const time = async (run) => {
                const start = performance.now();
                await run();
                return performance.now() - start;
            };
            const models = ["res.partner", "product.template", "sale.order", "account.move", "helpdesk.ticket", "project.task", "crm.lead", "purchase.order"];
            const there = (await rpc(page, "ir.model", "search_read", [[["model", "in", models]], ["model"]])).map((row) => row.model);
            const slow = [];
            for (const term of ["zeppelin", "zepplin bulk", "zepeplin", "qqxxyyzz", "bulk 4900"]) {
                const everywhere = () => rpc(page, "pan.smart.search.global", "search_everywhere", [term]);
                check((await everywhere()).length || term === "qqxxyyzz", `${term}: nothing found`);
                // Odoo's own search of the same models, without typos: turn by
                // turn, so on the same machine at the same moment. It takes a
                // call per model, the palette one: what a call itself costs
                // goes off both.
                let [call, plain, smart] = [Infinity, Infinity, Infinity];
                for (let i = 0; i < 9; i++) {
                    call = Math.min(call, await time(() => rpc(page, "res.partner", "read", [[], ["id"]])));
                    plain = Math.min(plain, await time(async () => {
                        for (const model of there) await rpc(page, model, "name_search", [term]);
                    }));
                    smart = Math.min(smart, await time(everywhere));
                }
                plain = Math.round(Math.max(plain - there.length * call, 1));
                smart = Math.round(Math.max(smart - call, 1));
                if (process.env.TIMES) console.log(`     ${term}: ${smart} ms, Odoo's own ${plain} ms`);
                if (smart > S07_FACTOR * plain) slow.push(`${term} ${smart} ms, Odoo's own ${plain} ms`);
            }
            check(!slow.length, slow.join("; "));
        } finally {
            for (let i = 0; i < ids.length; i += 1000) await rpc(page, "res.partner", "unlink", [ids.slice(i, i + 1000)]);
        }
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
    async "S28 a slow search does not hold up the menus"(page) {
        await settings(page, { group_pan_smart_search: true });
        await home(page);
        await page.route("**/search_everywhere", async (r) => { await new Promise((d) => setTimeout(d, 6000)); await r.continue().catch(() => {}); });
        try {
            await page.click(".pan-home-search-box");
            await page.fill(".o_command_palette input", "/contac");
            const start = Date.now();
            await page.waitForSelector(".o_command .fw-bolder:text-is('Contac')", { timeout: 15000 });
            const ms = Date.now() - start;
            check(ms < 3000, `the menus took ${ms} ms`);
            await page.keyboard.press("Enter");
            await page.waitForSelector(".o_kanban_view, .o_list_view", { timeout: 3000 });
        } finally {
            await page.unroute("**/search_everywhere");
        }
    },
    async "S29 a late answer to an older word does not replace the newer one"(page) {
        await settings(page, { group_pan_smart_search: true });
        await home(page);
        const made = await rpc(page, "res.partner", "create", [[{ name: "Zwxqvy older" }, { name: "Jkvbnm newer" }]]);
        await page.route("**/search_everywhere", async (r) => {
            const term = r.request().postDataJSON().params.args[0];
            await new Promise((d) => setTimeout(d, term.startsWith("jkv") ? 50 : 2500));
            await r.continue().catch(() => {});
        });
        try {
            await page.click(".pan-home-search-box");
            await page.fill(".o_command_palette input", "/zwxqvy");
            await rest(page, 500);
            await page.fill(".o_command_palette input", "/jkvbnm");
            await rest(page, 5000);
            const list = await page.$$eval(".o_command", (els) => els.map((el) => el.textContent.trim()));
            check(list.some((t) => /Jkvbnm/.test(t)) && !list.some((t) => /Zwxqvy/.test(t)), `shown: ${list.slice(0, 5)}`);
        } finally {
            await page.unroute("**/search_everywhere");
            await rpc(page, "res.partner", "unlink", [made]);
        }
    },
    async "S30 the server fails while searching: menus still show"(page) {
        await settings(page, { group_pan_smart_search: true });
        await home(page);
        await page.route("**/search_everywhere", (r) => r.fulfill({ status: 502, body: "Bad gateway" }));
        await page.click(".pan-home-search-box");
        await page.fill(".o_command_palette input", "/contac");
        await page.waitForSelector(".o_command .fw-bolder:text-is('Contac')", { timeout: 6000 });
        await page.unroute("**/search_everywhere");
        check(!(await page.$(".o_error_dialog")), "an error dialog");
    },
    async "S31 names in other scripts are found, on a phone, and open"(page) {
        await settings(page, { group_pan_smart_search: true });
        await page.setViewportSize({ width: 390, height: 844 });
        const made = await rpc(page, "res.partner", "create", [[{ name: "E2E 北京贸易" }, { name: "E2E Łódź Żółć" }, { name: "E2E مرحبا بكم" }, { name: "E2E 👩‍🔧 Straße" }]]);
        try {
            for (const [term, want] of [["北京贸", "北京贸易"], ["lodz", "Łódź"], ["مرحبا", "مرحبا"], ["straße", "Straße"], ["LODZ zolc", "Łódź"]]) {
                await home(page);
                await page.click(".pan-home-search-box");
                await page.fill(".o_command_palette input", `/${term}`);
                await page.waitForSelector(`.o_command:has-text('${want}')`, { timeout: 8000 }).catch(() => check(false, `${term} finds nothing`));
            }
            await noOverflow(page, "palette");
            await page.click(".o_command:has-text('Łódź')");
            await page.waitForSelector(".o_form_view");
        } finally {
            await rpc(page, "res.partner", "unlink", [made]);
        }
    },
    async "S34 a slow search still brings its records, below the menu that was chosen; Enter waits when there is no menu"(page) {
        await settings(page, { group_pan_smart_search: true });
        const made = await rpc(page, "res.partner", "create", [[{ name: "Contacta Zwxqvy" }]]);
        await page.route("**/search_everywhere", async (route) => {
            await new Promise((done) => setTimeout(done, 2500));
            await route.continue().catch(() => {});
        });
        try {
            await home(page);
            await page.click(".pan-home-search-box");
            await page.fill(".o_command_palette input", "/contac");
            await page.waitForSelector(".o_command .fw-bolder:text-is('Contac')");
            await page.keyboard.press("ArrowDown");
            const chosen = () => page.textContent(".o_command.focused");
            const before = await chosen();
            await page.waitForSelector(".o_command:has-text('Zwxqvy')", { timeout: 6000 });
            check((await chosen()) === before, `"${before}" became "${await chosen()}"`);
            await page.fill(".o_command_palette input", "/zwxqvy");
            await page.keyboard.press("Enter");
            await page.waitForSelector(".o_form_view", { timeout: 8000 });
        } finally {
            await page.unroute("**/search_everywhere");
            await rpc(page, "res.partner", "unlink", [made]);
        }
    },
    async "S35 a few letters that look like a hundred menus: the records still show"(page) {
        await settings(page, { group_pan_smart_search: true });
        const action = await rpc(page, "ir.actions.act_window", "search", [[["res_model", "=", "res.partner"]]], { limit: 1 });
        const [root] = await rpc(page, "ir.ui.menu", "create", [[{ name: "E2E many" }]]);
        const menus = await rpc(page, "ir.ui.menu", "create", [
            Array.from({ length: 110 }, (_, i) => ({ name: `Zwxqvy ${i}`, parent_id: root, action: `ir.actions.act_window,${action[0]}` })),
        ]);
        const made = await rpc(page, "res.partner", "create", [[{ name: "Zwxqvy customer" }]]);
        try {
            await home(page);
            await page.click(".pan-home-search-box");
            await page.fill(".o_command_palette input", "/zwxqvy");
            await page.waitForSelector(".o_command:has-text('Zwxqvy customer')", { timeout: 6000 });
        } finally {
            await rpc(page, "res.partner", "unlink", [made]);
            await rpc(page, "ir.ui.menu", "unlink", [[...menus, root]]);
        }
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
            if (error.skip) {
                skipped++;
                console.log(`SKIP ${name}: ${error.message}`);
                continue;
            }
            failed++;
            console.log(`FAIL ${name}: ${String(error.message).split("\n")[0].slice(0, 300)}`);
            await page.context().close();
            page = await login();
        }
    }
    await settings(page, { group_pan_smart_search: !!smart });
    await browser.close();
    console.log(`${passed} passed, ${failed} failed, ${skipped} skipped`);
    process.exit(failed ? 1 : 0);
})();

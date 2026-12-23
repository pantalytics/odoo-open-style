/** @odoo-module **/

import { registry } from "@web/core/registry";
import { session } from "@web/session";

const PAN_TOKEN_MAP = {
    accent_color: "--pan-accent",
    accent_hover_color: "--pan-accent-hover",
    bg_color: "--pan-bg",
    bg_secondary_color: "--pan-bg-secondary",
    text_color: "--pan-text",
    text_secondary_color: "--pan-text-secondary",
    border_color: "--pan-border",
    border_strong_color: "--pan-border-strong",
    navbar_bg_color: "--pan-navbar-bg",
    navbar_border_color: "--pan-navbar-border",
};

/** [r, g, b, alpha] of a CSS colour, or null when the browser does not know it. */
function parseColor(value) {
    if (!value || !CSS.supports("color", value)) {
        return null;
    }
    const probe = document.createElement("span");
    probe.style.color = value;
    document.documentElement.append(probe);
    const channels = getComputedStyle(probe).color.match(/[\d.]+/g);
    probe.remove();
    return channels?.length >= 3 ? [...channels.slice(0, 3).map(Number), Number(channels[3] ?? 1)] : null;
}

/** A see-through colour as it looks on another. */
function blend([r, g, b, alpha], back) {
    return [r, g, b].map((channel, i) => channel * alpha + back[i] * (1 - alpha));
}

function luminance(rgb) {
    const [r, g, b] = rgb.map((channel) => {
        const c = channel / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one, other) {
    const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b);
    return (light + 0.05) / (dark + 0.05);
}

/** White or the brand's dark teal: whichever reads best on the colour. */
export function accentForeground(rgb) {
    const onWhite = contrast(rgb, [255, 255, 255]);
    return onWhite >= 4.5 || onWhite >= contrast(rgb, [0, 29, 33]) ? "#ffffff" : "#001d21";
}

/**
 * Is this page drawn with the dark stylesheet? Asked of the stylesheet
 * itself: a color_scheme cookie left behind by Odoo Enterprise says "dark"
 * on a Community that has no dark mode, and white text on white is no page.
 */
function isDarkMode() {
    return !!document.querySelector('link[href*="assets_web_dark"]');
}

const panStyleService = {
    start() {
        const style = isDarkMode() ? session.pan_style_dark : session.pan_style;
        if (!style) return;

        const root = document.documentElement;
        for (const [key, cssVar] of Object.entries(PAN_TOKEN_MAP)) {
            const value = style[key];
            // A custom property takes any text, and a colour that is none
            // would blank every rule that reads it.
            if (!value || !CSS.supports("color", value)) {
                continue;
            }
            // A see-through accent, saved before the settings refused it,
            // leaves buttons no fill to read their text on.
            if (key.startsWith("accent") && parseColor(value)?.[3] < 1) {
                continue;
            }
            root.style.setProperty(cssVar, value);
        }
        // What the page draws with now: the setting, or the default.
        const color = (cssVar) => parseColor(getComputedStyle(root).getPropertyValue(cssVar).trim());

        // Tints (hover, active, focus rings) and the text on an accent fill
        // follow a custom accent too. The hover colour is a setting of its
        // own, so its text is chosen on its own.
        const accent = color("--pan-accent").slice(0, 3);
        const hover = color("--pan-accent-hover").slice(0, 3);
        root.style.setProperty("--pan-accent-rgb", accent.join(", "));
        root.style.setProperty("--pan-accent-foreground", accentForeground(accent));
        root.style.setProperty("--pan-accent-hover-foreground", accentForeground(hover));

        // The menu is on the navbar's colour, not the page's: a dark navbar
        // on a light page needs light text.
        const page = blend(color("--pan-bg"), [255, 255, 255]);
        const navbar = blend(color("--pan-navbar-bg"), page);
        const readable = accentForeground(navbar);
        for (const [cssVar, source] of [
            ["--pan-navbar-text", "--pan-text"],
            ["--pan-navbar-text-secondary", "--pan-text-secondary"],
            ["--pan-navbar-active", "--pan-accent"],
        ]) {
            if (contrast(blend(color(source), navbar), navbar) < 4.5) {
                root.style.setProperty(cssVar, readable);
            }
        }
    },
};

registry.category("services").add("pan_style", panStyleService);

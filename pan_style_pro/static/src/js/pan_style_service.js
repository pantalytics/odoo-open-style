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

/** [r, g, b] of a CSS colour, or null when the browser does not know it. */
function parseColor(value) {
    if (!value || !CSS.supports("color", value)) {
        return null;
    }
    const probe = document.createElement("span");
    probe.style.color = value;
    document.documentElement.append(probe);
    const channels = getComputedStyle(probe).color.match(/[\d.]+/g);
    probe.remove();
    return channels?.length >= 3 ? channels.slice(0, 3).map(Number) : null;
}

function luminance(rgb) {
    const [r, g, b] = rgb.map((channel) => {
        const c = channel / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** White or the brand's dark teal: whichever reads best on the accent. */
export function accentForeground(rgb) {
    const accent = luminance(rgb);
    const onWhite = 1.05 / (accent + 0.05);
    const onDark = (accent + 0.05) / (luminance([0, 29, 33]) + 0.05);
    return onWhite >= 4.5 || onWhite >= onDark ? "#ffffff" : "#001d21";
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
            if (value && CSS.supports("color", value)) {
                root.style.setProperty(cssVar, value);
            }
        }
        // Tints (hover, active, focus rings) and the text on an accent fill
        // follow a custom accent too.
        const accent = parseColor(style.accent_color);
        if (accent) {
            root.style.setProperty("--pan-accent-rgb", accent.join(", "));
            root.style.setProperty("--pan-accent-foreground", accentForeground(accent));
        }
    },
};

registry.category("services").add("pan_style", panStyleService);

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

// Valid as a color, but what it is depends on where it stands (inherit,
// currentcolor, var(--x)): stored in a token it empties that token or refers to
// something that is not there.
const NO_COLOR_OF_ITS_OWN = /^(inherit|initial|unset|revert|revert-layer)$|currentcolor|\b(var|env|attr|if)\(/i;

/** [r, g, b, alpha] of a CSS colour, or null when it is none of its own. */
function parseColor(value) {
    value = String(value || "").trim();
    if (!value || NO_COLOR_OF_ITS_OWN.test(value) || !CSS.supports("color", value)) {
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
 * The colour itself where it reads (4.5:1) on all these backgrounds, else the
 * nearest shade of it that does: darker on a light page, lighter on a dark one.
 */
export function readableShade(rgb, backgrounds) {
    const back = backgrounds.map(luminance);
    const lightest = backgrounds[back.indexOf(Math.max(...back))];
    const darkest = backgrounds[back.indexOf(Math.min(...back))];
    const middle = lightest.map((channel, i) => (channel + darkest[i]) / 2);
    const end = accentForeground(middle) === "#ffffff" ? [255, 255, 255] : [0, 29, 33];
    for (let step = 0; step < 50; step++) {
        const shade = blend([...end, step / 50], rgb).map(Math.round);
        if (backgrounds.every((background) => contrast(shade, background) >= 4.5)) {
            return shade;
        }
    }
    return end;
}

/**
 * Is this page drawn with the dark stylesheet? Asked of the stylesheet
 * itself: a color_scheme cookie left behind by Odoo Enterprise says "dark"
 * on a Community that has no dark mode, and white text on white is no page.
 */
function isDarkMode() {
    return !!document.querySelector('link[href*="assets_web_dark"]');
}

function applyColors(style) {
    const root = document.documentElement;
    for (const [key, cssVar] of Object.entries(PAN_TOKEN_MAP)) {
        const value = style[key];
        // A custom property takes any text, and a colour that is none
        // would blank every rule that reads it.
        const parsed = parseColor(value);
        if (!parsed) {
            continue;
        }
        // A see-through accent, saved before the settings refused it,
        // leaves buttons no fill to read their text on.
        if (key.startsWith("accent") && parsed[3] < 1) {
            continue;
        }
        root.style.setProperty(cssVar, value.trim());
    }
    // What the page draws with now: the setting, or the default. Without
    // our stylesheet there is neither: black on white.
    const color = (cssVar) =>
        parseColor(getComputedStyle(root).getPropertyValue(cssVar)) || (/bg(-|$)/.test(cssVar) ? [255, 255, 255, 1] : [0, 0, 0, 1]);

    // Tints (hover, active, focus rings) and the text on an accent fill
    // follow a custom accent too. The hover colour is a setting of its
    // own, so its text is chosen on its own.
    const accent = color("--pan-accent").slice(0, 3);
    const hover = color("--pan-accent-hover").slice(0, 3);
    root.style.setProperty("--pan-accent-rgb", accent.join(", "));
    root.style.setProperty("--pan-accent-foreground", accentForeground(accent));
    root.style.setProperty("--pan-accent-hover-foreground", accentForeground(hover));

    const page = blend(color("--pan-bg"), [255, 255, 255]);
    // The accent as text: on the page, on the grey around it and, in dark
    // mode, on the grey Odoo keeps for its views (Bootstrap's secondary
    // background), each also under the strongest tint of the accent that such
    // text stands on.
    const surfaces = [page, blend(color("--pan-bg-secondary"), page)];
    if (isDarkMode()) {
        surfaces.push(blend(color("--secondary-bg"), page));
    }
    const tinted = (tint, alpha, backs) => backs.flatMap((back) => [back, blend([...tint, alpha], back)]);
    root.style.setProperty("--pan-accent-text", `rgb(${readableShade(accent, tinted(accent, 0.12, surfaces)).join(", ")})`);
    root.style.setProperty("--pan-accent-text-hover", `rgb(${readableShade(hover, tinted(accent, 0.18, surfaces)).join(", ")})`);

    // The menu is on the navbar's colour, not the page's: a dark navbar
    // on a light page needs light text.
    const navbar = blend(color("--pan-navbar-bg"), page);
    const readable = accentForeground(navbar);
    for (const [cssVar, source] of [
        ["--pan-navbar-text", "--pan-text"],
        ["--pan-navbar-text-secondary", "--pan-text-secondary"],
    ]) {
        if (contrast(blend(color(source), navbar), navbar) < 4.5) {
            root.style.setProperty(cssVar, readable);
        }
    }
    // The open entry stands on a tint of the accent.
    root.style.setProperty("--pan-navbar-active", `rgb(${readableShade(accent, tinted(accent, 0.12, [navbar])).join(", ")})`);
}

const panStyleService = {
    start() {
        // Colours are never a reason for a blank page: on an error the page
        // keeps the stylesheet's own.
        try {
            const style = isDarkMode() ? session.pan_style_dark : session.pan_style;
            if (style) {
                applyColors(style);
            }
        } catch (error) {
            const root = document.documentElement;
            for (const name of [...root.style].filter((name) => name.startsWith("--pan-"))) {
                root.style.removeProperty(name);
            }
            console.error("pan_style: the colors could not be applied", error);
        }
    },
};

registry.category("services").add("pan_style", panStyleService);

import re

from odoo import fields, models
from odoo.exceptions import AccessError, ValidationError

PAN_DEFAULTS = {
    # Light mode — brand guide: pantalytics-brand/src/pages/kleuren.astro
    "pan_style_pro.accent_color": "#5b58d8",
    "pan_style_pro.accent_hover_color": "#4a47c4",
    "pan_style_pro.bg_color": "#ffffff",
    "pan_style_pro.bg_secondary_color": "#f4f5f7",
    "pan_style_pro.text_color": "#001d21",
    "pan_style_pro.text_secondary_color": "rgba(0, 29, 33, 0.6)",
    "pan_style_pro.border_color": "rgba(0, 0, 0, 0.08)",
    "pan_style_pro.border_strong_color": "rgba(0, 0, 0, 0.15)",
    "pan_style_pro.navbar_bg_color": "#ffffff",
    "pan_style_pro.navbar_border_color": "rgba(0, 0, 0, 0.08)",
    # Dark mode — brand guide: pantalytics-brand/src/pages/kleuren.astro
    "pan_style_pro.dark_accent_color": "#9b99ff",
    "pan_style_pro.dark_accent_hover_color": "#7370ff",
    "pan_style_pro.dark_bg_color": "#001d21",
    "pan_style_pro.dark_bg_secondary_color": "#002328",
    "pan_style_pro.dark_text_color": "#ffffff",
    "pan_style_pro.dark_text_secondary_color": "rgba(255, 255, 255, 0.6)",
    "pan_style_pro.dark_border_color": "rgba(255, 255, 255, 0.1)",
    "pan_style_pro.dark_border_strong_color": "rgba(255, 255, 255, 0.2)",
    "pan_style_pro.dark_navbar_bg_color": "#001d21",
    "pan_style_pro.dark_navbar_border_color": "rgba(255, 255, 255, 0.1)",
}

# What a colour setting takes: #rgb, #rrggbb, with or without alpha, or
# rgb()/rgba()/hsl()/hsla() with three or four numbers, white, black or
# transparent. A stylesheet variable accepts any text, so a typo would blank
# every rule that reads it.
_NUMBER = r"(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)%?"
_COLOR = re.compile(
    r"#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|white|black|transparent"
    rf"|(?:rgb|hsl)a?\(\s*{_NUMBER}(?:(?:\s*,\s*{_NUMBER}){{2,3}}|(?:\s+{_NUMBER}){{2}}(?:\s*/\s*{_NUMBER})?)\s*\)",
    re.IGNORECASE,
)
# The accents are fills with text on them, so they have to be solid.
_SOLID = {f"pan_style_pro.{name}" for name in ("accent_color", "accent_hover_color", "dark_accent_color", "dark_accent_hover_color")}


def _is_see_through(value):
    """Has this colour (one that _COLOR takes) an alpha below 1?"""
    value = value.lower()
    if value.startswith("#"):
        return {5: value[-1:], 9: value[-2:]}.get(len(value), "f").strip("f") != ""
    if "(" not in value:
        return value == "transparent"
    channels = re.findall(r"[\d.]+%?", value)
    if len(channels) < 4:
        return False
    alpha = channels[3]
    try:
        return float(alpha.rstrip("%")) < (100 if alpha.endswith("%") else 1)
    except ValueError:
        return True


class ResConfigSettings(models.TransientModel):
    _inherit = "res.config.settings"

    x_pan_has_dark_mode = fields.Boolean(
        string="Dark mode available",
        compute="_compute_x_pan_has_dark_mode",
        help="Community has no dark mode of its own: only with Enterprise or a dark mode module do the dark colors show.",
    )

    def _compute_x_pan_has_dark_mode(self):
        # web itself always answers "light"; a module that brings a dark mode
        # overrides that.
        overrides = [cls for cls in type(self.env["ir.http"]).mro() if "color_scheme" in vars(cls)]
        self.x_pan_has_dark_mode = len(overrides) > 1

    def set_values(self):
        get_param = self.env["ir.config_parameter"].sudo().get_param
        for key in PAN_DEFAULTS:
            name = f"x_{key.replace('pan_style_pro.', 'pan_')}"
            value = (self[name] or "").strip()
            # Only what is typed now: an old value must not stand in the way of
            # saving another app's settings.
            if not value or value == get_param(key):
                continue
            if not _COLOR.fullmatch(value):
                raise ValidationError(
                    self.env._(
                        "%(setting)s: \"%(value)s\" is not a color. Use #5b58d8 or rgba(0, 0, 0, 0.1).",
                        setting=self._fields[name]._description_string(self.env),
                        value=value,
                    )
                )
            if key in _SOLID and _is_see_through(value):
                raise ValidationError(
                    self.env._(
                        "%(setting)s: \"%(value)s\" is see-through. Use a solid color, such as #5b58d8.",
                        setting=self._fields[name]._description_string(self.env),
                        value=value,
                    )
                )
        super().set_values()

    def action_pan_reset_colors(self):
        if not (self.env.su or self.env.user.has_group("base.group_system")):
            raise AccessError(self.env._("Only an administrator can change these settings."))
        set_param = self.env["ir.config_parameter"].sudo().set_param
        for key, default in PAN_DEFAULTS.items():
            set_param(key, default)
        return {
            "type": "ir.actions.act_window",
            "res_model": "res.config.settings",
            "view_mode": "form",
            "target": "inline",
            "context": {"module": "pan_style_pro"},
        }

    # ── Light mode ──────────────────────────────────────────────────────────

    x_pan_accent_color = fields.Char(
        string="Accent Color",
        config_parameter="pan_style_pro.accent_color",
        default="#5b58d8",
    )
    x_pan_accent_hover_color = fields.Char(
        string="Accent Hover Color",
        config_parameter="pan_style_pro.accent_hover_color",
        default="#4a47c4",
    )
    x_pan_bg_color = fields.Char(
        string="Background Color",
        config_parameter="pan_style_pro.bg_color",
        default="#ffffff",
    )
    x_pan_bg_secondary_color = fields.Char(
        string="Secondary Background",
        config_parameter="pan_style_pro.bg_secondary_color",
        default="#f4f5f7",
    )
    x_pan_text_color = fields.Char(
        string="Text Color",
        config_parameter="pan_style_pro.text_color",
        default="#001d21",
    )
    x_pan_text_secondary_color = fields.Char(
        string="Secondary Text Color",
        config_parameter="pan_style_pro.text_secondary_color",
        default="rgba(0, 29, 33, 0.6)",
    )
    x_pan_border_color = fields.Char(
        string="Border Color",
        config_parameter="pan_style_pro.border_color",
        default="rgba(0, 0, 0, 0.08)",
    )
    x_pan_border_strong_color = fields.Char(
        string="Strong Border Color",
        config_parameter="pan_style_pro.border_strong_color",
        default="rgba(0, 0, 0, 0.15)",
    )
    x_pan_navbar_bg_color = fields.Char(
        string="Navbar Background",
        config_parameter="pan_style_pro.navbar_bg_color",
        default="#ffffff",
    )
    x_pan_navbar_border_color = fields.Char(
        string="Navbar Border",
        config_parameter="pan_style_pro.navbar_border_color",
        default="rgba(0, 0, 0, 0.08)",
    )

    # ── Dark mode ───────────────────────────────────────────────────────────

    x_pan_dark_accent_color = fields.Char(
        string="Dark Accent Color",
        config_parameter="pan_style_pro.dark_accent_color",
        default="#9b99ff",
    )
    x_pan_dark_accent_hover_color = fields.Char(
        string="Dark Accent Hover Color",
        config_parameter="pan_style_pro.dark_accent_hover_color",
        default="#7370ff",
    )
    x_pan_dark_bg_color = fields.Char(
        string="Dark Background Color",
        config_parameter="pan_style_pro.dark_bg_color",
        default="#001d21",
    )
    x_pan_dark_bg_secondary_color = fields.Char(
        string="Dark Secondary Background",
        config_parameter="pan_style_pro.dark_bg_secondary_color",
        default="#002328",
    )
    x_pan_dark_text_color = fields.Char(
        string="Dark Text Color",
        config_parameter="pan_style_pro.dark_text_color",
        default="#ffffff",
    )
    x_pan_dark_text_secondary_color = fields.Char(
        string="Dark Secondary Text Color",
        config_parameter="pan_style_pro.dark_text_secondary_color",
        default="rgba(255, 255, 255, 0.6)",
    )
    x_pan_dark_border_color = fields.Char(
        string="Dark Border Color",
        config_parameter="pan_style_pro.dark_border_color",
        default="rgba(255, 255, 255, 0.1)",
    )
    x_pan_dark_border_strong_color = fields.Char(
        string="Dark Strong Border Color",
        config_parameter="pan_style_pro.dark_border_strong_color",
        default="rgba(255, 255, 255, 0.2)",
    )
    x_pan_dark_navbar_bg_color = fields.Char(
        string="Dark Navbar Background",
        config_parameter="pan_style_pro.dark_navbar_bg_color",
        default="#001d21",
    )
    x_pan_dark_navbar_border_color = fields.Char(
        string="Dark Navbar Border",
        config_parameter="pan_style_pro.dark_navbar_border_color",
        default="rgba(255, 255, 255, 0.1)",
    )

from odoo.exceptions import ValidationError
from odoo.tests import TransactionCase, tagged

from odoo.addons.pan_style_pro import _uninstall_hook


@tagged("post_install", "-at_install")
class TestSettings(TransactionCase):
    def _save(self, **values):
        self.env["res.config.settings"].create(values).execute()

    def _param(self, name):
        return self.env["ir.config_parameter"].sudo().get_param(f"pan_style_pro.{name}")

    def test_colors_are_saved(self):
        for color in ("#abc", "#5B58D8", "#5b58d880", "rgba(0, 29, 33, 0.6)", "rgb(1 2 3 / 50%)", "hsl(120, 50%, 50%)", "white"):
            self._save(x_pan_accent_color=color)
            self.assertEqual(self._param("accent_color"), color)

    def test_what_is_no_color_is_refused(self):
        for value in ("banana", "#12", "#12345", "red; } body { display: none", "url(https://example.com/x)", "<b>#fff</b>", "x" * 500, "🎨"):
            with self.assertRaises(ValidationError, msg=value):
                self._save(x_pan_accent_color=value)

    def test_an_old_wrong_color_does_not_block_other_settings(self):
        self.env["ir.config_parameter"].sudo().set_param("pan_style_pro.accent_color", "banana")
        self._save(x_pan_bg_color="#fafafa")
        self.assertEqual(self._param("bg_color"), "#fafafa")

    def test_reset_brings_the_defaults_back(self):
        self._save(x_pan_accent_color="#ff0000")
        self.env["res.config.settings"].create({}).action_pan_reset_colors()
        self.assertEqual(self._param("accent_color"), "#5b58d8")

    def test_dark_colors_only_where_dark_mode_exists(self):
        http = type(self.env["ir.http"])
        offers_dark = sum("color_scheme" in vars(cls) for cls in http.mro()) > 1
        self.assertEqual(self.env["res.config.settings"].new({}).x_pan_has_dark_mode, offers_dark)

    def test_dark_styles_are_in_the_dark_bundle(self):
        paths = [path for path, *_rest in self.env["ir.asset"]._get_asset_paths("web.assets_web_dark", {})]
        dark = [path for path in paths if path.endswith(".dark.scss") and "pan_style_pro" in path]
        self.assertEqual(
            [path.rsplit("/", 1)[1] for path in dark], ["_tokens.dark.scss", "_tags.dark.scss", "_components.dark.scss"]
        )
        light = [path for path, *_rest in self.env["ir.asset"]._get_asset_paths("web.assets_web", {})]
        self.assertFalse([path for path in light if "pan_style_pro" in path and path.endswith(".dark.scss")])

    def test_uninstall_leaves_no_parameters(self):
        self._save(x_pan_accent_color="#ff0000")
        self.env["ir.config_parameter"].sudo().set_param("pan_style_profile", "someone else's")
        _uninstall_hook(self.env)
        Param = self.env["ir.config_parameter"].sudo()
        self.assertFalse(Param.search_count([("key", "=like", "pan\\_style\\_pro.%")]))
        self.assertEqual(Param.get_param("pan_style_profile"), "someone else's")

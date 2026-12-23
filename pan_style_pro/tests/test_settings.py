from odoo.exceptions import AccessError, ValidationError
from odoo.tests import TransactionCase, new_test_user, tagged

from odoo.addons.pan_style_pro import _uninstall_hook


@tagged("post_install", "-at_install")
class TestSettings(TransactionCase):
    def _save(self, **values):
        self.env["res.config.settings"].create(values).execute()

    def _param(self, name):
        return self.env["ir.config_parameter"].sudo().get_param(f"pan_style_pro.{name}")

    def test_colors_are_saved(self):
        for color in ("#abc", "#5B58D8", "#5b58d880", "rgba(0, 29, 33, 0.6)", "rgb(1 2 3 / 50%)", "hsl(120, 50%, 50%)", "white"):
            self._save(x_pan_border_color=color)
            self.assertEqual(self._param("border_color"), color)
        for color in ("#abc", "#abcf", "#5b58d8FF", "rgba(1, 2, 3, 1)", "rgb(1 2 3 / 100%)", "hsl(120, 50%, 50%)"):
            self._save(x_pan_accent_color=color)
            self.assertEqual(self._param("accent_color"), color)

    def test_a_see_through_accent_is_refused(self):
        """The text on a button has to be read on something."""
        names = ("x_pan_accent_color", "x_pan_accent_hover_color", "x_pan_dark_accent_color", "x_pan_dark_accent_hover_color")
        for color in ("transparent", "#5b58d880", "#fff8", "rgba(0, 29, 33, 0.6)", "rgb(1 2 3 / 50%)", "hsla(1, 2%, 3%, 0)"):
            for name in names:
                with self.assertRaises(ValidationError, msg=f"{name} {color}"):
                    self._save(**{name: color})

    def test_what_is_no_color_is_refused(self):
        for value in ("banana", "#12", "#12345", "red; } body { display: none", "url(https://example.com/x)", "<b>#fff</b>", "x" * 500, "🎨", "rgb(,,,)", "rgb()", "rgb(1, 2)", "rgb(1, 2, 3, 4, 5)", "rgb(1 2 3 4)", "inherit", "var(--x)", "rgb(" + "1" * 10000):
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

    def test_settings_take_the_settings_right(self):
        """Also through a direct call, by whoever can log in."""
        self._save(x_pan_accent_color="#ff0000")
        users = [
            new_test_user(self.env, "style_portal", "base.group_portal"),
            new_test_user(self.env, "style_employee", "base.group_user"),
        ]
        for user in users:
            Settings = self.env["res.config.settings"].with_user(user)
            for method in ("action_pan_reset_colors", "set_values"):
                with self.assertRaises(AccessError, msg=f"{user.login} {method}"):
                    getattr(Settings, method)()
        self.assertEqual(self._param("accent_color"), "#ff0000")

    def test_views_are_for_employees(self):
        View = self.env["pan.view"].with_user(new_test_user(self.env, "style_portal", "base.group_portal"))
        for method, args in (("get_user_views", ()), ("save", ("res.partner", {"sort": []})), ("reset", ("res.partner",))):
            with self.assertRaises(AccessError, msg=method):
                getattr(View, method)(*args)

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

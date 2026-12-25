from odoo.exceptions import AccessError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestSettings(TransactionCase):
    def _save(self, **values):
        self.env["res.config.settings"].create(values).execute()

    def _param(self, name):
        return self.env["ir.config_parameter"].sudo().get_str(f"pan_style_pro.{name}")

    def test_reset_brings_the_defaults_back(self):
        self._save(x_pan_accent_color="#ff0000")
        admin = new_test_user(self.env, "style_admin", "base.group_system")
        self.env["res.config.settings"].with_user(admin).create({}).action_pan_reset_colors()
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

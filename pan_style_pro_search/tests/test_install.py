from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestInstall(TransactionCase):
    def test_a_new_install_starts_with_smart_search_on(self):
        """Only the hook of a new install switches it on: an upgrade does not
        run it, so a database that has it off keeps it off."""
        from odoo.addons import pan_style_pro_search
        from odoo.modules.module import Manifest

        settings = self.env["res.config.settings"]
        settings.create({"group_pan_smart_search": False}).execute()
        self.assertFalse(settings.create({}).group_pan_smart_search)
        crons = [self.env.ref(f"pan_style_pro_search.ir_cron_smart_search_{name}") for name in ("indexes", "usage", "content")]
        Trigger = self.env["ir.cron.trigger"]
        Trigger.search([]).unlink()

        hook = Manifest.for_addon("pan_style_pro_search").get("post_init_hook")
        self.assertTrue(hook, "no hook on a new install")
        getattr(pan_style_pro_search, hook)(self.env)

        self.assertTrue(settings.create({}).group_pan_smart_search)
        self.assertTrue(self.env.ref("base.user_admin").has_group("pan_style_pro_search.group_smart_search"))
        for cron in crons:
            self.assertTrue(Trigger.search_count([("cron_id", "=", cron.id)]), cron.name)

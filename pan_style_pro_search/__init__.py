from . import models

from odoo.tools import SQL

from .models.base import FOLD_FROM


def _post_init_hook(env):
    """A new install searches records from the start. An upgrade does not run
    this, so a database that has smart search off keeps it off."""
    # Not through the settings page: that saves every other setting again too.
    env.ref("base.group_user")._apply_group(env.ref("pan_style_pro_search.group_smart_search"))
    env["res.config.settings"]._pan_smart_search_trigger(True)


def _uninstall_hook(env):
    """Leave standard Odoo behind: the cron's trigram indexes sit on other
    modules' tables, where they would cost disk and every write for good."""
    env.cr.execute(
        """SELECT indexname FROM pg_indexes
           WHERE schemaname = current_schema() AND indexdef LIKE '%%gin_trgm_ops%%' AND strpos(indexdef, %s) > 0""",
        [FOLD_FROM],
    )
    for (name,) in env.cr.fetchall():
        env.cr.execute(SQL("DROP INDEX IF EXISTS %s", SQL.identifier(name)))
    # The field sits on every model, and Odoo only removes it from those it
    # wrote down for this module. One made by hand ('manual') is not ours.
    env.cr.execute(
        """WITH gone AS (DELETE FROM ir_model_fields WHERE name = 'x_smart_search' AND state = 'base' RETURNING id)
           DELETE FROM ir_model_data WHERE model = 'ir.model.fields' AND res_id IN (SELECT id FROM gone)"""
    )
    env["ir.config_parameter"].sudo().search([("key", "=like", r"pan\_style\_pro\_search.%")]).unlink()

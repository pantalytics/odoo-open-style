from . import models

from odoo.tools import SQL

from .models.base import FOLD_FROM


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
    env["ir.config_parameter"].sudo().search([("key", "=like", r"pan\_style\_pro\_search.%")]).unlink()

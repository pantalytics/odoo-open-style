from pathlib import Path

from babel.messages.extract import extract_from_file

from odoo.modules.module import get_module_path
from odoo.tests import TransactionCase, tagged
from odoo.tools.translate import PoFileReader, TranslationModuleReader


@tagged("post_install", "-at_install")
class TestTranslations(TransactionCase):
    def _screen_terms(self, path):
        """The texts in the templates and scripts of a module that cannot be
        installed here (Enterprise), where Odoo exports nothing."""
        terms = set()
        for file in (path / "static" / "src").rglob("*.xml"):
            terms |= {row[1] for row in extract_from_file("odoo.tools.translate:babel_extract_qweb", str(file))}
        for file in (path / "static" / "src").rglob("*.js"):
            terms |= {row[1] for row in extract_from_file("odoo.tools.babel:extract_javascript", str(file), keywords={"_t": None})}
        return {term.strip() for term in terms if any(letter.isalpha() for letter in term)}

    def test_every_term_has_a_dutch_translation(self):
        """Compares what Odoo would export with nl.po, for each of our modules
        next to this one. A new text on a screen needs a line in nl.po."""
        installed = set(self.env["ir.module.module"].search([("state", "=", "installed")]).mapped("name"))
        missing = []
        for path in sorted(Path(get_module_path("pan_style_pro")).parent.glob("pan_style_pro*")):
            if path.name in installed:
                terms = {row[4] for row in TranslationModuleReader(self.env.cr, [path.name])}
            else:
                terms = self._screen_terms(path)
            po = path / "i18n" / "nl.po"
            translated = {row["src"] for row in PoFileReader(str(po)) if row["value"]} if po.exists() else set()
            missing += [f"{path.name}: {term}" for term in sorted(terms - translated)]
        self.assertFalse(missing, f"{len(missing)} without Dutch:\n" + "\n".join(missing))

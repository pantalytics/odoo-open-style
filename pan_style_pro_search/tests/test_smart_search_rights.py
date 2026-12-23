from odoo import Command
from odoo.exceptions import AccessError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestSmartSearchRights(TransactionCase):
    """What a user may not read, smart search does not show, name or guess."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env["res.config.settings"].create({"group_pan_smart_search": True}).execute()
        cls.here = cls.env.company
        cls.there = cls.env["res.company"].create({"name": "Zandloper Elders"})
        cls.user = new_test_user(cls.env, "smart_rights", "base.group_user,base.group_partner_manager", company_id=cls.here.id, company_ids=[Command.set(cls.here.ids)])
        Partner = cls.env["res.partner"]
        cls.secret = Partner.create({"name": "Geheimzinnig Kwartsglas", "ref": "KWARTS77", "company_id": cls.there.id})
        cls.archived = Partner.create({"name": "Verstofte Kwartsglas", "active": False})
        cls.shown = Partner.create({"name": "Zichtbare Kwartsglas"})

    def _everywhere(self, term, user=None):
        return [hit["display_name"] for hit in self.env["pan.smart.search.global"].with_user(user or self.user).search_everywhere(term)]

    def test_other_company_stays_out(self):
        Partner = self.env["res.partner"].with_user(self.user)
        for term in ("kwartsglas", "kwartsgals", "geheimzinnig", "kwarts77"):
            self.assertNotIn(self.secret, Partner.search([("x_smart_search", "ilike", term)]), term)
            hits = Partner.web_name_search(term, {"display_name": {}})
            self.assertNotIn(self.secret.id, [hit["id"] for hit in hits], term)
            self.assertFalse([name for name in self._everywhere(term) if "Geheimzinnig" in name], term)
        self.assertIn(self.shown, Partner.search([("x_smart_search", "ilike", "kwartsglas")]))

    def test_switched_off_company_stays_out(self):
        """Allowed for the user, but not ticked in the company switcher."""
        self.user.company_ids = [Command.link(self.there.id)]
        Partner = self.env["res.partner"].with_user(self.user)
        domain = [("x_smart_search", "ilike", "geheimzinnig")]
        self.assertFalse(Partner.with_context(allowed_company_ids=self.here.ids).search(domain))
        both = (self.here | self.there).ids
        self.assertEqual(Partner.with_context(allowed_company_ids=both).search(domain), self.secret)

    def test_unreadable_linked_record_is_no_way_in(self):
        """A record the user can read, linked to one they cannot: its name must
        not become guessable through the search."""
        child = self.env["res.partner"].create({"name": "Balie", "phone": "+31 20 555 0101"})
        self.env.cr.execute("UPDATE res_partner SET parent_id = %s WHERE id = %s", [self.secret.id, child.id])
        self.env.invalidate_all()
        Partner = self.env["res.partner"].with_user(self.user)
        self.assertEqual(Partner.search([("id", "=", child.id)]), child)
        for term in ("geheimzinnig", "balie geheimzinnig", "geheimzinngi"):
            self.assertFalse(Partner.search([("id", "=", child.id), ("x_smart_search", "ilike", term)]), term)

    def test_portal_user_gets_nothing_from_the_search_calls(self):
        portal = new_test_user(self.env, "smart_portal", "base.group_portal")
        self.assertEqual(self._everywhere("kwartsglas", portal), [])
        Partner = self.env["res.partner"].with_user(portal)
        self.assertEqual(Partner.pan_smart_search_snippets([self.shown.id], "kwartsglas"), {})
        with self.assertRaises(AccessError):
            self.env["res.config.settings"].with_user(portal).set_values()

    def test_archived_records_stay_out(self):
        Partner = self.env["res.partner"].with_user(self.user)
        self.assertFalse(Partner.search([("x_smart_search", "ilike", "verstofte")]))
        self.assertFalse(self._everywhere("verstofte"))
        self.assertEqual(Partner.with_context(active_test=False).search([("x_smart_search", "ilike", "verstofte")]), self.archived)

    def test_field_the_user_may_not_read_does_not_match(self):
        field = self.env["res.partner"]._fields["ref"]
        self.addCleanup(setattr, field, "groups", field.groups)
        field.groups = "base.group_system"
        self.shown.ref = "ZWARTEDOOS9"
        Partner = self.env["res.partner"].with_user(self.user)
        self.assertFalse(Partner.search([("x_smart_search", "ilike", "zwartedoos9")]))
        self.assertIn(self.shown, Partner.search([("x_smart_search", "ilike", "kwartsglas")]), "the other fields still match")

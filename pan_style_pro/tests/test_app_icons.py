import base64
import colorsys
import io
import json
import os
from unittest.mock import patch

from PIL import Image, ImageDraw

from odoo.tests import TransactionCase, new_test_user, tagged
from odoo.tools.misc import file_open, file_path

from odoo.addons.pan_style_pro.models.app_icon import restyle
from odoo.addons.pan_style_pro.models.ir_ui_menu import APP_ICONS

SETTINGS = "base,static/description/settings.png"
OTHER_PICTURE = base64.b64encode(
    b'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
)


@tagged("post_install", "-at_install")
class TestAppIcons(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.settings = cls.env.ref("base.menu_administration")
        cls.partners = cls.env["ir.actions.act_window"].search([("res_model", "=", "res.partner")], limit=1)
        # The tests are about Community, also where they run on Enterprise.
        community = cls.registry._init_modules - {"web_enterprise"}
        cls.startClassPatcher(patch.object(cls.registry, "_init_modules", community))

    def _icon(self, menu=None, user=None):
        menus = self.env["ir.ui.menu"].with_user(user or self.env.ref("base.user_admin"))
        return menus.load_web_menus(False)[(menu or self.settings).id]["webIconData"]

    def _app(self):
        """An app the way a module installs one."""
        return self.env["ir.ui.menu"].create(
            {"name": "App", "web_icon": SETTINGS, "action": f"ir.actions.act_window,{self.partners.id}"}
        )

    def assertOurs(self, icon):
        self.assertRegex(icon, rf"^/{APP_ICONS}/\w+\.png\?v=\w{{8}}$")

    def assertPicture(self, icon):
        self.assertRegex(icon, "^data:image/")

    def test_odoo_apps_get_ours(self):
        self.assertOurs(self._icon())

    def test_an_app_installed_later_gets_ours(self):
        self._icon()
        app = self._app()
        self.assertOurs(self._icon(app))

    def test_a_chosen_icon_stays(self):
        self._icon()
        self.settings.web_icon_data = OTHER_PICTURE
        self.assertEqual(self.settings.web_icon, SETTINGS)
        self.assertPicture(self._icon())
        self.settings.web_icon = "base,static/description/modules.png,"
        self.assertNotIn(APP_ICONS, self._icon() or "")
        self.settings.web_icon = "pan_style_pro,static/description/icon.png"
        self.assertPicture(self._icon())
        self.settings.web_icon = SETTINGS
        self.assertOurs(self._icon())

    def test_apps_of_others_keep_theirs(self):
        """Also our own apps, which bring their icon in their own module."""
        for web_icon in ("web,static/img/odoo-icon-192x192.png", "pan_style_pro,static/description/icon.png"):
            self.settings.web_icon = web_icon
            self.assertPicture(self._icon())

    def test_an_app_without_an_icon_gets_the_neutral_one(self):
        self.settings.web_icon = False
        self.assertIn(f"{APP_ICONS}/app.png", self._icon())

    def test_a_removed_icon_stays_removed(self):
        self.settings.web_icon_data = False
        self.assertIn(f"{APP_ICONS}/app.png", self._icon())

    def test_enterprise_keeps_its_own(self):
        with patch.object(self.registry, "_init_modules", self.registry._init_modules | {"web_enterprise"}):
            self.assertPicture(self._icon())
            self.settings.web_icon = False
            self.assertNotIn(APP_ICONS, self._icon())

    def test_nothing_is_written(self):
        self._icon()
        self.assertEqual(self.settings.web_icon, SETTINGS)
        with file_open("base/static/description/settings.png", "rb") as original:
            self.assertEqual(base64.b64decode(self.settings.web_icon_data), original.read())

    def test_an_employee_gets_ours(self):
        """The pictures are the same for everyone, whatever they may read."""
        app = self._app()
        self.assertOurs(self._icon(app, new_test_user(self.env, "icon_employee")))

    def _drawn(self, background, *shapes):
        """An icon with (color, box, outline width or 0 for filled) on a background."""
        image = Image.new("RGBA", (128, 128), background)
        for color, box, width in shapes:
            fill = None if width else color
            ImageDraw.Draw(image).rectangle(box, fill=fill, outline=color, width=width or 1)
        output = io.BytesIO()
        image.save(output, "PNG")
        return output.getvalue()

    def _restyled(self, *icon):
        return Image.open(io.BytesIO(restyle(self._drawn(*icon))))

    def test_a_flat_icon_becomes_a_symbol(self):
        """A white frame on orange: orange lines, a light inside, nothing around."""
        ours = self._restyled("#f0932b", ("white", (36, 36, 92, 92), 8))
        self.assertEqual(ours.size, (192, 192))
        self.assertEqual(ours.getpixel((2, 2))[3], 0)
        line, inside = ours.getpixel((20, 96)), ours.getpixel((96, 96))
        self.assertGreater(min(line[3], inside[3]), 180)
        self.assertLess(sum(line[:3]), sum(inside[:3]))
        orange = colorsys.rgb_to_hsv(0xF0 / 255, 0x93 / 255, 0x2B / 255)[0]
        for tone in (line, inside):
            self.assertAlmostEqual(colorsys.rgb_to_hsv(*(part / 255 for part in tone[:3]))[0], orange, delta=0.05)

    def test_a_picture_with_more_colours_keeps_them(self):
        ours = self._restyled("#f0932b", ("white", (20, 20, 50, 50), 0), ("#2255cc", (60, 60, 120, 120), 0))
        self.assertEqual(ours.getpixel((8, 8))[3], 0, "round corners")
        self.assertEqual(ours.getpixel((130, 130)), (0x22, 0x55, 0xCC, 255))

    def test_a_symbol_and_an_unreadable_icon_stay(self):
        for background in ((0, 0, 0, 0), "white"):
            self.assertIsNone(restyle(self._drawn(background, ("#2255cc", (30, 30, 90, 90), 0))))
        self.assertIsNone(restyle(b"<svg/>"))

    def test_a_flat_icon_of_others_in_the_menus(self):
        """In the module it is redrawn, uploaded by somebody it is not."""
        flat = base64.b64encode(self._drawn("#f0932b", ("white", (36, 36, 92, 92), 8)))
        menus = type(self.env["ir.ui.menu"])
        with patch.object(menus, "_compute_web_icon_data", lambda *args: flat):
            app = self._app()
            app.write({"web_icon": "other_app,static/description/icon.png"})
            self.assertEqual(app.web_icon_data, flat)
            self.assertPicture(self._icon(app))
            self.assertNotIn(flat.decode(), self._icon(app))
            app.web_icon_data = self.settings.web_icon_data
            self.assertIn(self.settings.web_icon_data.decode()[:200], self._icon(app))

    def test_the_set(self):
        """Every picture is there and used, a symbol that fills its canvas (the
        home menu draws the tile), and none is for an app of ours."""
        folder = file_path(APP_ICONS)
        with file_open(f"{APP_ICONS}/index.json") as index:
            names = json.load(index)
        self.assertEqual(set(names.values()) | {"index.json"}, set(os.listdir(folder)))
        self.assertLess(sum(os.path.getsize(os.path.join(folder, name)) for name in set(names.values())), 1_500_000)
        self.assertFalse([web_icon for web_icon in names if web_icon.startswith("pan_")])
        for web_icon in names:
            self.assertEqual(len(web_icon.split(",")), 2, web_icon)
        for name in set(names.values()):
            with file_open(f"{APP_ICONS}/{name}", "rb") as picture, Image.open(picture) as image:
                box = image.convert("RGBA").getchannel("A").point(lambda alpha: 255 * (alpha > 25)).getbbox()
                self.assertEqual(image.size, (192, 192), name)
                share = max(box[2] - box[0], box[3] - box[1]) / 192
                self.assertTrue(0.85 < share < 0.98, f"{name} fills {share:.0%}")

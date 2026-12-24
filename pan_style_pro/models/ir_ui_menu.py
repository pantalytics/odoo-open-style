import base64
import hashlib
import json

from odoo import models, tools
from odoo.tools.misc import file_open

from .app_icon import restyle

APP_ICONS = "pan_style_pro/static/src/img/apps"
# What Odoo shows for an app without an icon.
NO_ICON = "web,static/img/default_icon_app.png"


class IrUiMenu(models.Model):
    _inherit = "ir.ui.menu"

    def load_web_menus(self, debug):
        """Every app has an icon in our style on Community: Odoo's own apps and
        an app without an icon get one we drew, a flat icon of others is redrawn
        (app_icon.py).

        Nothing is written on the menus: whoever picks an icon keeps it, and
        without this module Odoo's icons are back. For our pictures it gives an
        address, because the browser fetches the menus on every page load and
        keeps them in its localStorage. Outside the cache of `load_menus`.
        """
        web_menus = super().load_web_menus(debug)
        if "web_enterprise" in self.env.registry._init_modules:
            return web_menus
        app_icons = self._pan_app_icons()
        placeholder = "/" + NO_ICON.replace(",", "/")
        for menu in web_menus.values():
            if menu["id"] != menu["appID"]:
                continue
            if menu["webIconData"] == placeholder:
                menu["webIconData"] = app_icons[NO_ICON][1]
                continue
            original, address = app_icons.get(menu["webIcon"]) or self._pan_restyled_icon(menu["webIcon"])
            if not address:
                continue
            # An uploaded picture leaves `web_icon` as it was. Right after a
            # write the base64 still has its line breaks.
            if (menu["webIconData"] or "").partition(";base64,")[2].replace("\n", "") == original:
                menu["webIconData"] = address
                menu["webIconDataMimetype"] = "image/png"
        return web_menus

    @tools.ormcache("web_icon")
    def _pan_restyled_icon(self, web_icon):
        """(the picture an app of others ships, ours made from it), both None
        when it stays as it is."""
        if not web_icon or not (original := self._compute_web_icon_data(web_icon)):
            return None, None
        content = base64.b64decode(original)
        if not (ours := restyle(content)):
            return None, None
        return base64.b64encode(content).decode(), f"data:image/png;base64,{base64.b64encode(ours).decode()}"

    @tools.ormcache()
    def _pan_app_icons(self):
        """{web_icon: (Odoo's picture in base64, the address of ours)}, for the
        apps that are in the addons path."""
        with file_open(f"{APP_ICONS}/index.json") as index:
            names = json.load(index)
        app_icons = {}
        for web_icon, name in names.items():
            if not (original := self._compute_web_icon_data(web_icon)):
                continue
            with file_open(f"{APP_ICONS}/{name}", "rb") as picture:
                version = hashlib.sha256(picture.read()).hexdigest()[:8]
            app_icons[web_icon] = (
                base64.b64encode(base64.b64decode(original)).decode(),
                f"/{APP_ICONS}/{name}?v={version}",
            )
        return app_icons

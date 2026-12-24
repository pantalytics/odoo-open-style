# Check on an Enterprise staging

`pan_style_pro_enterprise` and `pan_style_pro_knowledge` install only where Odoo Enterprise is, so no
automatic test runs them. Walk through this on a staging copy before a release. A copy with a customer's own
colors is best: it covers the last part too. Every line is a yes or a no; note the screen when it is a no.

## After the update

- [ ] The versions in Apps are those of the manifests: `pan_style_pro`, `pan_style_pro_search`,
      `pan_style_pro_enterprise`, `pan_style_pro_knowledge`
- [ ] No error in the log, none in the browser console after logging in
- [ ] The colors and saved views from before are still there

## Light and dark

Do the lines below in light, then in dark (user menu), then once more in dark with `?debug=assets`.

- [ ] Log in: the page is all light or all dark, no mix
- [ ] In dark the accent is `#9b99ff` with dark text on it, unless the customer chose another
- [ ] Settings > Open Style shows a Light and a Dark column, and saving a dark color changes the dark page only
- [ ] List, grouped list, kanban with folded columns
- [ ] Form with chatter: send a message, log a note
- [ ] Tags, status badges, a late and a today activity
- [ ] An alert with a button in it, a dialog, a notification
- [ ] Save a form with a required field empty on another tab: that tab is red
- [ ] With a pale accent (`#ffe88a`): links, open tabs, filter chips and the article tree of Knowledge read

## Home menu

- [ ] Typing searches; Esc closes the search only
- [ ] Drag an app: it stays there after a refresh
- [ ] Hide an app, refresh, show it again
- [ ] Two menus made by hand (Settings > Technical > Menu Items, no parent): hide one, only that one goes
- [ ] At 390 px wide: apps, search and the menu on an app stay inside the screen

## Navbar

- [ ] Every counter reads: messages, activities, and any app that adds one. A warning or late one keeps its color
- [ ] In Studio: the navbar reads and Close works
- [ ] In the website editor: New, Edit, Save and Discard read
- [ ] With a dark navbar color in light mode: menus and icons are light

## Knowledge

- [ ] Internal: the article tree, a page with a table and code, light and dark
- [ ] Public, logged out: the tree unfolds, only shared articles show, no arrow at an article without readable pages under it

## A customer's own colors

- [ ] Hover, press and tab to the main button of a list, a form, a kanban column and the chatter: the text reads
- [ ] Settings can be saved without touching a color
- [ ] Reset to Defaults, on a copy only, brings back Open Style's colors

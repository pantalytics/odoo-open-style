# Scenarios

What people do with Open Style, and what has to happen. One line each.

Coverage: `unit` is an Odoo test (`tools/ci.sh`), `browser` is a scenario with the same id in
`tools/e2e/open_style.cjs`, `once` was run by hand on Odoo 19 Community with demo data on 23 or 24-12-2026 and has no
script, `✗` was not run (with the reason).

```bash
ODOO_URL=http://127.0.0.1:8069 node tools/e2e/open_style.cjs        # all
ODOO_URL=http://127.0.0.1:8069 node tools/e2e/open_style.cjs H1     # ids that contain H1
```

It makes its own data and removes it, prints PASS, FAIL or SKIP per scenario, and exits with 1 on a FAIL.

## Home menu

| Id | Who | What | Expected | Coverage |
|---|---|---|---|---|
| H01 | Employee | Logs in, clicks an app | Apps show, the app opens | browser |
| H02 | Employee | Double-clicks an app | Opens once | browser |
| H03 | Employee | Home button twice | Home menu, then the same view again | browser |
| H04 | Employee | Esc on the home menu, with and without a view behind it | Closes, or stays; never an empty page | browser |
| H05 | Employee | Clicks the home button five times fast | A working page | browser |
| H06 | Employee | Refresh and browser back on the home menu | A working page | browser |
| H07 | Keyboard user | Arrows over the apps, Tab onwards | Focus is visible and never trapped | browser |
| H08 | Keyboard user | Enter on the search button after using the arrows | Search opens, no app | browser |
| H09 | Employee | Types on the home menu, then Esc | Search with that text; Esc closes only the search | browser |
| H10 | Employee | Hides an app, refreshes, shows it again | Stays hidden, comes back | browser |
| H11 | Administrator | Two menus made by hand (no xmlid), hides one | Only that one goes | browser |
| H12 | Employee | Drags an app to the front | Stays there, no app lost or doubled | browser |
| H13 | Phone user | Right-click or long press at the edge of the screen, Esc | Menu inside the window; Esc closes only the menu | browser |
| H14 | Employee | Home menu from a form with an unsaved change | Saved or asked, never dropped | browser |
| H15 | Employee with few rights | Opens the home menu | Only their apps | browser |
| H16 | Employee | Hides an app while offline | Page keeps working | browser |
| H17 | Administrator | Installs an app or changes rights | The home menu follows without a second refresh | browser (H11) |
| H18 | Phone user | Submenus of an app at 390 px | Behind the menu button, as in standard Odoo | browser |
| H28 | Phone user | In an app: menu button, All Apps; then the menu button on the home menu | The home menu; there the list of apps | browser |
| H20 | Phone user | Opens messages | The navbar stays readable | browser |
| H19 | Enterprise user | Hides an app without xmlid | Only that one goes | ✗ no Enterprise here, see ENTERPRISE-CHECK.md |
| H22 | Employee | Opens the home menu and the search on Community | Odoo's own apps have an icon in our style | browser, unit |
| H23 | Administrator | Picks another icon for an app, by path or by upload | That one shows, on the same tile, also in a browser that kept the old one | browser, unit |
| H24 | Administrator | Installs an app of Odoo after Open Style | It has our icon | unit, once |
| H25 | Administrator | Installs an app of somebody else, with and without an icon | A white drawing on a flat colour becomes a symbol in two tones of that colour; another picture with a background gets round corners; a symbol stays; without an icon a neutral one of ours | browser, unit |
| H26 | Administrator | Uninstalls Open Style | Odoo's icons are back | once |
| H27 | Enterprise user | Opens the home menu | Odoo's icons, unchanged | unit |
| H21 | Employee | Saved apps or order that is `null`, an object or broken | All apps, in Odoo's order | browser |
| H29 | Phone user | Hides an app and shows it again by touch | The button to show it is visible | browser; the long press itself is sent by the script, ✗ not on a real Android or iPhone |
| H30 | Phone user | Opens an app, browser back and forward | Home menu, then the app | browser |
| H31 | Employee | Slow server: picks another app before the first is there | The second one opens and stays | browser |
| H32 | Employee | An app that links elsewhere, one with only a submenu, a long name in two scripts | All open, nothing wider than the window | once |
| H33 | Chinese user | Types on the home menu with an input method | Search opens with the whole character | browser |
| H34 | Employee | Hides an app in each of two tabs | ✗ the last tab wins, the first app shows again | once, left as it is |
| H35 | Phone user | Phone on its side | The last app can be reached | browser |
| H36 | Employee | Lets go of a dragged app | It moved and did not open | browser |

## Colors and dark mode

| Id | Who | What | Expected | Coverage |
|---|---|---|---|---|
| T01 | Everyone | Reads buttons, counters and the app name | Contrast 4.5 or more | browser |
| T02 | Administrator | Picks an accent and a hover color, light with dark and the other way round | Text on every button reads on both, also pressed and focused | browser |
| T03 | Administrator | Types "banana" or `rgb(,,,)` as a color | Refused, with the reason | browser, unit |
| T04 | Administrator | Has a wrong color in the database from before | Page draws with the default | browser |
| T05 | Everyone | Has a dark cookie left from Enterprise | The light page stays light | browser |
| T06 | Everyone | A button inside an alert | Keeps its own text color | browser |
| T07 | Administrator | Opens the settings, with and without a dark mode module | Dark colors to fill in only where there is a dark mode | browser, unit; with the module once |
| T08 | Administrator | Every color notation: `#abc`, `rgba()`, `hsl()`, `white` | Saved | unit |
| T09 | Administrator | 500 characters, HTML, emoji or a stylesheet as a color | Refused | unit |
| T10 | Administrator | Saves another setting while an old color is wrong | Saved | unit |
| T11 | Administrator | Reset to Defaults | The defaults | unit |
| T12 | Developer | Dark styles in the dark bundle only | In order, none in the light one | unit |
| T13 | Dark mode user | Home, list, kanban, form, calendar, settings on Community with OCA's `web_dark_mode` | Readable | once, browser (V06 when that module is installed) |
| T14 | Dark mode user on Enterprise | The same | As before this change | ✗ no Enterprise here, see ENTERPRISE-CHECK.md |
| T15 | Employee | Counters in the top bar and on cards that Odoo marks as a warning or late | Keep that color, readable; the others take the accent | browser |
| T16 | Administrator | A dark, a colored or a yellow navbar in light mode | Menu, icons and the open menu readable | browser |
| T17 | Administrator | A transparent or half transparent accent | Refused; one saved before is left out | browser, unit |
| T18 | Portal user, employee | Calls the settings directly | Refused | unit |
| T19 | Everybody | Any text stored as a color by an older version (`inherit`, `var(--x)`, `abc`, 10,000 characters) | Backend, Settings and login open, that setting in its default color | browser |
| T20 | Everybody | An error while the colors are applied | Odoo starts in the default colors, the error is in the console | browser |
| T21 | Administrator | A pale, a middle and a dark accent, 12 screens, light and dark | Every text and icon in the accent color at least 4.5:1; buttons keep the accent itself | browser; dark skipped without `web_dark_mode` |
| T22 | Administrator | White, black, yellow and almost the background as accent, light and dark | Buttons, switches and ticks readable | once |

## Screens, sizes and accessibility

| Id | Who | What | Expected | Coverage |
|---|---|---|---|---|
| V01 | Everyone | Contacts, CRM, Sales, calendar, settings at 1440, 768 and 390 px | Nothing wider than the window | browser |
| V02 | Low vision | 200% zoom | Nothing wider than the window | browser |
| V03 | Motion-sensitive | Reduced motion | No transitions | browser |
| V04 | High contrast | Forced colors | The focused app is visible | browser |
| V05 | Arabic user | Home menu, list, form, arrows, resize handle | Mirrored, arrows and handle follow | browser |
| V06 | Dark mode user | See T13 | Readable | browser, skipped without `web_dark_mode` |
| V07 | Everyone | Drags the chatter handle, double-clicks it | Form gets narrower; the chatter folds | browser |
| V08 | Everyone | 16 screens of the apps, with and without Open Style | No contrast problem that standard Odoo does not have | once |
| V09 | German user | Long labels in lists, buttons and settings | Nothing cut off | browser |
| V10 | Everyone | Every menu of all apps at 1440 px | No script error, readable | once, about half of the menus |
| V11 | Everyone | Every menu at 768 and 390 px | Readable | once at 390 px, a third of the menus |
| V12 | Phone user | Dialog from a form at 390 px | Fits | browser |
| V13 | Accountant | Bill with a PDF beside it at six sizes | Handle and preview as designed | ✗ `resizer.js` not run now, needs its own data |
| V14 | Administrator | Open Style's size against plain Odoo | 1% more script, 5% more style | once |
| V15 | Employee | Saves with a required field missing on another tab | The tab is red, open, closed and under the mouse; the label and the line under the field too; save and discard show | browser; dark skipped without `web_dark_mode` |
| V16 | Everyone | What Odoo says with a color alone: decorations in lists, warnings in menus, buttons and counters, required, invalid, a ticked row | Never looks like the same without that state | browser; dark skipped without `web_dark_mode` |
| V17 | Arabic user | Home menu, side menu, palette, kanban, form and calendar on a phone | Mirrored, nothing wider than the window | once |
| V18 | Everyone | 16 screens of the other apps at 1440 and 390 px, light and dark | No script error, readable, nothing wider than the window | once |
| V19 | Phone user | Picks a customer in an order | The dialog fits | once |
| V20 | Phone user | Swipes over the cards of a kanban | It scrolls, no card moves | once |

## Views people keep

| Id | Who | What | Expected | Coverage |
|---|---|---|---|---|
| U01 | Employee | Sorts, filters with a suggestion from the search bar, refreshes, removes the filter | Comes back; once removed stays away | browser |
| U02 | Employee | Changes one view in two tabs at once | No error | browser |
| U03 | Employee | Filters while offline | Page lives on | browser |
| U04 | Employee | Saves, reads and resets columns and sort | Kept per model and per type | unit |
| U05 | Two employees | Same list, own columns | Neither sees the other's | unit |
| U06 | Administrator | Shares a view | Everyone gets it, only they change it | unit |
| U07 | Attacker | Saves for another user, a wrong shape, an unknown model | Refused | unit |
| U08 | Employee | A sort field that no longer exists | Skipped, list opens | unit |
| U09 | Administrator | Removes a user with views | The views go too | unit |
| U10 | Everyone | New code, database not upgraded yet | Page loads without views | unit |
| U11 | Employee | Default filters of an action | Not saved as theirs | ✗ Odoo browser test, `websocket-client` was missing |
| U12 | Employee | Fewer or more details on kanban cards | Switches per view | unit; the button itself ✗ as U11 |
| U14 | Employee | Filters and leaves before a slow list is there | The filter is kept | browser |
| U15 | Employee | Two changes right after each other on a slow line | Both kept, the last one wins | browser |
| U16 | Employee | A saved custom filter on a field that went with its module, or that they may not read any more | The list opens without it; the filter returns when the field does | browser, unit |
| U13 | Employee | A typed search saved on Contacts, then a stat button to Contacts | Their search applies there too | ✗ known, open question |

## Login, portal, website, point of sale, print

| Id | Who | What | Expected | Coverage |
|---|---|---|---|---|
| L01 | Everyone | Wrong password with HTML, at 1440 and 390 px | Readable error, page fits | browser |
| L02 | Administrator | Logo of 3000x60, 60x3000, 1x1, none, or a broken file | Login fits and the button is there; broken is refused | browser |
| P01 | Portal user | Logs in on a phone | The portal, no home menu | browser |
| W01 | Visitor | Login page of a website | The website's own colors | browser, skipped without `website` |
| W02 | Editor | Opens the website editor | New, Edit and Save are readable | browser, skipped without `website` |
| W03 | Visitor, portal user | Website, shop, contact form, password reset, page not found, portal | No style, font or script of ours | once |
| W04 | Employee | To the website, a reload there, and back through the corner button | Still our home menu | browser, skipped without `website` |
| K01 | Shop assistant | Opens Point of Sale's overview | Draws and fits | browser, skipped without `point_of_sale` |
| K02 | Shop assistant | Sells in a session | Untouched by Open Style | ✗ not run; no file of ours is in its bundle |
| R01 | Customer | Quotation and invoice in print | Same styles and same picture as without Open Style | once |

## Smart search

| Id | Who | What | Expected | Coverage |
|---|---|---|---|---|
| S01 | Everyone | Setting off | Menus only | browser, unit |
| S02 | Employee | Types a name with a typo, opens the hit | The record | browser, unit |
| S03 | Employee | A name with HTML in it | Shown as text | browser |
| S04 | Employee | Searches while offline | Menus still show | browser |
| S05 | Two employees | One opens a record the other just deleted | Odoo's message | browser |
| S06 | Everyone | Spaces, 500 characters, emoji, Arabic, `%_\'"` | No error | browser, unit |
| S23 | Employee | Palette on a new database PostgreSQL has not analyzed yet | Contacts are searched | unit |
| S07 | Employee | 5,000 contacts more | Nothing found is no error; at most 4 times what Odoo's own search of the same documents takes in the same run | browser |
| S24 | Employee | Types the number of an order or a ticket, or a name | Found: contacts, products, orders, invoices, tickets, tasks, leads and purchases come first of the 8 types | browser, unit |
| S25 | Administrator | Switches smart search on while others have pages open | Works for everybody once the job that follows the save has run (seconds) | browser, unit |
| S26 | Portal user | Calls the search directly | Nothing | unit |
| S27 | Administrator | Installs Open Style in a new database | Smart search is on; an upgrade changes nothing for who has it off | unit, upgrade once |
| S08 | Employee | Words in any order, codes, accents, short words | Found | unit |
| S09 | Employee | Two letters swapped, also without `pg_trgm` | Found | unit |
| S10 | Employee | A record of a company they are not in | Not found, not named, not guessable | unit |
| S11 | Employee | A company they switched off | Not found | unit |
| S12 | Employee | A readable record linked to an unreadable one, by the other's name | Not found | unit |
| S13 | Employee | A field their group may not read | Does not match | unit |
| S14 | Employee | Archived records | Only with the Archived filter | unit |
| S15 | Portal user | Chatter text | Never matches | unit |
| S16 | Employee | Text in descriptions and chatter, with a snippet | Only what they may read | unit |
| S17 | Administrator | A typing threshold of 5, -1 or "half" | The default, search works | unit |
| S18 | Administrator | Tables over 1,000 rows, on a database with `pg_trgm` | Get their index, once | unit, skipped without `pg_trgm` |
| S19 | System | The content job died half way | The next run builds what was missed | unit |
| S20 | Everyone | Best match first; used records before unused ones | In that order | unit |
| S21 | Employee | "Search More..." in a dropdown | The same matches in the dialog | browser |
| S22 | Everyone | 500,000 contacts | See docs/SMART_SEARCH.md | ✗ measured before, not now |
| S28 | Employee | The search takes 6 seconds | Menus within a second, Enter opens the menu | browser |
| S29 | Employee | A late answer to an older word | Does not replace the newer one | browser |
| S30 | Employee | The server gives an error while searching | Menus still show | browser |
| S31 | Everyone | Names in Chinese, Polish, Arabic and with emoji, on a phone | Found and opened | browser |
| S32 | Employee | Smart search in a list, then removes it | Finds it, the list comes back | once |
| S33 | Employee without sales rights | Types an order number | No orders | once |
| S34 | Employee | A slow search | Records follow below the menus, the chosen row stays; without a menu Enter waits for the record | browser |
| S35 | Employee | Letters that look like more than 100 menus | The records still show | browser |

## Install, upgrade, uninstall

| Id | Who | What | Expected | Coverage |
|---|---|---|---|---|
| I01 | Administrator | Installs both modules in an empty database | No error | unit |
| I02 | Administrator | Installs both in a database with demo data and six more apps | No error | once |
| I03 | Administrator | Upgrades from the released version | No error | once |
| I04 | Administrator | Uninstalls both | No column, table, index, job, group, parameter or field definition left | once, unit for indexes, parameters and fields |
| I05 | Administrator | Installs again after I04 | Works | once |
| I06 | Administrator | Enterprise and Knowledge parts | Install by themselves | ✗ no Enterprise here, see ENTERPRISE-CHECK.md |
| I07 | Dutch user | Any text of our own | Has a Dutch translation, also the modules that need Enterprise | unit |
| I08 | Administrator | Uninstalls with own colors and a saved view, next to 15 apps | Standard Odoo works, nothing left, installing again works | once |

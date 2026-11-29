# A collapsible group for Finance's review pages

Net Worth, Investments and Year Totals stay as top-level links in the Finance sidebar. They are not put under a second collapsible group (proposed as "Totals") beside Setup.

## Why this is out of scope

- **They're used regularly.** Setup holds set-once configuration (Accounts, Categories, Due Dates, Baseline), so hiding it behind a click costs little. Net Worth and Investments get checked whenever Balance Snapshots are entered, so a group that starts closed would add a click to pages people use regularly. That ignores the line #211 drew between set-once pages and the rest.
- **A group that starts open adds almost nothing.** It shows a heading and a chevron above three links that were already visible. For that, a second group would need its own code, unit tests and e2e coverage for expanded mode, icon mode and the phone drawer.
- **The list isn't long.** Finance has six top-level links plus Setup. Grouping would leave three top-level pages and two collapsibles.
- **"Totals" is the wrong word.** `GLOSSARY.md` lists "total" under Net Worth's _Avoid_, so a group named Totals would contain a page that the glossary says not to describe that way.

## When to revisit

If Adulting adds areas beyond Finance and Vehicles (for example Health or Travel), the sidebar may grow long enough that the whole of **Finance** should become one collapsible group, rather than splitting it further inside. That would be a new decision about the top-level sidebar, not this proposal.

## Prior requests

- #249: "Explore a collapsible Totals group in the Finance sidebar for Net Worth, Investments and Year Totals"

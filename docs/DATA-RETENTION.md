# Customer information: how long to keep it (recommendation, NOT switched on)

Nothing is deleted automatically today. Changing that needs Carlos's OK.

| What | Keep | Why |
|---|---|---|
| Name + phone on an order | 90 days after pickup, then blank them out | Long enough for a complaint, refund or allergy question. After that it's only risk if someone gets in. |
| Sales facts: date, rolls, total, paid, order number | At least 3 years after filing that year's tax return | The IRS general rule. Some situations are longer (6 or 7 years). Ask a tax person about yours. |
| Order emails in the business Gmail | Same 90 days, cleaned by hand | They hold the same name and number. |
| Order texts on Carlos's phone | Same 90 days | Name and order number only. |
| Backup requests at Web3Forms | Check their dashboard for stored copies | Only exists if the order server was down. |
| Test orders | Delete before launch | Production starts with a new, empty database. |
| CSV downloads | Delete after use | Easy to forget on a laptop. |

- Blank out, don't delete the order: the sales history and order numbers stay complete.
- If a customer asks to be removed: blank their name and phone right away, and clear the emails and texts too.
- Regulars: ask before keeping someone longer, and write down that they said yes.
- If this is approved, Claude can add a "blank out customer info older than 90 days" button in /admin that shows the list first. A button, not automatic.

Not legal or tax advice.

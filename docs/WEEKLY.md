# Weekly updates

Carlos does these himself at `/admin` > **Weekly drop**. No code, no deploy, no AI. The full guide with pictures is the
"Website operating manual" doc in Claude. Short version:

1. Weekly drop > Start next week's drop. 2. Flavor, photo, color, rolls per day. 3. Preview. 4. Publish or schedule.

## How it works (for whoever maintains the code)
- A drop is one row in `drops`: `draft` (private), `live` (what customers get), `publish_at`. The current drop is simply the
  newest `live` one whose `publish_at` has passed, worked out on each visit. No timer to fail.
- Every publish adds a row to `drop_versions`; Undo steps back through them. Undo keeps current limits so it can't oversell.
- Limits and deadlines live inside the drop, per date. Open / sold-out switches live in `settings` as `day:<date>`.
  Rolls set aside live in `holds`. All are filed by exact date, so nothing carries into another week.
- Orders keep a copy of the flavor name, day, spot, prices and total. Editing a drop never touches them.
- New flavors get the next number in `flavors` when published, and stay hidden until their drop is out. `name_key` is unique.
- Walk-up sales (`source = 'walkup'`) save as completed + paid with no name or phone, and use up `walkup` holds first. `orders.from_holds`
  remembers which, so removing the sale puts them back. They are always recorded, even over a limit (with a warning).
- Every order button saves by itself (`POST /admin/order` changes only the fields it is sent) and offers Undo.
- Photos are cropped to 880x1100 in the browser (which strips location data) and stored in the database.
- The rules a drop must pass are in `shared/week.ts` (`checkDrop`). The brand colors are `PALETTE` in the same file.

## `mediaAuthors` â€” src/matcher.ts

Use this function to obtain author names from a media record before matching or grouping editions.
Inputs: `media` â€” a Thunder media record whose creator roles and fallback creator name are inspected.
Dependencies: `normalizeName`.

## `mediaNarrators` â€” src/matcher.ts

Use this function to read explicitly credited narrator names from catalog or shelf creator records.
Inputs: `media` â€” a record with optional creator names and roles.
Dependencies: the catalog and shelf `creators` shape.

## `narratorsForItem` â€” src/libby-audiobooks.ts

Use this function to resolve explicit narrator credits for a Libby shelf item, using a public catalog lookup only for audiobooks without shelf credits.
Inputs: `item` â€” the Libby loan or hold; `card` â€” its Libby card and public library key; `catalog` â€” optional public catalog reader.
Dependencies: `mediaNarrators`, `CatalogReader.getLibraryMedia`.

## `itemsOf` â€” test/libby-shelf.test.ts

Use this function to read available shelf rows in assertions without weakening the unavailable-state contract.
Inputs: `tab` â€” a shelf tab under test.
Dependencies: `ShelfTab`.

## `catalogEditionKey` â€” src/matcher.ts

Use this function to check whether catalog metadata confirms an alternate ISBN edition.
Inputs: `media` â€” a Thunder record with its full title, optional subtitle, and role-tagged creator IDs.
Dependencies: `ThunderMedia` title and creator metadata.

## `searchFableBooks` â€” src/sync-adapters.ts
Use this function to offer Fable editions for a Libby book and separate exact matches from suggestions that need review.
Inputs: `get` â€” authenticated Fable GET transport; `book` â€” Libby title, author, and optional ISBN.
Dependencies: `FableGet`, `toIsbn13`, `normalizeTitle`, `normalizeName`.

## `shelfHistory` â€” extension/src/sync-shelf-history.ts
Use this function to retain observed pending Libby loans for the side panel and remove loans whose pending changes were verified.
Inputs: `stored` â€” untrusted account-scoped Chrome storage value; `plan` â€” sync preview over a complete Shelf read; `report` â€” optional verified apply outcomes.
Dependencies: `historySchema`, `SyncPlan`, `SyncApplyReport`.

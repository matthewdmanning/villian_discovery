# External source endpoints

One file per external resource or operation. Private web-app routes, such as Libby's and Fable's, have no public contract.

| Endpoint                                                                | Used by                                                           |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [Big Book Search](big-book-search.md)                                   | `src/books/big-book.ts`                                           |
| [Big Book Similar Books](big-book-similar.md)                           | `src/books/big-book.ts`                                           |
| [Fable Book Lists](fable-book-lists.md)                                 | `src/sync/sync-adapters.ts`, `src/discovery/export-lists.ts`      |
| [Fable Book Search](fable-book-search.md)                               | `src/sync/sync-adapters.ts`                                       |
| [Fable List Books](fable-list-books.md)                                 | `src/sync/sync-adapters.ts`, `src/discovery/export-lists.ts`      |
| [Fable List Picker](fable-list-picker.md)                               | `src/sync/sync-adapters.ts` (not enabled by the local server)     |
| [Google Books Volumes](google-books-volumes.md)                         | `src/books/book-metadata.ts`                                      |
| [Hardcover Books](hardcover-books.md)                                   | not used; reference for a possible source                         |
| [Libby Sentry Chip](libby-sentry-chip.md)                               | `src/libby/libby-client.ts`                                       |
| [Libby Sentry Clone Code](libby-sentry-clone-code.md)                   | `src/libby/libby-client.ts`                                       |
| [Libby Sentry Clone](libby-sentry-clone.md)                             | `src/libby/libby-client.ts`                                       |
| [Libby Sentry Hold](libby-sentry-hold.md)                               | `src/libby/libby-client.ts`                                       |
| [Libby Sentry Loan Data](libby-sentry-loan-data.md)                     | `src/libby/libby-client.ts`                                       |
| [Libby Sentry Loan](libby-sentry-loan.md)                               | `src/libby/libby-client.ts`                                       |
| [Libby Sentry Sync](libby-sentry-sync.md)                               | `src/libby/libby-client.ts`                                       |
| [Libby Timeline Export](libby-timeline-export.md)                       | `extension/src/timeline-store.ts`, `src/libby/timeline-import.ts` |
| [Libby Vandal Taggings](libby-vandal-taggings.md)                       | `src/libby/libby-client.ts`                                       |
| [Libby Vandal Tags](libby-vandal-tags.md)                               | `src/libby/libby-client.ts`                                       |
| [LibraryThing Awards Feed](librarything-awards-feed.md)                 | `src/awards/librarything-awards.ts`                               |
| [LibraryThing Works and Editions Feed](librarything-works-isbn-feed.md) | `src/awards/librarything-awards.ts`                               |
| [Open Library Books API](open-library-books-api.md)                     | `src/books/book-metadata.ts`                                      |
| [Open Library ISBN](open-library-isbn.md)                               | `src/books/book-metadata.ts`, `src/books/open-library.ts`         |
| [Open Library Search](open-library-search.md)                           | `src/books/book-metadata.ts`                                      |
| [Open Library Work Editions](open-library-work-editions.md)             | `src/books/book-metadata.ts`                                      |
| [Open Library Work Ratings](open-library-work-ratings.md)               | `src/books/book-ratings.ts`                                       |
| [Open Library Works](open-library-works.md)                             | not fetched; reference only                                       |
| [OverDrive Library Media Search](overdrive-library-media.md)            | `src/libby/thunder-client.ts`                                     |
| [OverDrive Library Title](overdrive-library-title.md)                   | `src/libby/thunder-client.ts`                                     |
| [OverDrive Media](overdrive-media.md)                                   | `src/libby/thunder-client.ts`                                     |
| [Recombee Item Ratings](recombee-item-ratings.md)                       | `src/books/recombee.ts`                                           |
| [Recombee Item Recommendations](recombee-item-recommendations.md)       | `src/books/recombee.ts`                                           |
| [Wikidata SPARQL](wikidata-sparql.md)                                   | `src/awards/wikidata-awards.ts`                                   |

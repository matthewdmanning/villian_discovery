# Hardcover Books

- **Endpoint:** `POST https://api.hardcover.app/v1/graphql` with a GraphQL `books` query.
- **Resource:** Book records; request `cached_tags` for genre tags and other tag categories. The published `books` schema lists `cached_tags` rather than a `genres` field.
- **Access:** Bearer API token from a Hardcover account.
- **Quota:** Not verified: the linked Hardcover docs returned HTTP 403 when checked, and `api.hardcover.app` states no limit.
- **Documentation:** [GraphQL API](https://docs.hardcover.app/api/graphql/) · [Books schema](https://github.com/hardcoverapp/hardcover-docs/blob/main/src/content/docs/api/GraphQL/Schemas/Books.mdx) · [API authentication](https://api.hardcover.app/).
- **Status:** Reference only; no Hardcover client is implemented in this repo.

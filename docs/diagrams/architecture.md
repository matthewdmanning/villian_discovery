# Architecture and data flow

## Local server

```mermaid
flowchart LR
    accTitle: Local server providers
    accDescr: The services and files the local server uses.

    SERVER["Local server"]

    SERVER -->|"loans, progress, borrow"| SENTRY["Libby Sentry<br/>sentry.libbyapp.com"]
    SERVER -->|"read tags"| TAGS["Libby tags<br/>vandal.libbyapp.com"]
    SERVER -->|"import a shared export link"| SHARE["Libby timeline export<br/>share.libbyapp.com"]
    SERVER -->|"catalog and availability"| THUNDER["OverDrive Thunder<br/>thunder.api.overdrive.com"]
    SERVER -->|"lists and search, via saved browser profile"| FABLE["Fable<br/>fable.co"]
    SERVER -->|"ISBN, editions, ratings"| OPENLIB["Open Library"]
    SERVER -->|"ISBN lookup fallback"| GOOGLE["Google Books"]
    SERVER -->|"ratings, similar books"| BIGBOOK["Big Book API (optional)"]
    SERVER -->|"ratings, recommendations"| RECOMBEE["Recombee (optional)"]
    SERVER -->|"award lookup"| WIKIDATA["Wikidata Query Service"]
    SERVER -->|"read feed files"| LT["LibraryThing feed files<br/>(optional, local)"]
```

## CLI

```mermaid
flowchart LR
    accTitle: CLI providers
    accDescr: The services and files the command line tool uses.

    CLI["CLI"]

    CLI -->|"sign-in, loans, holds, borrow"| SENTRY["Libby Sentry<br/>sentry.libbyapp.com"]
    CLI -->|"catalog search, availability"| THUNDER["OverDrive Thunder<br/>thunder.api.overdrive.com"]
    CLI -->|"award lookup"| WIKIDATA["Wikidata Query Service"]
    CLI -->|"read feed files"| LT["LibraryThing feed files<br/>(optional, local)"]
```

## Browser extension

```mermaid
flowchart LR
    accTitle: Browser extension providers
    accDescr: The services the browser extension uses.

    EXT["Browser extension"]

    EXT -->|"read signed-in session"| SENTRY["Libby Sentry<br/>sentry.libbyapp.com"]
    EXT -->|"timeline export"| SHARE["Libby timeline export<br/>share.libbyapp.com"]
    EXT -->|"paste review text, user posts it"| FABLE["Fable<br/>fable.co"]
    EXT -->|"session token, timeline"| SERVER["Local server"]
```

Sources: `src/sync-server.ts`, `src/cli.ts`, `src/books/book-routes.ts`, `extension/src/`.

## Libby sync preview

```mermaid
sequenceDiagram
    accTitle: Libby sync preview
    accDescr: The Sync screen asks the local server for a preview. The server reads Libby and Fable, matches books and returns a plan.

    actor User
    participant UI as Sync screen
    participant Server as Local server
    participant Orch as Sync orchestrator and plan
    participant Libby as Libby adapter and client
    participant Sentry as sentry.libbyapp.com
    participant Thunder as OverDrive Thunder
    participant Fable as Fable adapter

    User->>UI: Gather data
    UI->>Server: POST /api/sync/preview
    Server->>Server: Load saved Libby token, open Fable browser profile
    Server->>Orch: previewSync
    par Read Libby
        Orch->>Libby: read
        Libby->>Sentry: GET chip/sync
        Sentry-->>Libby: Cards and loans
        loop Each loan
            Libby->>Sentry: GET reading position
            opt Details missing
                Libby->>Thunder: GET library title
            end
        end
        Libby-->>Orch: Book snapshots
    and Read Fable
        Orch->>Fable: read lists
        Fable-->>Orch: Book snapshots
    end
    Orch->>Orch: Link editions (Open Library, Google Books) and works
    Orch->>Fable: Search catalog for unmatched loans
    Fable-->>Orch: Candidate editions
    Orch-->>Server: Plan with rows, conflicts and operations
    Server->>Server: Update pending Shelf history
    Server-->>UI: JSON plan
    UI-->>User: Preview for review
```

Sources: `ui/src/features/sync/use-sync.ts`, `src/sync-server.ts`, `src/sync/sync-orchestrator.ts`, `src/sync/sync-plan.ts`, `src/sync/sync-adapters.ts`.

## Fable ISBN lookup

```mermaid
flowchart TD
    accTitle: Fable ISBN lookup
    accDescr: A loan is searched by ISBN and by title. Candidates are filtered, scored and ranked. One unique exact match is chosen automatically.

    LOAN["Unmatched checked-out loan"] --> HASISBN{"Valid ISBN?"}
    HASISBN -->|yes| BYISBN["GET /api/search<br/>q = ISBN-13"]
    LOAN --> BYTITLE["GET /api/search<br/>q = title before colon or parenthesis"]
    BYISBN --> FILTER
    BYTITLE --> FILTER["Drop wrong formats and<br/>titles below the minimum score"]
    FILTER --> EXACT{"Any ISBN match?"}
    EXACT -->|yes| ISBNSET["Exact set: ISBN matches"]
    EXACT -->|no| WORKSET["Exact set: same title, author and format<br/>(only for a loan with no ISBN)"]
    ISBNSET --> ONE{"Exactly one in the set?"}
    WORKSET --> ONE
    ONE -->|yes| AUTO["Mark it automatic"]
    ONE -->|no| ASK["User chooses an edition"]
    AUTO --> RANK["Rank: ISBN match, known format, score"]
    ASK --> RANK
```

Sources: `src/sync/sync-adapters.ts` (`searchFableBooks`), `src/sync/sync-plan.ts` (`previewSync`), `src/discovery/export-lists.ts`.

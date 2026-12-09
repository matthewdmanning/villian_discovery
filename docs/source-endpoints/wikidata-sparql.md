# Wikidata SPARQL

- **Endpoint:** `POST https://query.wikidata.org/sparql`.
- **Use:** Query works and literary award statements by award, work, ISBN, or stage.
- **Quota:** Public endpoint: 60-second query deadline; each client (user agent plus IP) gets 60 seconds of processing time per 60 seconds and 30 error queries per minute; 5 parallel queries per IP. Excess returns 429 with a `Retry-After` header; ignoring 429s can lead to a temporary ban. Send a descriptive User-Agent.
- **Documentation:** [Wikidata SPARQL](https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual).
- **Status:** Implemented in `src/awards/wikidata-awards.ts`.

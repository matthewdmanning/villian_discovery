# Big Book Search

- **Endpoint:** `GET https://api.bigbookapi.com/search-books?isbn={isbn}&number=1&group-results=false`.
- **Use:** Resolve an ISBN to a catalog book ID and available rating; requires an API key.
- **Quota:** Each call counts as 1 request against the plan's daily quota (resets at midnight UTC; a spent free quota returns 402). Rate limits: free 60 requests per minute, Magazine 2 per second, Book 10 per second, Tome 20 per second; excess returns 429.
- **Documentation:** [Big Book Search](https://bigbookapi.com/docs/).

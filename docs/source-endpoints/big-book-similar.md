# Big Book Similar Books

- **Endpoint:** `GET https://api.bigbookapi.com/{book_id}/similar`.
- **Use:** Get related books for a Big Book catalog ID; requires an API key.
- **Quota:** Each call counts as 1 request against the plan's daily quota (resets at midnight UTC; a spent free quota returns 402). Rate limits: free 60 requests per minute, Magazine 2 per second, Book 10 per second, Tome 20 per second; excess returns 429.
- **Documentation:** [Big Book Similar Books](https://bigbookapi.com/docs/).

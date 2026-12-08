// Runs in Libby's own page world at document start (registered by the service worker), so it sees the requests the
// page makes. It is plain JavaScript with no imports because a page-world script cannot load extension modules.
// The request that delivers the timeline is not known, so responses that look like timeline data are offered by
// shape to the relay, which parses and checks them. Nothing else leaves the page.
(() => {
  // Must equal TIMELINE_POST_SOURCE in src/timeline-messages.ts.
  const SOURCE = "libby-shelf-timeline";
  const MAX_CHARS = 20_000_000;
  const offer = (text) => {
    if (typeof text !== "string" || text.length > MAX_CHARS) return;
    if (!text.includes('"titleId"') || !text.includes('"timestamp"')) return;
    window.postMessage({ source: SOURCE, text }, location.origin);
  };

  // Read only text and JSON bodies within the size limit, so media and other large downloads are never copied.
  const readable = (headers) =>
    /json|text/i.test(headers.get("content-type") ?? "") && !(Number(headers.get("content-length")) > MAX_CHARS);

  const nativeFetch = window.fetch;
  window.fetch = async function patchedFetch(...args) {
    const response = await nativeFetch.apply(this, args);
    if (!readable(response.headers)) return response;
    response
      .clone()
      .text()
      .then(offer, () => undefined);
    return response;
  };

  const nativeSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function patchedSend(...args) {
    this.addEventListener("loadend", () => {
      try {
        if (this.responseType === "" || this.responseType === "text") offer(this.responseText);
        else if (this.responseType === "json" && this.response) offer(JSON.stringify(this.response));
      } catch {
        // The response was unreadable.
      }
    });
    return nativeSend.apply(this, args);
  };
})();

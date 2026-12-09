import { createContactSource } from "./contact.js";
import { createGatewayFetch } from "./gateway.js";
import { askOnTerminal, createContactFile, createResponseCacheFile } from "./node-stores.js";
import { HOST_POLICIES } from "./policies.js";

/** Use this function to get the gateway `fetch` for the CLI and the local server. */
export function createNodeGatewayFetch(): typeof fetch {
  return createGatewayFetch({
    policies: HOST_POLICIES,
    clientName: "villian-discovery/0.1",
    contact: createContactSource(createContactFile(), askOnTerminal),
    cache: createResponseCacheFile(),
  });
}

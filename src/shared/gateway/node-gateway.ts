import { createContactSource } from "./contact.js";
import { createGatewayFetch, type GatewayFetch } from "./gateway.js";
import { askOnTerminal, createContactFile, createResponseCacheDirectory } from "./node-stores.js";
import { HOST_POLICIES } from "./policies.js";

/** Use this function to get the gateway `fetch` for the CLI and the local server. */
export function createNodeGatewayFetch(): GatewayFetch {
  return createGatewayFetch({
    policies: HOST_POLICIES,
    clientName: "libby-shelf/0.1",
    contact: createContactSource(createContactFile(), askOnTerminal),
    cache: createResponseCacheDirectory(),
  });
}

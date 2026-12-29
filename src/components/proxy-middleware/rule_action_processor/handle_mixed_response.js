const axios = require("axios");
const parser = require("ua-parser-js");
import fs from "fs";
import * as Sentry from "@sentry/browser";
const mime = require('mime-types');

const LOCAL_HOSTNAMES = ["localhost", "127.0.0.1"];

const parseHttpUrl = (url) => {
  try {
    const parsedUrl = new URL(url);
    return parsedUrl.protocol === "http:" ? parsedUrl : null;
  } catch (e) {
    return null;
  }
};

const handleMixedResponse = async (
  ctx,
  destinationUrl,
  isDestinationSetByAuthor = false
) => {
  // Handling mixed response from safari
  let user_agent_str = null;
  user_agent_str = ctx?.clientToProxyRequest?.headers["user-agent"];
  const user_agent = parser(user_agent_str)?.browser?.name;
  const httpDestination = parseHttpUrl(destinationUrl);

  // Only fetch a host the rule author typed. Any other destination may have been picked by the
  // page, through the request URL; the browser gets a normal redirect for those.
  if (ctx.isSSL && httpDestination && isDestinationSetByAuthor) {
    // Safari blocks http://localhost on an HTTPS page; other browsers allow it.
    if (
      user_agent === "Safari" ||
      !LOCAL_HOSTNAMES.includes(httpDestination.hostname)
    ) {
      try {
        const resp = await axios.get(httpDestination.href, {
          headers: {
            "Cache-Control": "no-cache",
          },
        });

        return {
          status: true,
          response_data: {
            headers: { "Cache-Control": "no-cache" },
            status_code: 200,
            body: resp.data,
          },
        };
      } catch (e) {
        Sentry.captureException(e);
        return {
          status: true,
          response_data: {
            headers: { "Cache-Control": "no-cache" },
            status_code: 502,
            body: e.response ? e.response.data : null,
          },
        };
      }
    }
  }

  if(destinationUrl?.startsWith("file://")) {
    const path = destinationUrl.slice(7)
    try {
      const buffers = fs.readFileSync(path);
      const mimeType = mime.lookup(path)
      const bodyContent = buffers.toString("utf-8") // assuming utf-8 encoding
      const headers = mimeType ? {
        "content-type": mimeType,
        "Content-Length": Buffer.byteLength(bodyContent),
        "Cache-Control": "no-cache"
      } : {
        "Cache-Control": "no-cache"
      }

      headers["access-control-allow-origin"] = "*";
      headers["access-control-allow-credentials"] = "true";
      headers["access-control-allow-methods"] = "*";
      headers["access-control-allow-headers"] = "*";

      return {
        status: true,
        response_data: {
          headers,
          status_code: 200,
          body: buffers.toString("utf-8"), // assuming utf-8 encoding
        },
      };
    } catch (err) {
      Sentry.captureException(err);
      // log for live debugging
      console.log("error in openning local file", err)
        return {
          status: true,
          response_data: {
            headers: { "Cache-Control": "no-cache" },
            status_code: 502,
            body: err?.message,
          },
        };
    }
  }
  return { status: false };
};

export default handleMixedResponse;

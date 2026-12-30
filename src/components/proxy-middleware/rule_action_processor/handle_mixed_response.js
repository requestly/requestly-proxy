const axios = require("axios");
const parser = require("ua-parser-js");
import fs from "fs";
import * as Sentry from "@sentry/browser";
const mime = require('mime-types');

const handleMixedResponse = async (ctx, destinationUrl, localFilePath = null) => {
  // Handling mixed response from safari
  let user_agent_str = null;
  user_agent_str = ctx?.clientToProxyRequest?.headers["user-agent"];
  const user_agent = parser(user_agent_str)?.browser?.name;
  const LOCAL_DOMAINS = ["localhost", "127.0.0.1"];

  if (ctx.isSSL && destinationUrl.includes("http:")) {
    if (
      user_agent === "Safari" ||
      !LOCAL_DOMAINS.some((domain) => destinationUrl.includes(domain))
    ) {
      try {
        const resp = await axios.get(destinationUrl, {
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
    if (!localFilePath) {
      return {
        status: true,
        response_data: {
          headers: { "Cache-Control": "no-cache" },
          status_code: 502,
          body: "Requestly: the file is outside the folder set in the rule",
        },
      };
    }

    try {
      const buffers = fs.readFileSync(localFilePath);
      const mimeType = mime.lookup(localFilePath)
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

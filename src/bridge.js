// ISOLATED world - 桥接 MAIN world 和 background

window.addEventListener("message", async (event) => {
  if (event.source !== window) return;

  const { type, requestId, payload } = event.data || {};

  if (type === "NOTION_GET_RULES") {
    const result = await chrome.storage.sync.get(["proxyRules"]);
    window.postMessage(
      {
        type: "NOTION_RULES_UPDATED",
        rules: result.proxyRules || ["*.weixin.qq.com"],
      },
      "*",
    );
  }

  if (type === "NOTION_LINK_MENTION_REQUEST") {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "FETCH_METADATA",
        url: payload.url,
        options: payload.options,
      });

      if (response.success) {
        window.postMessage(
          {
            type: "NOTION_LINK_MENTION_RESPONSE",
            requestId,
            status: response.data.status,
            statusText: response.data.statusText,
            headers: response.data.headers,
            body: response.data.body,
          },
          "*",
        );
      } else {
        window.postMessage(
          {
            type: "NOTION_LINK_MENTION_RESPONSE",
            requestId,
            error: response.error,
          },
          "*",
        );
      }
    } catch (err) {
      window.postMessage(
        {
          type: "NOTION_LINK_MENTION_RESPONSE",
          requestId,
          error: err.message,
        },
        "*",
      );
    }
  }
});

// 规则变更时通知 MAIN world
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.proxyRules) {
    window.postMessage(
      {
        type: "NOTION_RULES_UPDATED",
        rules: changes.proxyRules.newValue || [],
      },
      "*",
    );
  }
});

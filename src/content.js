(function () {
  "use strict";

  const originalFetch = window.fetch;
  const TARGET_API = "/api/v3/getDataForLinkMention";
  const cache = new Map();
  let proxyRules = [];

  function loadRules() {
    window.postMessage({ type: "NOTION_GET_RULES" }, "*");
  }

  function shouldProxy(url) {
    if (!proxyRules.length) return false;

    let hostname;
    try {
      hostname = new URL(url).hostname;
    } catch (e) {
      return false;
    }

    return proxyRules.some((pattern) => {
      try {
        let p = pattern.trim();
        if (!p) return false;

        if (/[\\^$|()[\]{}]/.test(p) && !p.includes("*")) {
          return new RegExp(p, "i").test(hostname);
        }

        let isWildcardSubdomain = false;
        if (p.startsWith("*.")) {
          isWildcardSubdomain = true;
          p = p.substring(2);
        }

        p = p.replace(/(?<!\\)\./g, "\\.");
        p = p.replace(/(?<!\\)\*/g, "[^.]*");

        if (isWildcardSubdomain) {
          p = ".+\\." + p;
        } else {
          p = "(?:.*\\.)?" + p;
        }

        return new RegExp("^" + p + "$", "i").test(hostname);
      } catch (e) {
        console.error("无效规则:", pattern, e);
        return false;
      }
    });
  }

  function fetchViaBackground(url, options = {}) {
    return new Promise((resolve, reject) => {
      const requestId = Date.now() + "_" + Math.random();

      const handler = (event) => {
        if (event.source !== window) return;
        if (
          event.data?.type === "NOTION_LINK_MENTION_RESPONSE" &&
          event.data?.requestId === requestId
        ) {
          window.removeEventListener("message", handler);

          if (event.data.error) {
            reject(new Error(event.data.error));
          } else {
            resolve(
              new Response(event.data.body, {
                status: event.data.status,
                statusText: event.data.statusText,
                headers: new Headers(event.data.headers),
              }),
            );
          }
        }
      };

      window.addEventListener("message", handler);
      window.postMessage(
        {
          type: "NOTION_LINK_MENTION_REQUEST",
          requestId,
          payload: { url, options },
        },
        "*",
      );

      setTimeout(() => {
        window.removeEventListener("message", handler);
        reject(new Error("请求超时"));
      }, 30000);
    });
  }

  window.fetch = async function (url, options = {}) {
    const urlString = url.toString();

    if (!urlString.includes(TARGET_API)) {
      return originalFetch.apply(this, arguments);
    }

    try {
      const body = JSON.parse(options.body || "{}");
      const targetUrl = body.url;

      if (!targetUrl) {
        return originalFetch.apply(this, arguments);
      }

      const needProxy = shouldProxy(targetUrl);
      console.log(
        `[Notion Link Mention] URL: ${targetUrl}, 代理: ${needProxy}`,
      );

      if (!needProxy) {
        return originalFetch.apply(this, arguments);
      }

      if (cache.has(targetUrl)) {
        return new Response(JSON.stringify(cache.get(targetUrl)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      const metadata = await fetchPageMetadata(targetUrl);
      const notionResponse = buildNotionResponse(targetUrl, metadata);

      cache.set(targetUrl, notionResponse);

      return new Response(JSON.stringify(notionResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err) {
      console.error("[Notion Link Mention] 错误:", err);
      return originalFetch.apply(this, arguments);
    }
  };

  async function fetchPageMetadata(targetUrl) {
    try {
      const response = await fetchViaBackground(targetUrl, {
        method: "GET",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          "Accept-Encoding": "gzip, deflate, br",
          DNT: "1",
          "Upgrade-Insecure-Requests": "1",
          "Sec-Fetch-Dest": "document",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-Site": "none",
          "Sec-Fetch-User": "?1",
          "Cache-Control": "max-age=0",
        },
      });

      if (response.status === 200) {
        const html = await response.text();
        return extractMetadata(html, targetUrl);
      }

      throw new Error(`HTTP ${response.status}`);
    } catch (e) {
      console.error("[Notion Link Mention] 获取元数据失败:", e);
      const urlObj = new URL(targetUrl);
      return {
        title: urlObj.hostname,
        description: "",
        provider_name: urlObj.hostname,
        author_name: "",
        favicon_url: new URL("/favicon.ico", targetUrl).href,
      };
    }
  }

  function extractMetadata(html, url) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const urlObj = new URL(url);

    const getMeta = (name) => {
      const selectors = [
        `meta[property="${name}"]`,
        `meta[name="${name}"]`,
        `meta[property="og:${name}"]`,
        `meta[name="twitter:${name}"]`,
        `meta[itemprop="${name}"]`,
      ];
      for (const sel of selectors) {
        const tag = doc.querySelector(sel);
        if (tag) {
          const content = tag.getAttribute("content");
          if (content) return content;
        }
      }
      return "";
    };

    // title: <title> > og:title > twitter:title
    const title =
      doc.title?.trim() ||
      getMeta("title") ||
      getMeta("og:title") ||
      urlObj.hostname;

    // description
    const description =
      getMeta("description") ||
      getMeta("og:description") ||
      getMeta("twitter:description") ||
      "";

    // provider_name: og:site_name > 域名
    const provider_name =
      getMeta("site_name") ||
      getMeta("og:site_name") ||
      getMeta("application-name") ||
      urlObj.hostname;

    // author_name: author > article:author > twitter:creator
    const author_name =
      getMeta("author") ||
      getMeta("article:author") ||
      getMeta("twitter:creator") ||
      getMeta("creator") ||
      "";

    // favicon
    let favicon_url = "";
    const faviconSelectors = [
      'link[rel="icon"][href]',
      'link[rel="shortcut icon"][href]',
      'link[rel="apple-touch-icon"][href]',
      'link[rel="apple-touch-icon-precomposed"][href]',
    ];
    for (const sel of faviconSelectors) {
      const link = doc.querySelector(sel);
      if (link) {
        const href = link.getAttribute("href");
        if (href) {
          favicon_url = new URL(href, url).href;
          break;
        }
      }
    }
    if (!favicon_url) {
      favicon_url = new URL("/favicon.ico", url).href;
    }

    return { title, description, provider_name, author_name, favicon_url };
  }

  function buildNotionResponse(url, metadata) {
    return {
      url: url,
      title: metadata.title,
      description: metadata.description,
      provider_name: metadata.provider_name,
      author_name: metadata.author_name,
      favicon_url: metadata.favicon_url,
    };
  }

  loadRules();

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.type === "NOTION_RULES_UPDATED") {
      proxyRules = event.data.rules || [];
      console.log("[Notion Link Mention] 规则已更新:", proxyRules);
    }
  });

  console.log("[Notion Link Mention] 已加载，等待规则...");
})();

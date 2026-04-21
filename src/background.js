// 已注入的 tab，避免重复注入
const injectedTabs = new Set();

// 监听 tab 更新，自动注入到 Notion 页面
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete") return;
  if (!tab.url) return;

  const url = new URL(tab.url);
  if (url.hostname !== "www.notion.so") return;
  if (injectedTabs.has(tabId)) return;

  try {
    // 1. 注入 bridge 到 ISOLATED world（这个保持文件方式，网站看不到）
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["src/bridge.js"],
      world: "ISOLATED",
    });

    // 2. 读取 content.js 代码内容
    const contentUrl = chrome.runtime.getURL("src/content.js");
    const response = await fetch(contentUrl);
    const code = await response.text();

    // 3. 注入到 MAIN world：通过 DOM script 标签执行，完全隐藏来源
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (jsCode) => {
        const script = document.createElement("script");
        script.textContent = jsCode;
        // 伪装成页面常见脚本，增加迷惑性
        script.setAttribute("data-notion-app", "");
        document.documentElement.appendChild(script);
        // 执行后移除标签，但代码已留在内存中
        requestAnimationFrame(() => script.remove());
      },
      args: [code],
      world: "MAIN",
    });

    injectedTabs.add(tabId);
    console.log("[Notion Link Mention] 已注入 tab:", tabId);
  } catch (err) {
    console.error("[Notion Link Mention] 注入失败:", err);
  }
});

// tab 关闭或跳转时清理
chrome.tabs.onRemoved.addListener((tabId) => {
  injectedTabs.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url) {
    injectedTabs.delete(tabId);
  }
});

// 处理来自 bridge 的请求
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === "FETCH_METADATA") {
    fetchMetadata(request.url, request.options)
      .then((result) => sendResponse({ success: true, data: result }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

async function fetchMetadata(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(url, {
      method: options.method || "GET",
      headers: options.headers || {},
      signal: controller.signal,
      redirect: "follow",
    });

    clearTimeout(timeout);

    const body = await response.text();

    return {
      status: response.status,
      statusText: response.statusText,
      headers: Object.fromEntries(response.headers.entries()),
      body: body,
      url: response.url,
    };
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

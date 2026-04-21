document.addEventListener("DOMContentLoaded", async () => {
  const rulesContainer = document.getElementById("rules");
  const addBtn = document.getElementById("addRule");
  const status = document.getElementById("status");

  // 加载保存的规则
  const result = await chrome.storage.sync.get(["proxyRules"]);
  let rules = result.proxyRules || ["*.weixin.qq.com"];

  function renderRules() {
    rulesContainer.innerHTML = "";
    rules.forEach((rule, index) => {
      const div = document.createElement("div");
      div.className = "rule-item";
      div.innerHTML = `
        <input type="text" value="${rule}" placeholder="正则表达式，如: example.com" data-index="${index}">
        <button class="delete" data-index="${index}">删除</button>
      `;
      rulesContainer.appendChild(div);
    });
  }

  function saveRules() {
    const inputs = rulesContainer.querySelectorAll("input");
    rules = Array.from(inputs)
      .map((i) => i.value)
      .filter((v) => v.trim());
    chrome.storage.sync.set({ proxyRules: rules }, () => {
      status.className = "status success";
      setTimeout(() => (status.className = "status"), 1500);
    });
  }

  addBtn.addEventListener("click", () => {
    rules.push("");
    renderRules();
    saveRules();
  });

  rulesContainer.addEventListener("click", (e) => {
    if (e.target.classList.contains("delete")) {
      const idx = parseInt(e.target.dataset.index);
      rules.splice(idx, 1);
      renderRules();
      saveRules();
    }
  });

  rulesContainer.addEventListener("change", saveRules);

  renderRules();
});

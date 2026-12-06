import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./generated/katex.css";
import "./styles.css";
import "./components/PanelControls.css";

function renderStartupError(error) {
  const root = document.getElementById("root");
  if (!root) return;
  const panel = document.createElement("div");
  panel.className = "startup-error";
  panel.setAttribute("role", "alert");
  const title = document.createElement("h1");
  title.textContent = "评论管理器无法显示";
  const detail = document.createElement("p");
  detail.textContent = error?.message || String(error);
  const retry = document.createElement("button");
  retry.textContent = "重新加载面板";
  retry.onclick = () => window.location.reload();
  panel.append(title, detail, retry);
  root.replaceChildren(panel);
}

try {
  ReactDOM.createRoot(document.getElementById("root"), { onUncaughtError: renderStartupError }).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
} catch (error) {
  renderStartupError(error);
}

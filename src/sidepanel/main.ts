import "./styles.css";
import { AssistantApp } from "./App";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("找不到侧边栏根节点。");
new AssistantApp(root).mount();

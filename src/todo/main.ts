import { mountTodo } from "./todo.js";

const container = document.getElementById("app");
if (!container) throw new Error("Не найден контейнер приложения");
mountTodo(container);

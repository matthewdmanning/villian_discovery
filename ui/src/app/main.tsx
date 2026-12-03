import "@fontsource-variable/fredoka";
import "@fontsource-variable/nunito";
import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { demoApi } from "../shared/api.ts";
import { App } from "./App.tsx";
import { liveApi } from "./live-api.ts";
import { StoreProvider } from "./store.tsx";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <StoreProvider api={import.meta.env.MODE === "live" ? liveApi : demoApi}>
      <App />
    </StoreProvider>
  </StrictMode>,
);

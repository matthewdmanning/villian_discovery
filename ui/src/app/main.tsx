import "@fontsource-variable/fredoka";
import "@fontsource-variable/nunito";
import "./index.css";
import { api } from "virtual:library-api";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { StoreProvider } from "./store.tsx";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <StoreProvider api={api}>
      <App />
    </StoreProvider>
  </StrictMode>,
);

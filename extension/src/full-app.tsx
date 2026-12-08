import "@fontsource-variable/fredoka";
import "@fontsource-variable/nunito";
import "./panel.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../../ui/src/app/App.tsx";
import { StoreProvider } from "../../ui/src/app/store.tsx";
import { extensionApi, openInLibby } from "./extension-api.ts";
import { postToFable } from "./fable-review.ts";
import { chooseLibraryApi } from "./server-api.ts";

chooseLibraryApi(extensionApi).then((api) =>
  createRoot(document.getElementById("root") as HTMLElement).render(
    <StrictMode>
      <StoreProvider api={api}>
        <App openLoan={openInLibby} postReview={postToFable} showReviewStepNavigation={false} />
      </StoreProvider>
    </StrictMode>,
  ),
);

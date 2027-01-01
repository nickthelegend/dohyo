import "./polyfills";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/readex-pro";
import App from "./App";
import "./styles.css";
import "./components/motion.css";
import "./arena.css";
import "./social.css";
import "./push.css";
import "./desk.css";
import "./calls.css";
import "./games.css";
import "./people.css";
import "./quick.css";
import "./frame.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

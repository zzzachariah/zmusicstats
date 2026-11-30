import React from "react";
import ReactDOM from "react-dom/client";
import { MotionConfig } from "motion/react";
import App from "./App";
import AppleMusicDebug from "./components/AppleMusicDebug";
import { IS_UI_PREVIEW } from "./lib/runtime-mode";
import "./styles.css";
import "./components/report-layout.css";
import "./components/genre-slide.css";
import "./components/vinyl-brand.css";
import "./components/loading-footer-fit.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      {!IS_UI_PREVIEW && window.location.pathname === "/apple-music-debug" ? <AppleMusicDebug /> : <App />}
    </MotionConfig>
  </React.StrictMode>,
);

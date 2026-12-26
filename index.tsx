import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { APP_VERSION } from './services/appVersion';
import { checkFreshness } from './services/freshness';
import './index.css';
import 'katex/dist/katex.min.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// Asked once, as the page loads, and never again (ruling E151).
const liveBuild = checkFreshness(APP_VERSION, new URL('./', window.location.href).href, fetch);

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App liveBuild={liveBuild} />
  </React.StrictMode>
);
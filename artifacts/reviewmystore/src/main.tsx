import { createRoot, hydrateRoot } from 'react-dom/client';

import App from './App';

import './index.css';

const root = document.getElementById('root')!;

if (root.hasChildNodes() && root.dataset.ssrMetaOnly !== "true") {
  hydrateRoot(root, <App />);
} else {
  createRoot(root).render(<App />);
}

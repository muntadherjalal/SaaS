import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { registerConservativeSw } from './pwa/registerSw';
import './ui/theme.css';
import './styles.css';
import './ui/stitch.css';

void registerConservativeSw();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import { App } from './App';
import { SmoothScroll } from './smooth-scroll';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SmoothScroll />
    <App />
  </StrictMode>,
);

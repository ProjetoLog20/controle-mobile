import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AMBIENTE } from './api.js';
import './estilo.css';

// Faixa de ambiente (ex.: HOMOLOGAÇÃO) para ninguém confundir com produção.
if (AMBIENTE) {
  document.body.classList.add('com-ambiente');
  document.title = `[${AMBIENTE}] ${document.title}`;
}

createRoot(document.getElementById('raiz')).render(
  <StrictMode>
    {AMBIENTE && <div className="faixa-ambiente" role="status">Ambiente: {AMBIENTE}</div>}
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

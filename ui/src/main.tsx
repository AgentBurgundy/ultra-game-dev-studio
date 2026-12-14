import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles.css';
import App from './App';

// The webview accepts HTML file drops. Only the composers consume them.
// A stray drop on a different tab must not replace Studio with a local file.
function preventFileNavigation(event:DragEvent){
  if(event.dataTransfer?.types.includes('Files'))event.preventDefault();
}
window.addEventListener('dragover',preventFileNavigation);
window.addEventListener('drop',preventFileNavigation);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

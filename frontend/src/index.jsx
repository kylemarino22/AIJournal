import React from 'react';
import ReactDOM from 'react-dom/client'; // Use the new 'client' import
import App from './App.jsx';
import './index.css';


// This is the new way to render a React app
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
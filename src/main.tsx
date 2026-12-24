import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { EditorErrorBoundary } from './components/layout/EditorErrorBoundary.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <EditorErrorBoundary scope="ORVEX Editor">
    <App />
  </EditorErrorBoundary>,
);

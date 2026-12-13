import './styles.css';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installMock } from './mock';

installMock();

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);

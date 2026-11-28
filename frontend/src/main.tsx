import { createRoot } from 'react-dom/client';
import { Admin } from './Admin';
import { App } from './App';
import { applyStartLink, initializeTelegram } from './telegram';
import './styles.css';

const admin = /^\/admin\/?$/.test(window.location.pathname);
const telegram = !admin && initializeTelegram();
if (!admin) applyStartLink(telegram);
createRoot(document.getElementById('root')!).render(admin ? <Admin /> : <App telegram={telegram} />);

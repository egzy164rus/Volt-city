import './style.css';
import { UI } from './ui/UI';
import { Game } from './game/Game';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const app = document.getElementById('app')!;
const ui = new UI(app);
const game = new Game(ui);

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  (window as unknown as { deferredInstallPrompt?: BeforeInstallPromptEvent }).deferredInstallPrompt = event as BeforeInstallPromptEvent;
  ui.setInstallAvailable(true);
});

window.addEventListener('appinstalled', () => {
  (window as unknown as { deferredInstallPrompt?: BeforeInstallPromptEvent }).deferredInstallPrompt = undefined;
  ui.setInstallAvailable(false);
});

game.initialize().catch((error) => {
  console.error('Game initialization failed', error);
  ui.setLoading(1, 'Не удалось запустить 3D-движок');
  const label = document.getElementById('loading-label')!;
  label.textContent = 'Ошибка запуска. Проверьте поддержку WebGL и перезагрузите страницу.';
  label.style.color = '#ff9f90';
});

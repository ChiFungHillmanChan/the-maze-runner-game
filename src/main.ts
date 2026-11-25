import { Game } from './game/Game';
import './ui/styles.css';

const app = document.getElementById('app')!;
const ui = document.getElementById('ui')!;

// A random new-game seed is one of the two places Math.random is allowed.
const seed = Math.floor(Math.random() * 2 ** 32);
const game = new Game(app, ui, seed);
game.start();

if (import.meta.env.DEV) {
  console.log(`[shiftwall] seed ${seed}`);
  (window as unknown as { game: Game }).game = game;
}

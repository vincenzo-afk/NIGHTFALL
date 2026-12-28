import "./ui/styles.css";
import { Game } from "./core/Game";
import { Hud } from "./ui/Hud";
import { MainMenu } from "./ui/MainMenu";

const canvas = document.querySelector<HTMLCanvasElement>("#game")!;
const ui = document.querySelector<HTMLElement>("#ui")!;

// The game exists before any of these callbacks can be triggered by the user.
let game: Game;
const hud = new Hud({ resume: () => game.resume(), leave: () => game.leave(), vote: (mapId) => game.vote(mapId) });
const menu = new MainMenu((target) => game.join(target));
ui.append(menu.root, hud.root);
game = new Game(canvas, hud);
ui.append(game.touch.root);

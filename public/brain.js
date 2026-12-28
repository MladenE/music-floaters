// Runs a computer player's thinking away from the page, so the table stays smooth while Nona works out a move.
import { botAction } from './bot.js';

onmessage = ({ data }) => postMessage({ id: data.id, action: botAction(data.view) });

// Story mode: one opponent at a time, easiest first. `bot` is a style in bot.js.
// `winning` is said just before they go out.
export const STORY = [
  { name: 'Marina', bot: 'gentle', level: 'Easy', plays: 'Still learning. Never takes the discard and never swaps cards.', hello: 'Is it aces first? Go easy on me.' },
  { name: 'Finn', bot: 'eager', level: 'Easy', plays: 'Takes handy discards. Never swaps, and gets stuck with high cards.', hello: 'I beat Marina once. Once.' },
  { name: 'Coral', bot: 'steady', level: 'Normal', plays: 'Swaps for floaters, but still holds high cards too long.', hello: 'Leave a floater lying about and it’s mine.' },
  { name: 'Otto', bot: 'normal', level: 'Normal', plays: 'Swaps for floaters and throws high cards away early.', hello: 'Kings are heavy. I don’t carry them for long.' },
  { name: 'Reed', bot: 'hard', level: 'Hard', plays: 'Hides floaters, then goes out when you least expect it.', hello: 'Ready when you are.' },
  { name: 'Viola', bot: 'master', level: 'Hard', plays: 'Remembers every discard and thinks the whole round through.', hello: 'I count every card.', winning: 'This is my last bar!' },
];

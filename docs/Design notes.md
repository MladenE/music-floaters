# Design notes

Rules: [[Rules]] · Numbers: [[Balance]]

## Decided

- **Chords share a note length.** With mixed lengths, level 5 rounds ended after about one turn each
- **Keys go from easy to hard**, adding sharps and flats gradually, not up in semitones
- **Chords count in any order.** The deck covers one octave, so G major is laid as D, G, B. That also introduces inversions
- **Every chord needs its root and 3rd**, so E, G, B is always E minor and never Cmaj7 without its root
- **Naming a chord fixes what can be added.** A, C, E can be A minor, or C6 without its 5th
- **One wild per chord.** It hardly affects balance. It is there to keep chords clear to name
- **Level 6 chords must fit the key.** With any root, 72 of the 220 three-note combinations were chords and rounds were too short
- **Players pick a level** for games against the computer, online games and tournaments. The host picks online. Tournaments also pick 3, 5 or 13 rounds
- **A level 1 note counts as read** when it is played to the table as itself, not as a wild. A first version, easy to change in `story.js`
- **A wrong name never gives the right one away.** It shows the notes of the chord that was named next to the cards that were laid
- **Chords outside the key take their usual name**, so B♭ major in the key of G, not A♯ major
- **Background music starts switched off**, as it is always in F and would clash with the piles. It is still in Settings
- **Winning is not enough to move up a level.** A lucky deal can win, so there is a skill goal too

## In the app

- **Spelling follows the key.** F major shows B♭, not A♯. F♯ major shows E♯, not F
- **Low C and high C must look different**, though they match in sets and chords
- **Cards show the note on a stave**, not just its letter
- **Piles play aloud** when they are laid
- **Help fades by level**: note names go after level 2, glowing wilds after level 3 and highlighted piles after level 4. Settings can keep the note names
- **Opponents carry rules**, not just a playing style, because each level changes what is allowed

## Open questions

- Scale runs are rare from level 2. A scoring bonus for them is one idea, not tested
- Is it fun, and does it teach? Only real players can show that
- Is the level 1 goal too easy? Computer players who ignore it still meet it 95% of the time
- Is saying which reading a pile is, whenever a home note is in it, helpful or a nuisance?

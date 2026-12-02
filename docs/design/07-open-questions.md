# Open Questions

What the design still leaves open. Everything else in these docs is settled: on 2026-11-28 the user stated that whatever was agreed in the design discussion counts as decided, including Claude's proposals accepted without detailed review.

## Design

Nothing open.

## Known weak spots

Accepted for now; revisit after playtesting.

2. **Southeast Asian naval overlap.** Six of the thirteen Southeast Asian unique units are ships and may play alike.
3. **Late-era unique units.** Four unique units fall in the Industrial era and none in the Modern era, so staggered power peaks hold only for the first four eras.
4. **Three nations win most AI games.** In 90 AI-only games on the real map at the middle difficulty level (seeds 1–30, which the numbers were set on, and 301–360, which they were not) 暹罗 wins 24, 漠北 22 and 蜀 19; each of the twelve majors wins at least once, eight or nine of them in a batch of 30. The cap of 8 wins in 30 for a nation holds in one of the three batches (暹罗 10 and 漠北 10; 漠北 9; 暹罗 7). The three are three of the four majors that start with four provinces. 暹罗 is still out of everybody's reach: the nearest major is four provinces away by land and 26 hexes by sea, and since the AI declares no war it cannot carry to the enemy, nobody tries. Its trait was halved (+1 gold for each friendly nation, was +2), which took two of its wins. 漠北 wins by conquest and, when that fails, on the income of the cities it took. After the rules rework of 2026-12-02 (ports, the off-map ports, vassals barred from winning) the picture at the middle level is the same: 漠北 11, 蜀 8 and 暹罗 8 of 30 on seeds 1–30 with 6 different winners, and 蜀 7, 漠北 6 and 暹罗 6 on seeds 601–630 with 9. At Severe 漠北 wins more than before: 16 and 12 of 30 on those seeds, and 42 of 90 games on seeds 1–90 against 33 of 90 before the rework.
5. **Air power comes late, and later than it did.** Airfields need the Modern era, which starts on turns 110–128. A nation at war now buys the airfields of its cities near the enemy and every airfield strikes each turn, but strikes happen in only 5, 2 and 6 of 30 games at the middle level (2.7, 1.0 and 0.9 strikes a game; before the Modern techs were made dearer it was 12 of 30 games). At Hard and Severe, where the AI's techs now cost more, strikes fell from about 10 a game in half the games to 0.2 and 0.5 a game in 3 and 5 of 30: holding the Science victory back there also holds Aviation back.
6. **Conquest is back but can come early.** 6, 7 and 4 of 30 games end by conquest in the three batches. One game of the first batch ends on turn 106 and one of the second on turn 108, before the turn 110 the pacing asks for. Holding the vassals of the Industrial era to 3 instead of 4 removed the early game and half the conquests with it. After the rework of 2026-12-02 the share of conquests still swings from batch to batch: 10 and 4 of 30 at the middle level (seeds 1–30 and 601–630), 6 and 0 at Hard, 8 and 7 at Severe; one game of the middle level ends on turn 108 and one Severe game on turn 97.
7. **The Science victory sits on an edge.** It is finished on turns 140–150, so a few percent on the cost of the last techs decide whether a game ends by science or runs to turn 150: 13, 10 and 19 of 30 games in the three batches, and none of 30 with every city beyond the first adding 20% to tech costs instead of 15%. The share of each victory will move again with any change to yields. After the rework of 2026-12-02 it is 10 and 18 of 30 at the middle level (seeds 1–30 and 601–630), 9 and 17 at Hard, 6 and 15 at Severe. In about a third of the Science victories two or more nations finish the project in the same turn; the one with more science wins.
8. **The higher levels keep the pace less well.** At Hard and Severe the AI's techs cost 25% and 60% more, which holds the Science victory back (8 and 7 of 30 games on the seeds the numbers were set on, 11 and 12 on the others) and lengthens the Ancient era by three turns, but its larger cities shorten the Classical and Medieval eras: at Severe they last 17 to 27 turns, and only 78–81% of the eras played lie within 20–32 turns (92% at Hard, 98–99% at the middle level). Treasuries at the end are 8 turns of income at Hard and 10 at Severe, against 6 at the middle level: the richer AI finds fewer takers for its gifts.
9. **Gifts are the last use of gold.** A major nation that has built everything gives its surplus away for influence and favour. That empties the treasuries (about 6 turns of income at the end, from 14), but it is a thin use: a nation that is everybody's friend at favour 60 and suzerain of every city-state in reach has nothing left to spend on.
10. **Some wars within reach still take nothing.** The AI no longer declares a war it cannot carry to the enemy (阇婆, which lost 12 units a game in 20 wars across the sea without taking a city, now starts none). But in ten games 吐蕃 still takes no city in any of its 10 wars over the mountains, and loses more units than before (4.5 a game, was 1.8) because a leader out for conquest now holds out 36 turns; 高丽 and 大和 take cities by land now (1.1 and 0.5 a game, were 0 and 0.1) but 高丽's five wars across the sea, started with the two ships and the double strength the rule asks for, still take nothing.
11. **Tribes stand where they stood.** Nobody fights them, they never move, and one on a narrow pass closes it to settlers for the whole game. Settlers plan round them; a site behind one stays empty.
12. **Fear the interface does not list.** The two favour terms of the balance of power are in `FavourStanding.power`; the polity panel lists only `FavourStanding.terms`, so the causes it shows do not add up to the level it shows until it lists both.

13. **Ports the map only half supports.** The map draws rivers on hex edges and stops them short of the coast, and at 70 km to the hex neighbouring rivers touch. The port rule therefore follows hexes with a river on an edge and takes a river to have reached the sea two hexes short of it. That gives 楚, 豫章 and 吴 their ports on the Yangtze and 淮南 its port over Lake Hongze, as intended, and it also makes river ports of 昆明 and 景洪 (滇), of 万象 and 巴色 (澜沧) and of 郑州 (中州), whose fleets take the water in the Gulf of Tonkin and the Bohai Sea. No ship ever stands on a river: a fleet built upriver appears at the mouth, up to 12 hexes from its city. Drawing the rivers to the sea in the map pipeline would let the rule follow each river alone.
14. **Trade with the off-map ports is new and untuned.** A land port is in reach of every city within 40 hexes by land (天竺 from 39 city sites, 迦摩缕波 from 68) and the Western Ocean exit of every port, so most nations can now fill a slot with an off-map route worth 13 to 18 gold a turn. 岭南, whose trait doubles such routes, earns 28 to 34 from each.

## Numbers

15. All yields, costs, strengths and percentages in the docs are directions, not balanced values. The kits of [02-nations.md](02-nations.md) have their numbers, sized against a policy card but not balanced against each other.
16. Exact hex counts per nation and the city zones of each province come out of the map data pipeline.

## Technology

17. English names for nations are romanisations for now; the final English display names are not reviewed.
18. Audio was not discussed. The procedural rule implies synthesised sound.

## Resolved on 2026-11-28

- 西域, 坚昆, 极北 and 流鬼 are wasteland regions, not nations; the nation count is 50.
- Generic unit gaps filled; every class has a unit in every era.
- Canals stay available to every nation; 吴's trait changed to 漕运.
- Conquest victory is always 6 of the 12 major capitals; a vassal's capital counts.
- Added rules for experience, upgrades, strategic resources, embarking, city defence, pillaging, uses of gold, resource deals, off-map land ports and sea exits, vassals, economic ranking, settlers, tribes, automatic roads, city-state defence and conquest, and simplified-AI behaviour.
- 澜沧's trait, and the leader buffs of 秦, 夜郎 and 北海, changed to fit those rules.
- Era, class and piece character set for all unique units; kind and unlock tech set for all unique buildings.
- One-city nations stay playable; the imbalance is accepted.
- Every nation has its architectural family, its difficulty rating and its leader's AI personality, and every kit has its numbers: see [02-nations.md](02-nations.md).
- Tech prerequisites are drawn in [04-tech-and-policies.md](04-tech-and-policies.md); the stack and layout are in `CLAUDE.md`; the datasets and their licences are in `tools/pipeline/DATA.md`.

## Resolved on 2026-12-02

- Every part of every kit can be used from its nation's own starting land on the shipped map, and a test built from the kit data checks it ([02-nations.md](02-nations.md)).
- Ports: a city with the sea within 2 hexes, or on a river or lake that leads to the sea within 12, builds the harbour and ships; its ships appear on its roadstead. A lakeside city without a way to the sea builds the harbour only ([03-gameplay.md](03-gameplay.md)).
- A sea route to a sea exit has no range limit; a land port is reached within 40 hexes, and approached from the nearest land hex where none touches it. The gold a route earns for its length stops at 8.
- 晋's, 骆越's and 夜郎's traits are reworded to the land they have.
- The deal list shows the price the rules ask and pay, the seller's kit included.
- Dead heats are settled on science, culture, income, capitals and army, never on the order of the polities; a vassal cannot win while it is a vassal.

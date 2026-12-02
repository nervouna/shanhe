# Gameplay

A game is 150 turns over about two hours, so a turn averages under 50 seconds. The governing rule for every system is: fewer things to click per turn.

The numbers in this document are the ones the rules use now (`src/core/data.ts`). They are directions, not balanced values.

## Eras

Six eras of about 25 turns each: Ancient (上古), Classical (古典), Medieval (中古), Early Modern (近世), Industrial (工业), Modern (现代). The first is the shortest: in AI games at the middle difficulty level the leading major nation leaves the Ancient era on turn 20 or 21, and each later era lasts 19 to 34 turns for the first nation to enter it (20 to 32 in 98% of the eras played), so that the Modern era begins on turns 110–128.

## Yields

Five yields: food (粮), production (工), gold (金), science (科), culture (文).

Morale (民心) is a per-city satisfaction value. War weariness lowers it: the longer a war runs, the lower morale falls in every city. This is the brake on endless conquest. What morale is made of and what it does is under [Morale and unrest](#morale-and-unrest).

**The capital.** A nation's capital yields 50% more gold and science than the same city would elsewhere. It is the seat of government, and it counts for more the smaller the realm is: a nation of one city gets it on everything it has, a nation of six on a sixth.

War weariness rises by 1 for every turn a polity is at war, however many enemies it has, and by 5 when it loses a city. It falls by 5 when the polity takes a city, by 10 when a war makes a nation its vassal (demanded at the gates of the fallen capital, or by a peace in which the beaten nation submits), and by 2 for every turn at peace. It never goes above 60.

### What a hex yields

A worked hex yields food, production and gold: what its terrain gives, plus what stands on it. No single yield of a hex goes below zero.

| Terrain | Food | Production | Gold |
|---|---|---|---|
| Grassland | 2 | 0 | 0 |
| Plains | 1 | 1 | 0 |
| Tundra | 1 | 0 | 0 |
| Desert, snow, mountain | 0 | 0 | 0 |
| Coast | 1 | 0 | 1 |
| Lake | 2 | 0 | 1 |
| Ocean | 1 | 0 | 0 |

| On the hex | Food | Production | Gold |
|---|---|---|---|
| Hills | | +1 | |
| Forest, jungle | | +1 | |
| Marsh | −1 | | |
| Oasis | +3 | | +1 |
| Volcano | | | |
| A river on one of its edges | | | +1 |
| A resource (a specialty or a strategic resource) | | | +1 |

A resource adds its gold whether or not its owner knows the tech that reveals it. Ocean is in the table, but no city works it: citizens work coast and lake only (see [Citizens](#citizens)). A mountain is worked only when it carries an improvement.

### Improvements

One improvement per hex. A city builds it in its queue for a hex its citizens can work (or a mountain of its zone, for the improvements that may stand on one). The unique improvements of the nations are in [02-nations.md](02-nations.md).

| Improvement | Tech | Cost | Yield | Where |
|---|---|---|---|---|
| Farm | Farming | 30 | +2 food | Flat plains or grassland with nothing on it; hills too with New Crops |
| Mine | Mining | 30 | +2 production | Hills (of plains, grassland, desert, tundra or snow), bare or under forest or jungle |
| Pasture | Husbandry | 30 | +1 food, +1 production | Flat plains, grassland, tundra or desert with nothing on it |
| Fishery | Boats | 30 | +1 food, +1 gold | Coast or lake |
| Irrigation canal | Irrigation | 50 | +3 food | Flat plains, grassland or desert with a river and nothing on it |
| Canal | Irrigation | 60 | +1 production, +3 gold | Flat plains, grassland, desert, tundra or snow with a river, bare or marsh |

A pillaged improvement yields nothing for 10 turns (see [Combat](#combat)).

### A city's yields

A city's yields are added up in this order:

1. **The city's own hex** gives 2 food, 2 production, 2 gold, 1 science and 1 culture, whatever its terrain. No citizen works it.
2. **The hexes its citizens work**, one each: the tables above, the improvement, +1 food on water for a harbour, and what traits and cards add to hexes of a kind.
3. **Its people**: 1 science and 1 gold for every 2 citizens, rounded down.
4. **Flat yields**: those of its buildings ([04-tech-and-policies.md](04-tech-and-policies.md)), of traits, leaders and cards, and 1 gold for each of the nation's specialties (see [Resources](#resources)).
5. **Percentages**, all added together for each yield and applied once, rounded down: buildings, cards, traits, the capital's 50% on gold and science, city-state bonuses, the difficulty level.
6. **Morale**, on production and gold only (below).

### Morale and unrest

Morale is a number from 0 to 100, worked out for each city every turn:

| | Morale |
|---|---|
| Base | 100 |
| War weariness of its owner (0–60) | minus the weariness |
| Unrest (the turns after a capture) | −30 |
| A leader's buff or a unique building that names morale | as it says (+5 each) |

Morale has no levels and no thresholds. It scales the city's production and gold, after the percentages: at morale 100 the city has all of both, at morale 0 half, and in between in a straight line (`0.5 + 0.5 × morale / 100`). A nation at the highest war weariness, 60, therefore keeps 70% of the production and gold of its cities. Food, science and culture are not touched, and no city revolts or changes hands for low morale.

**Unrest** lasts 8 turns from the capture of a city (one leader shortens it by a turn). While it lasts the city's production is 0, whatever its morale, nothing can be bought in it, and its morale is 30 lower. Its citizens work, eat and grow as usual.

## Cities

- City sites are preset (see [01-world-and-map.md](01-world-and-map.md)). A nation starts with its capital alone. On the shipped map its own land holds 1 to 4 city sites, the capital's included (2 for half of the nations; 9 have the capital's alone, 11 have four), so a nation that builds on all its sites and neither settles nor conquers ends with 1 to 4 cities. More come from the 21 city sites of the wasteland and from conquest, and nothing limits their number.
- Population runs from 1 to 20.
- **Citizens are assigned to hexes automatically.** The player only sets a city focus: balanced, food, production or gold (see [Citizens](#citizens)).
- One build project at a time, with a queue. Options: buildings, units, improvements, a city on one of the nation's own sites and, in the capital, the stages of the endgame project.
- **There are no worker units.** An improvement is chosen in the city's build queue and then placed on a hex on the map.
- **City projects.** A city with nothing else to do can turn its production into something else. There are three: 庆典 Festival (Ritual) gives 1 culture for every 4 production, 铸钱 Minting (Currency) 1 gold for every 2, and 修书 Compilation (Writing) 1 science for every 4. A city project is queued like a building, costs nothing and is never finished: every turn in which it is the city's current item the turn's production is converted, in whole points (what is left over stays stored), until something else is queued behind it. Minted gold is income and counts for the Economic victory; the science goes to the research at hand, the culture towards the next policy card. A city project cannot be bought, and nothing that speeds up buildings speeds it up.
- A captured city goes through a period of unrest (see [Morale and unrest](#morale-and-unrest)).
- **City defence.** A city has 130 HP, and 50 more with walls. Once it has walls it makes one ranged counter-strike per turn. When its HP reaches zero, a melee land unit entering the hex captures it. A city regains 10 HP in a turn in which nobody attacks it. Its strength and what a capture does are under [City strength and capture](#city-strength-and-capture).
- **Mustering.** A new unit appears on its city's hex or, when that is taken, on the nearest free hex it may stand on within 3 hexes of the city. With no such hex the unit waits. A ship musters the same way round the roadstead of its port (below).

### Citizens

- **What a city works.** There is no working radius. A city's citizens work the land hexes of its own zone, whatever their distance from the city, and the coast and lake hexes within 2 hexes of its site (a water hex in reach of two sites belongs to the nearer one). Each citizen works one hex. The city's own hex, ocean, and mountains without an improvement are not worked.
- **Focus.** The citizens take the hexes with the highest score, and the focus sets what each yield counts for. Science and culture that a trait or card puts on a hex count as gold does.

| Focus | Food | Production | Gold |
|---|---|---|---|
| Balanced | 3 | 2 | 1 |
| Food | 6 | 1 | 1 |
| Production | 2 | 6 | 1 |
| Gold | 2 | 1 | 6 |

- **Nobody starves for a focus.** If the hexes chosen would not feed the city, the citizen on the hex poorest in food moves to the free hex richest in food, again and again, until the city is fed or no free hex is richer.

### Growth and production

- **Food.** Every citizen eats 2 food a turn. What the city yields beyond that goes into its store; what it lacks comes out of it.
- **Growth.** A city of population `p` grows when its store holds `5 + 5 × p` food: 10 for the second citizen, 55 for the eleventh, 100 for the twentieth. That food is taken from the store and the rest is kept, up to the amount the growth took. A city of 20 does not grow. 真腊's trait lowers the food needed by 10%.
- **Starvation.** A city whose store would fall below zero loses a citizen in that turn, and the store is set to zero. A city of one citizen loses nobody.
- **Production.** The city's production of the turn is put into the first item of its queue. When the item's cost is reached the item is finished, and what was put in beyond the cost goes to the next item. At most one item is finished per turn. A city with an empty queue stores nothing: its production of that turn is lost. Taking the first item out of the queue loses what was put into it, and so does buying a building the city is working on.
- **Bonuses to one kind of item** (a card's +15% for units, a leader's for walls) are applied to the turn's production while the city works on an item of that kind.
- **Settlers and new cities.** A settler costs 50 production, and 25 more for every settler its nation has finished before, built or bought: 50, 75, 100, 125 and so on. A city of any size may build one, and it costs the city no citizen. Founding a city on one of the nation's own sites is a queue item of 60 production and needs no settler; it cannot be bought. A new city has 1 citizen and no buildings.

### City strength and capture

A city fights with one strength, when it is attacked and when its walls strike:

`6 + half the unit strength of its owner's era + half its population`

The unit strength of the era is the 20 to 84 of the strength curve (see [Combat](#combat)). Walls add 20% to that, and what traits, leaders and the difficulty level give is added to the same percentage. A unit of the owner standing in the city then adds a quarter of its own strength, as its level and its wounds leave it. A city of 1 citizen in the Ancient era has a strength of 16.5; one of 10 citizens in the Modern era 53, and one of 20 citizens with walls 69.6.

- **Hit points.** 130, and 180 with walls. A damaged city is as strong as a whole one.
- **An attack on a city's hex is an attack on the city.** A unit inside is not hit, and it is destroyed when the city is taken.
- **Wearing it down.** Every unit that can attack can attack a city, and so can an air strike. A city at 0 HP that nobody attacks regains 10 HP a turn like any other.
- **Taking it.** Only a melee land unit takes a city, by attacking it at 0 HP, from the land or from the water next to it. Ships and ranged units wear a city down and cannot take it.
- **After the capture.** The city and its zone change owner. The city keeps its people and its buildings, has half its full HP, loses its queue and what was put into it, and is in unrest for 8 turns.
- **A captured capital.** The nation's seat moves to another of its cities, and its vassals go free. Whoever takes a nation's last city annexes it: the land it still holds goes to the captor and its units are removed.

### Ports

A port is a city that may build the harbour and ships. Where a trait or a leader's buff gives something to a coastal city (越's and 满剌加's leaders), it means a port. Where a rule is about a ship lying off a city (a ship's bonus for attacking a coastal city, the AI's count of the cities it guards with a navy and of the neighbours it can reach by sea), it means a city whose site is next to the sea. There are two kinds of port:

- **Sea port.** The sea (a coast hex) lies within 2 hexes of the city's site: the distance at which a city works water.
- **River port.** The site has a river on one of its edges, or a lake within 2 hexes, and that waterway leads to the sea within 12 hexes. The way is counted along hexes that have a river on an edge and along lake hexes, down to the first of them that has the sea within 2 hexes, and those last hexes are counted in: the map does not draw the last stretch of a river. At a scale of 70 km to the hex every river on the map is a great one.

Every port has a **roadstead**, the hex where its ships take the water and where its sea trade is loaded: the city itself where the site is next to the sea, otherwise a coast hex, namely the sea nearest to the site (sea port) or the mouth of its river (river port). A new ship appears on the roadstead or, when that is taken, on the nearest free water hex within 3 hexes of it. Ships never sail a river hex and never stand on land: a fleet built up the river joins the game at the river's mouth, and from there it moves like any other ship. A port's sea trade routes start on its roadstead, and routes to it end there.

A city with a lake within 2 hexes and no such way to the sea may still build the harbour (it works the lake, and the harbour adds its trade route), but no ships: they would have nowhere to go.

On the shipped map 56 of the 149 city sites are next to the sea, 9 more are sea ports and 14 are river ports, among them 楚's and 豫章's capitals on the Yangtze and the Gan, whose fleets take the water at the mouth of the Yangtze; 9 sites are lake harbours.

## Movement

Every unit has movement points, given back in full when the turn ends:

| Unit | Movement points |
|---|---|
| Infantry, ranged, siege | 2 |
| Cavalry, ships, the settler | 4 |
| Tribe | 0: it never moves |

Some unique units have one more or one fewer ([02-nations.md](02-nations.md)).

| A step | Costs |
|---|---|
| Onto a land hex | 1 |
| … that is hilly | +1 |
| … that carries forest, jungle or marsh | +1 |
| Across a river, unless both hexes carry a road | all the unit has left |
| From land onto water or from water onto land (embarking, landing) | all the unit has left |
| From water onto water, for ships and embarked land units alike | 1 |
| From a road hex onto a road hex | ½, or ¼ on a railway (see [Roads](#roads)) |

- **A unit with any movement left may take a step**, whatever the step costs; it then has none left. An infantry unit with 2 points can enter a forested hill, which costs 3.
- Mountains and the land outside the play area cannot be entered. One unit stands on a hex. A unit may stand in a city of its own; nobody enters a city of another polity except by taking it.
- **Borders.** A unit may be on its owner's land, on land that is nobody's, on the land of a polity it is at war with, and on land that an agreement opens to it (open borders, an alliance, vassalage). Other land is closed.
- **Water.** A land unit embarks by stepping onto coast or lake once its owner knows Boats. Ocean is closed to ships and embarked units alike until their owner knows Compass. An embarked land unit keeps its own movement points.
- **There are no zones of control.** An enemy unit next to the way neither stops nor slows a move.
- Traits and unique units change some of this for their owners (fording rivers, ignoring hills or rough ground, faster roads at home); those are in [02-nations.md](02-nations.md).

## Roads

Roads are never built by hand. They form automatically between a nation's own cities and along land trade routes, and upgrade to railways automatically after the Railway tech.

- At the end of every turn each city is joined to its two nearest cities of the same owner within 10 hexes, where a land path of at most 16 hexes connects them. The path depends on the terrain alone, and a road once built stays whoever owns the land later.
- A land trade route lays a road along its whole path when it is opened.
- A step from a road hex onto a road hex costs half a movement point, whatever the terrain, and crosses a river without ending the turn. Anybody who may be on the hexes uses the road.
- Roads on the land of a nation that knows Railway become railways, and stay railways. A step between two railway hexes costs a quarter of a movement point.

## Gold

Gold pays building and unit upkeep. A unit costs 1 gold a turn, and two units per city are kept for nothing. A treasury never goes below zero: a polity that cannot pay stays at 0 gold and disbands its newest unit, one every turn until it can pay again.

**The supply limit.** A polity's cities and people supply a certain number of fighting units, on land and at sea: 2, plus 1.5 for every city, plus 1 for every 6 citizens, rounded down. A nation of four cities and 24 citizens supplies 12. Units beyond the limit can be kept, but each costs more than the one before: the first 1 gold a turn on top of its upkeep, the second 2, the third 3, so five units too many cost 15 gold a turn and ten cost 55. No policy card or trait lowers that. Settlers and tribes are not counted. This is what keeps the map of the middle game from being carpeted with pieces: an army is as large as the realm behind it, and a rich nation pays dearly for more. For the same reason wasteland holds one tribe for every 80 hexes of a zone, and at least one in each.

Beyond upkeep, gold can:

- buy a building or unit outright instead of waiting for production;
- upgrade units;
- be gifted to city-states for influence;
- be used in diplomatic deals.

Buying costs 3 gold per point of production cost, and what was already put into the item does not count. A city buys only what it could build, and not while it is in unrest. A bought unit appears at once and moves from the next turn; a bought building works at once. Improvements, city foundings and the endgame project cannot be bought. A settler is bought at its current cost, three times 50, 75, 100 and so on.

Upgrading a unit costs 2 gold for every point of production by which the new unit costs more than the old one (see [Combat](#combat)).

A gift of gold goes to a city-state for influence (1 for every 2 gold) or to a nation for favour (1 for every 10 gold).

## Resources

- **Specialties**: one luxury resource per nation, tradeable (see [02-nations.md](02-nations.md)). Every different specialty a nation has, on its own land or bought, gives +1 gold in each of its cities, up to five specialties.
- **Strategic resources**: horses, iron, coal, oil, rare earths. Each appears on the map when its tech is researched. Building a unit that depends on one requires at least one source, owned or obtained by trade. Quantity is not counted. A nation whose unique unit depends on one has a source on its own starting land ([02-nations.md](02-nations.md)).

## Trade

- Trade routes are abstract slots, unlocked by techs and buildings. There are no caravan or cargo units.
- Each route has a path drawn on the map. Units standing on the path can pillage it, and some nations tax routes that pass through them.
- Off-map trade partners come in two kinds:
  - **land ports** on the edge of off-map land (towards Central Asia and India), usable from the Currency tech;
  - **sea exits** on the western and eastern sea edges of the map, usable from Ocean Navigation. The Pacific exit belongs to 吕宋 alone.

The rules of a route:

- **Slots.** Every nation and city-state has one slot from the start. Currency, Guilds and Banking add one each, the nation's first harbour adds one, and so does each Commerce city-state it is suzerain of. A route that loses its slot ends.
- **Destinations.** A route runs from one of the owner's cities to another city (its own, a city-state's, or a foreign one whose owner it is not at war with) or to an off-map port it has unlocked. One route per destination.
- **Path.** Between two cities the route takes a land path of at most 24 hexes if there is one, and otherwise a sea path of at most 40 hexes. A land path avoids the land of the owner's enemies and prefers roads (a hex without a road counts double). A sea path needs Boats and keeps to coast and lake until the owner knows Compass; it runs from the water by the city, or from the roadstead of its port, to the water or the roadstead of the other (see [Ports](#ports)), so a city that is no port trades by land only.
- **Off-map ports.** A land port is reached by land, a sea exit by sea. The caravans to a land port go farther than those between cities: up to 40 hexes (60 for 陇右), so that every land port is within reach of some nation's own city sites; the route ends on a land hex next to the port or, where mountains or off-map land leave none (大宛), on the nearest one within 2 hexes. A sea route to a sea exit has no range limit at all: with Ocean Navigation any port from which a sea path leads to the exit can open one, over the open sea.
- **Income**, in gold per turn for the owner: 3, plus 1 for every 5 hexes of the path (at most 8, the worth of the longest path between two cities), plus 1 for every 5 citizens of the two cities together, plus 2 for every specialty that only one of the two cities' zones has. A port stands in for the second city with a flat 6. A route between two cities of the same nation earns half. A trade pact with the destination's owner adds 50%.
- **A trade pact is not needed for a route.** Peace is enough; the pact makes the route worth half as much again.
- **Ending.** A route ends when its owner goes to war with the destination's owner, when the owner loses the city it starts from, or when it is cancelled. A destination that changes hands keeps the route unless its new owner is at war with the route's owner.
- **Pillage.** A military unit of a polity at war with the owner, standing on a hex of the path (a ship for a sea path), can pillage the route: the pillager takes three turns of its income, and the route earns nothing for 5 turns.
- A route to a city-state gives its owner influence there, and a route to another nation's city raises favour between the two.

## Combat

- One unit per hex.
- Units have 100 HP. Damage is computed from the strength difference of the two sides, with a small random factor (see [How a fight is resolved](#how-a-fight-is-resolved)).
- Five classes: infantry, ranged, cavalry, siege, naval (see [The classes](#the-classes)).
- **Air power is simplified.** In the modern era it is a ranged strike launched from a city with an airfield. There are no air units.
- Strength curve: 20 in the ancient era and 84 in the modern era, rising by a third per era (20, 27, 36, 47, 63, 84).
- **Experience.** Units gain experience in combat and have three levels; each level adds 10% strength. There are no promotion trees. The levels come at 8, 20 and 40 experience. An attack gives the attacker 4, whether on a unit or on a city; being attacked and surviving gives the defender 2; destroying a unit gives 3 more to whoever did it. The strike of a city's walls and an air strike give nobody experience.
- **Upgrades.** Inside its own borders a unit can be upgraded with gold to the nearest later unit of the same class that its owner can build. The price is 2 gold for every point of production by which the new unit costs more than the old one: 24 gold from warrior to swordsman, 120 from rifleman to mechanised infantry. One leader's buff lowers it by 10%. The unit needs movement left and has none afterwards; it keeps its HP, its experience and its level.
- **Crossing water.** Land units embark automatically when they step off the coast: onto coastal water after Boats, onto ocean after Compass. An embarked unit defends at half strength, and a melee unit that attacks from the water attacks at half strength.
- **Pillaging.** A unit can pillage an improvement, disabling it for a time and earning gold, or a trade route it stands on. The improvement must belong to a polity the unit's owner is at war with. It yields nothing for 10 turns and then works again by itself; the pillager gets half its production cost in gold. Pillaging takes the rest of the unit's turn. Where both stand on the hex, the improvement is pillaged first.
- Roster: one generic unit per class per era, 30 in total, plus 50 unique units. The generic roster is in [04-tech-and-policies.md](04-tech-and-policies.md).

### The classes

A generic unit's numbers follow from its class and its era. Strength is a share of the era's strength (20, 27, 36, 47, 63, 84), cost a share of the cost of the era's infantry (24, 36, 54, 81, 122, 182 production), both rounded.

| Class | Strength | Ranged strength | Range | Movement | Cost | Against a city |
|---|---|---|---|---|---|---|
| Infantry | 100% | — | melee | 2 | 100% | — |
| Ranged | 70% | 90% | 2 | 2 | 100% | — |
| Cavalry | 110% | — | melee | 4 | 125% | −25% |
| Siege | 50% | 80% | 2 | 2 | 120% | +100% |
| Naval | 100% | — | melee | 4 | 125% | −25% |

- A unit with a range always shoots, at a hex next to it too, and it shoots with its ranged strength. It defends with its strength, which is the lower of the two.
- Ships are melee units: a ship attacks what is next to it, on the water or on land, a city included. A melee land unit attacks land hexes only.
- The settler has no strength, moves 4 and costs 50 (see [Growth and production](#growth-and-production)). A tribe has a strength of 24; it defends its hex and attacks nobody.
- A unique unit starts from the generic unit it replaces; what it changes is in [02-nations.md](02-nations.md).

### How a fight is resolved

**Damage.** One side deals the other

`30 × e^(0.04 × (its strength − the other's strength))`

times a random factor between 0.8 and 1.2, rounded, and never less than 1 or more than 100.

| Strength difference | −20 | −10 | 0 | +10 | +20 | +30 |
|---|---|---|---|---|---|---|
| Damage dealt | 11–16 | 16–24 | 24–36 | 36–54 | 53–80 | 80–100 |

- **Melee.** Both sides deal damage, each with a roll of its own: the attacker with its attack strength against the defender's defence, the defender with its defence against the attacker's attack strength. If the defender is destroyed, the attacker survives with at least 1 HP and takes the hex, if it may stand there. Otherwise the attacker takes its damage and may be destroyed itself.
- **Ranged.** A ranged attack draws no damage back. The target must be within the range; nothing between the two blocks the shot. The attacker's owner must see the unit it shoots at, or know of the city ([Fog of war](#fog-of-war)).
- **A unit that cannot fight** (a settler) is destroyed by any attack.
- **An attack takes all the movement the unit has left**, and it needs some left, so a unit attacks once a turn. Attacking, like moving, ends a unit's fortification.
- **Against a city** the attacker's strength is set against the city's strength (see [City strength and capture](#city-strength-and-capture)), and a melee attacker takes damage back from it. For that answering damage the attacker counts with its plain strength: its class's percentage against cities and a river in between do not count, an attack from the water does. A city with walls also strikes back once a turn, at the first attacker within 2 hexes whose attack leaves the city with HP and that is still alive: the city's strength against the unit's defence. That is on top of the damage a melee attacker has already taken.
- **An air strike** sets a strength of 76 against the city's strength or the unit's defence ([04-tech-and-policies.md](04-tech-and-policies.md)).

**Strength.** A unit's strength in a fight is the strength of its type, multiplied by each of these that applies:

| What | When | Strength |
|---|---|---|
| Wounds | Always, attacking and defending | `50% + 50% × HP / 100`: 75% at half HP |
| Experience | For each level | +10% |
| Hills | Defending on a hilly hex | +25% |
| Fortified | Defending | +25% |
| River | A melee attack across a river edge | −20% |
| Embarked | A land unit defending on water | −50% |
| From the water | An embarked melee land unit attacking | −50%, less what a trait or a unique unit takes off |
| Class | Attacking a city | Cavalry and ships −25%, siege +100% |
| Policy cards, the trait, the leader, the abilities of a unique unit, a unique improvement the unit stands on in its owner's land, the difficulty level, what the owner of the land does to enemies on it | As each says | Their percentages are added together and applied once |

A unit that is fortified on hills therefore defends at 1.25 × 1.25 of its strength. In a melee the river and the attack from the water weaken the attacker for the damage it takes back as well.

**What the rules do not have.** No bonus for flanking or for support from neighbouring units (two unique units and one leader's buff count the friends next to the unit; that is their own), no zones of control, no defence bonus for forest, jungle or marsh or for standing behind a river against a shot, and nothing for the terrain the attacker stands on.

**Fortifying.** A unit that can fight and is not embarked can fortify. It takes the movement the unit has left, counts from that moment, and lasts until the unit moves, attacks or pillages. A sleeping unit has no bonus.

**Healing.** When the turn ends, a unit that has not moved, attacked, pillaged or demanded vassalage in it regains 20 HP on its owner's land and 10 HP anywhere else, on water and on enemy land too. It need not be fortified. Leaders, traits and unique units add to that for their own ([02-nations.md](02-nations.md)).

### Fog of war

- **Sight.** A polity sees every hex within the vision of its units (2 hexes) and its cities (3 hexes), plus what modifiers add, and what its allies and its vassals see. An overlord sees for itself and through its vassals; a vassal does not see through its overlord. Open borders and trade pacts share nothing.
- **Memory.** The major nations and the player remember every hex they have seen. Everybody else lives in the present.
- **What is always known.** Terrain, borders and the preset city sites are on the map. So are the capitals the polities started with. The strength of a nation's army is public, as its score is.
- **What fog hides.** The units on a hex that is not in sight, and whether a city stands on a site that was never seen.
- **Targets.** An attack or an air strike needs a unit its owner sees, or a city its owner knows of: one whose site it has seen, or a starting capital.
- **The AI** plans with what its polity sees or remembers. It counts as threats and as enemy ships only the units it sees, strikes from the air only at what it sees, and marches on the cities it knows of; with none known it marches on the nearest city site in enemy land.
- The observer sees everything.

Rules that the nation kits added to combat and to the AI (attacks from the water, attrition, tolls, vision ranges, AI navies) are listed under "Rules added for the kits" in [02-nations.md](02-nations.md).

## Diplomacy

- A favour score between each pair of nations.
- Five agreements: trade pact, open borders, alliance, vassalage, truce.
- **Resource deals.** Specialties and strategic resources can be traded for gold per turn.
- **Vassals.** A vassal pays 20% of its income to its overlord and joins the overlord's wars. Vassalage ends if the overlord loses its own capital. A vassal's capital counts as held for the Conquest victory.
- A nation whose capital has been beaten down to 0 HP can be made a vassal there and then, instead of losing the city (see [Vassals](#vassals)). Taking the capital does not do that: a captured capital is a captured city.
- City-state influence and suzerainty are described in [01-world-and-map.md](01-world-and-map.md).

### Favour

Favour is a number from −100 to 100 for each pair of nations, starting at 0. Each turn it moves one point towards the sum of what stands between the two:

| Standing | Favour |
|---|---|
| Shared border | −5 |
| At war | −60 |
| Trade pact | +15 |
| Open borders | +10 |
| Alliance | +30 |
| Vassalage | +15 |
| Resource deal (each, at most two) | +5 |
| Trade route between them (each, at most two) | +5 |
| Shared enemy (each, at most two) | +10 |

**The balance of power.** The nations in the race for victory (the major nations and the player) are measured on three tracks, one for each victory: the gold a nation has earned in all, the science it has gathered in all, and the strength of its army. On each track its figure is set against the average of all of them. A figure far enough above the average is a lead, and the nation is feared for the largest of its leads:

| Track | A lead begins at | It is complete at |
|---|---|---|
| Income | 1.25 times the average | 1.75 times |
| Science | 1.5 times | 2.3 times |
| Army | 2.2 times | 3.6 times |

A complete lead is feared at 50, a lead halfway at 25. Every stage of the Tiangong project a nation has completed adds 15 to its fear on the science track. Nothing is feared before turn 26, and the fear counts in full only from turn 90 on (at turn 45 for half): nobody minds who is ahead in the first age. The fear is public: it is worked out from the figures the victory screen shows.

| Standing | Favour |
|---|---|
| Fear of the leader: between a feared nation and every nation feared less | minus its fear, down to −50 |
| A common threat: between two nations that both stand against a leader feared at 12 or more | +15 |

A nation stands against a leader if it is feared less, is neither its ally, its vassal nor its overlord, and is either in the race itself or shares a border with it. The world then turns against the leader in ways that follow from favour: as favour falls, majors refuse it a new trade pact (below favour −10) and so do the other nations (below −20), open borders and alliances with it are no longer signed, and those who stand against it sign with each other more readily. The agreements a leader already has are kept, and each of them holds favour up. Three reactions go beyond favour:

- **Wars of containment.** An AI major that is nobody's vassal, has no war of its own and whose war weariness is at most 20 declares war on a leader feared at 20 or more once its favour with the leader is down to −15, if it can reach the leader's land (its allies' land counts as its own for that) and it, its allies, its vassals and everybody already at war with the leader are together 1.1 times as strong as the leader with its allies, vassals and cities. A leader out for learning or wealth, which starts no other war, joins this one. A major choosing a war of its own picks a feared leader it can beat before any other target, the most feared first.
- **Vassals drift away.** A vassal whose favour with its overlord has fallen to −10 leaves it, once the vassalage is 10 turns old, unless the overlord's army is at least 1.5 times its own.
- **Knowledge leaks.** A tech that a feared nation knows costs every nation that is feared less 1% less for each point of that fear, on top of the catch-up discount.

Events change it at once: declaring war −30 (−15 more when it breaks an agreement, and −15 with each ally of the attacked nation), making peace +10, an agreement or deal that runs its full term +5, one that is cancelled or goes unpaid −15, a gift of gold +1 per 10 gold.

### Agreements

An agreement is proposed with an action. An AI answers at once; a human player gets a pending offer that stays open for 10 turns, the same way a peace offer does. Only nations make agreements.

**War and peace.** A war cannot end before it is 10 turns old: until then neither side can make peace. An AI that wants peace with a human player leaves an offer, which the player can take up for 10 turns; then it lapses like any other offer, and the AI waits another 10 turns before it offers again. While no offer stands, the player's own proposal is answered on its merits.

| Agreement | Effect | Term |
|---|---|---|
| Trade pact | Trade routes between the two earn 50% more | 30 turns |
| Open borders | Each side's units may enter and cross the other's land, but not its cities | 30 turns |
| Alliance | When one is attacked the other goes to war with the attacker; opens borders; the Vertical and horizontal alliances card counts against any enemy an ally is also at war with | Until cancelled |
| Vassalage | See below | Until the overlord releases the vassal or loses its own capital |
| Truce | Follows every peace: no war between the two | 10 turns |

- A trade pact, open borders and an alliance can be cancelled after 10 turns. War between the two ends them at once.
- A nation has at most two alliances. An alliance is defensive: an ally does not follow its partner into a war the partner starts, and an ally that is also allied with the attacker stays out.
- War cannot be declared on an ally: the alliance has to be cancelled first.
- An ally that was drawn into a war is at war in its own right: it stays in until it makes its own peace, whatever the attacked nation does.
- A truce between two nations is listed among their agreements. Peace with a city-state brings the same 10 turns without war, but no agreement: city-states make none.
- When an agreement that opened borders ends, units standing on the other's land are moved out.

### Vassals

- At the gates of an enemy nation's fallen capital (0 HP), a melee land unit can demand vassalage instead of taking the city. The city stays with its owner, the war between the two ends, and the owner becomes a vassal. City-states cannot be made vassals. The demand is not an offer: the owner is not asked. It is made from a land hex next to the city by a unit with movement left, on the city that is the nation's seat at that moment, and neither side may be a vassal already. It uses up the unit's turn and leaves the city with half its full HP.
- A nation can also be asked to become a vassal without a war.
- **Submission.** An AI nation that has lost a city in a war and asks an enemy at least 1.5 times as strong as itself for peace pays for the peace with its freedom: if the enemy accepts, it becomes the enemy's vassal. A human player who asks for peace never submits this way, and a player who accepts such an offer gets the vassal.
- **How many vassals.** A nation can hold 1 vassal in the Ancient era, 2 in the Classical and Medieval eras, 3 in the Early Modern era, 4 in the Industrial era and 5 in the Modern era. At that number a demand, a proposal or a submission is refused; the vassals it has stay.
- A new vassal lets its own vassals and allies go. Its wars end, except those its overlord is also fighting, and it joins the rest of its overlord's wars.
- A vassal pays 20% of its income (city gold and trade routes) to its overlord each turn. It joins every war its overlord enters and leaves it when its overlord makes peace. It cannot declare war or make peace itself, and war is declared on its overlord, not on it. Overlord and vassal have open borders.
- An overlord can release a vassal at any time. A vassal is also freed when its overlord loses its own capital or is annexed, or itself becomes a vassal. A vassal that has come to dislike an overlord too weak to hold it leaves by itself (see the balance of power under [Favour](#favour)). That holds for a player who is a vassal as well: the rules take the player out of the tie on the same terms, and the interface says them when the tie begins (doc 05, "The player as a vassal").
- For the Conquest victory a major nation's original capital held by a vassal counts for the overlord.
- A vassal cannot win the game while it is a vassal (see [Victory](#victory)).

### Resource deals

- A nation sells a specialty or a strategic resource it has on its own land to another nation for gold per turn, for 20 turns. Quantity is not counted: the seller keeps its own use and can sell the same resource to several buyers.
- A bought strategic resource lets the buyer build and upgrade to the units that need it. Units already built stay when the deal ends.
- A deal ends early when either side cancels it, when the two go to war, when the seller loses the resource, or when the buyer cannot pay.
- A deal is made only if the buyer holds at least one turn's price. An offered deal that is accepted while the buyer does not is refused with that reason, and the offer goes on waiting: it can be accepted once the gold is there, declined, or left to run out.

### How the AI decides

- A major nation accepts a trade pact at favour −10 or more, open borders at 5, an alliance at 30. It never becomes a vassal by agreement.
- A nation on the simplified AI accepts a trade pact at favour −20 or more, open borders at favour 5, an alliance at 10, and vassalage at favour 40 when the other is five times as strong.
- **A leader's personality shifts these thresholds.** The favour an AI needs for any agreement is 10 higher under a Warlike leader, 5 lower under a Mercantile one and 10 lower under a Diplomatic one ([02-nations.md](02-nations.md)); the other personalities leave it as it is. A Warlike major therefore accepts a trade pact at favour 0, open borders at 15 and an alliance at 40, and a Diplomatic one at −20, −5 and 20. This holds for the nations on the simplified AI too: each has a leader. A major proposes open borders and an alliance at the same shifted favour. Traits that make an agreement easier or harder to get ([02-nations.md](02-nations.md)) move the threshold further.
- Nobody allies with an ally of its enemy or an enemy of its ally.
- A resource is sold at 4 gold a turn (strategic) or 2 (specialty) to anyone at favour −20 or more, and bought at that price by a nation that has a use for it and the income to pay.

## Victory

| Victory | Condition |
|---|---|
| Conquest | Hold 6 of the 12 major nations' original capitals at the same time |
| Science | Complete the endgame project 天宫工程 (Tiangong Project): three stages built in the capital, requiring Rocketry, Electronics and Information Networks. In AI games at the middle difficulty level it is finished on turns 140–150 |
| Economic | Highest cumulative gross income when turn 150 ends |

The 12 major nations are the full-AI list fixed at game setup. A player who picks one of them already holds one of the six capitals; a player who picks any other nation must capture all six. That difference is an accepted difficulty choice.

Economic victory counts cumulative income, not gold held, so that spending is never penalised. Only the 12 major nations and the player are ranked; simplified-AI nations cannot win it.

The result is looked for when a turn ends, after everybody has moved: Conquest first, then the project, then, when turn 150 ends, the count of income.

**Dead heats.** Cities finish what they build when the turn ends, so two nations can complete the Tiangong project in the same turn, and two can come to hold their six capitals in the same turn. A dead heat is settled on what the nations have achieved, one measure after the other, each only among those the measures before it left level:

| Victory | Settled on, in order |
|---|---|
| Conquest | The capitals held (its vassals' included), the strength of its army, the income it has earned in all |
| Science | The science it has gathered in all, its culture in all, the income it has earned in all |
| Economic | The income it has earned in all, the science it has gathered in all, its culture in all |

Should every measure be level, the game's own dice (its seed) decide. The order in which the nations stand on the map never does.

**A vassal wins nothing.** While a nation is somebody's vassal it is passed over for all three victories. Nothing is taken from it: the capitals it holds count for its overlord's Conquest as before, the stages of the project it has built stand and it may go on building them, and its income goes on being counted. But a vassal that completes the project does not win, and its overlord is not credited with the project; the game goes on. If the vassal is free again (its overlord releases it, loses its own capital, is annexed or becomes a vassal itself, or the vassal leaves an overlord too weak to hold it), it is a contender from that turn: a finished project wins when that turn ends, unless somebody else has won first. When turn 150 ends, the Economic victory goes to the richest contender that is nobody's vassal. The AI plays a vassal as it plays any nation: it goes on with the project it has started and with its economy, since freedom gives both their worth back; an AI overlord never releases a vassal.

## Difficulty

A game is set up at one of five levels. At the middle level the AI plays by the same rules as the player. Below it the player's nation gets a bonus, above it the AI's major nations do; nobody else is ever touched. The bonus is a percentage on the yields of every city and a percentage on the strength of units and cities. The player's bonus is on all five yields (food, production, gold, science, culture). The AI's is on four: it leaves science out, and what an AI major learns costs it more besides. A harder AI is richer and stronger, but it does not learn faster: its larger cities, earlier buildings and greater production would otherwise bring the Science victory forward and leave the other two no time.

| Level | Player: yields | Player: strength | AI majors: yields (not science) | AI majors: strength | AI majors: cost of techs |
|---|---|---|---|---|---|
| 从容 Relaxed | +30% | +20% | — | — | — |
| 简单 Easy | +15% | +10% | — | — | — |
| 标准 Standard | — | — | — | — | — |
| 困难 Hard | — | — | +15% | +10% | +25% |
| 严酷 Severe | — | — | +30% | +20% | +60% |

In an observer game every major nation is the AI's.

## AI tiers

- All 50 nations are on the map in every game.
- 12 major nations run the **full AI** (the default list is in [02-nations.md](02-nations.md)). The player's nation is always a full participant, so there are 13 when the player picks a nation outside the twelve.
- The rest run a **simplified AI**. They develop their cities and defend themselves normally, and they settle wasteland. Their tech follows the world average instead of being researched. They never declare war on their own, but join wars through alliances. They can be courted, vassalised or annexed.
- City-states have their own minimal behaviour.
- **What the full AI does with diplomacy and trade.** It picks policy cards for its situation (economy and civil cards at peace, military cards at war, a diplomacy card only when it has what the card works on). It fills its trade route slots with the destinations that pay best: the cities in range, the land ports its caravans reach, and from any of its ports the sea exits, however far. Every few turns it offers its neighbours a trade pact, open borders and an alliance where favour allows, sells a resource a neighbour lacks, and sends a gift to the nearest city-state. It does not attack a nation it is on good terms with, and counts a target's allies and vassals before it declares war. What it does at a fallen capital is under "Vassals" in the numbers below. A city with an enemy at its gates and no garrison buys one.
- **Ambitions.** In every game each leader of a major nation sets out for one of the three victories; which one is drawn from the game's seed and weighted by its personality (see [02-nations.md](02-nations.md)). A leader out for learning or wealth starts no wars; a leader out for conquest goes from one war to the next, after the nations that hold the capitals it needs.
- **Gold.** A major nation keeps a reserve (80 gold and four turns of its upkeep) and spends the rest: up to four times a turn it buys what one of its cities is building, or the next building the city would build, the slowest item first; at war the airfields of its cities near the enemy are bought before anything else. It upgrades its units as soon as it can pay. What it still holds beyond one and a half turns of its income (and 80 gold) it gives away for standing every few turns, in gifts of 120 gold: first to the city-states within 28 hexes of its capital, the nearest first, as long as its influence there can still grow; then to the nations it borders or whose capital lies within 28 hexes, the one it stands worst with first, until favour with each has reached 60. A human player is a neighbour like any other and gets such gifts too.
- **Idle cities.** A city with nothing left to build takes up a city project and drops it again as soon as there is something to build. Which one follows from the leader's ambition ([02-nations.md](02-nations.md)): learning compiles, wealth mints, conquest mints until the treasury holds four turns of income and then compiles; a leader without an ambition compiles. A project that would do nothing is passed over (science with every tech known, culture with every card unlocked). A nation on the simplified AI, which does not research, holds festivals while it has cards to unlock and mints after that; a city-state mints.
- **Wars.** A major declares a war of its own, or a war of containment, only on a nation it can carry the war to: one of the three cities of the target nearest to its own that it knows of must lie within a path cost of 36 of one of its cities without crossing water, or within 60 with a crossing once its units can embark (a water hex counts 3). The target's land and its vassals' count as open for this, other closed borders do not. A war it can only carry over the sea it declares with at least two warships and twice the strength a war by land would take. A war it cannot reach only costs it units, so it does not start one.
- **Settling.** A wasteland site within 24 hexes of a city (30 for an expansionist leader) is worth a settler if a chain of zones that are the nation's own, nobody's or open to it leads there, or if the site lies over the water and the nation can embark. At peace a city sends the settler once it has its first building, before it founds the cities of the nation's own sites, which nobody can take from it. A nation has at most two settlers on the way or in the making. A city gives up a settler it is building when no such site is left for it (somebody else settled the last one first): the settler would have nowhere to go. A settler goes round other units and never plans its way over the hex of a tribe.
- **The size of armies.** No AI plans an army beyond its supply limit. At peace a leader out for conquest keeps the whole limit under arms and recruits before its cities' first buildings; the others keep 60% of it (80% for a nation without an ambition) and recruit half of that first. At war every leader fills the limit, and a leader out for conquest pays for units beyond it as long as the surcharge stays under 70% of its spare income. A nation on the simplified AI keeps one garrison per city and one unit in the field.
- **The numbers behind this** (`AI` in `src/core/data.ts`, read by `src/core/ai.ts`):
  - *Before a war of its own*: a major needs at least 3 military units beyond one per city (`minFieldUnits`), and it attacks nobody it stands with at favour 30 or more (`allianceFavour`: the favour at which a major accepts an alliance, here without the shift of its leader's personality). A war of containment has its own threshold: favour −15 or less with the feared leader (see "Wars of containment").
  - *Vassals*: a major wants at most 3 (`maxVassals`), and never more than its era allows. Below that it offers vassalage to its neighbours that are not majors. *At a fallen capital* (0 HP, one of its melee land units next to it, the demand allowed by the rules under [Vassals](#vassals)) a major demands vassalage instead of taking the city when all of this holds: it has fewer than 3 vassals; its war weariness is 15 or more (`vassalWeariness`) or it is at war with at least two polities; and its army is at least 1.5 times as strong as the owner's (`demandVassalRatio`). Otherwise it takes the city. A leader out for conquest differs in two ways: a major nation whose capital has fallen it takes as a vassal whatever its weariness, the strengths and the count of 3, as far as the rules allow; and it does not spend the last place its era allows on a nation that is no major. A nation on the simplified AI never demands vassalage: it takes the city.
  - *The strength for a war of its own*: a major attacks a nation only when its army is 1.4 times as strong (`warStrengthRatio`, multiplied by what its personality and its ambition make of it, [02-nations.md](02-nations.md)) as what stands against the attack: the target's army, the armies of the target's allies and vassals, and half the strength of each of the target's cities. Among the nations it can beat it takes a feared leader first, then the weakest; a leader out for conquest takes the holder of the nearest capital of a major nation before the weakest.
  - *The march*: an army marches on the enemy city nearest to one of its own cities. A leader out for conquest counts a city of an enemy that holds a capital of a major nation as 8 hexes nearer (`prizeDetour`), and the site of such a capital as 4 hexes nearer still (`capitalDetour`).
  - *The mix of an army*: field units are recruited in the proportion 3 infantry, 2 ranged, 2 siege, 1 cavalry (`armyMix`): a city builds the best unit of the class furthest below its share, among the classes the nation can build. The garrisons, one infantry unit per city, are not counted in. At most half of a nation's cities, rounded up, work on a unit at the same time, so that the others develop.
  - *The order of buildings* (`buildingOrder`), after those the leader favours: granary, walls, workshop, factory, academy, market, university, observatory, research institute, airfield, bank, power plant, hospital, harbour, temple, print shop.
  - *A city's focus*: a city on the balanced focus with 6 food or more to spare a turn (`productionFocusSurplus`) turns to production, and back to balanced when it has less than 2 to spare (`balancedFocusSurplus`). Under a leader out for wealth it turns to gold at 2 to spare and back when it no longer feeds itself. A city of 20 citizens does not turn back.
  - *Units in the field*: a melee unit below 40 HP (`restHp`) stays where it is and attacks nothing but a fallen city it can take; a ship below 40 HP sails home; ranged units go on shooting. A unit is upgraded once the treasury holds the price and 20 gold more (`upgradeReserve`). The enemy "at the gates" for which a city without a garrison buys one is an enemy unit it sees within 3 hexes of the city (`threatRange`). A fleet with nothing else to do hunts the enemy ships and embarked units it sees within 8 hexes of its ports (`patrolRange`).
  - *Research*: the AI takes the open tech with the highest score. The score is the weight of the tech's kind, plus what its leader's personality and ambition add for that kind ([02-nations.md](02-nations.md)), minus 10 for every era the tech lies beyond the oldest era in which it still has a tech open (`researchEraStep`: an era is finished before the next is begun), plus 3 for Aviation while it is at war or out for conquest (`researchAirPower`). A naval tech has the weight of an economy tech for a nation with a port. A leader that pursues the Science victory takes the techs of the project first.
  - *Policy cards*: the score of a card is the weight of its kind, plus what personality and ambition add for that kind, plus 0.5 for each era of the card after the Ancient (`policyEraWeight`: later cards are stronger), minus 10 for a card that would do nothing for the nation as it stands (a card about allies without an ally, about trade pacts without one, about sea routes without one, about vassals and city-states without either).

    | Weight of a kind | Science | Economy | Military | Naval | Civil | Diplomacy |
    |---|---|---|---|---|---|---|
    | Research at peace | 4 | 3 | 2 | 1 | | |
    | Research at war | 3 | 2 | 4 | 1 | | |
    | Policy cards at peace | | 4 | 1 | | 3 | 2 |
    | Policy cards at war | | 3 | 4 | | 2 | 1 |

  - *The rhythm of diplomacy*: a polity looks at its agreements, deals and gifts every 4 turns (`diplomacyInterval`; the polities take turns, so not all in the same one). It proposes to a human player only every third time, every 12 turns, so that a refusal is not repeated at once. The gifts to neighbours for favour go round at most 4 times a look (`giftRounds`).
  - *Trade routes*: one free slot is filled per turn, and for it the AI tries the 8 destinations that promise most, the best first (`routeTries`).
  - *Expanding*: a city builds a settler, or founds a city on one of the nation's own sites, from 2 people (`expandPop`).
  - *Buildings before the army*: at peace a city first recruits up to the ambition's opening share of the planned army (all of it for conquest, half for the others), then improves the hexes it works, then builds the first 3 buildings of its order (`coreBuildings`: its leader's favoured buildings, then the common order), and only then the rest of the army, then settlers, then the remaining buildings.
  - *What an army may cost*: a major plans no more units than it can pay: the 2 free units of each city, and one unit for every gold of 60% of its spare income (`armyIncomeShare`; spare income is its gold yield less the upkeep of its buildings). Personality and ambition scale the 60% and multiply: a warlike personality ×1.25, a mercantile or scholarly one ×0.9, the others ×1; an ambition for conquest ×1.4, the other ambitions ×1.
  - *Buying*: an item is bought only if the city would still need more than 2 turns for it (`buyMinTurns`), the slowest first, at most 4 a turn.
  - *The city-state gift*: every 4 turns a major with at least 110 gold (its reserve of 80 and the gift) sends 30 gold to the nearest city-state it is at peace with within 14 hexes of its capital, until it is that city-state's suzerain with influence 90; with 320 gold or more the gift is 120.
- **Fog.** The AI plans its steps with what its polity sees: a unit in the fog does not stand in its way. If the rules then refuse the step, the unit stays where it is for the turn and looks for no other way, so a refusal tells it nothing.
- **Armies.** An army goes round units of other polities that stand in its way, and a column that is held up spreads out. A unit with no orders does not stay at the gates of its city, where new units muster. At war, a city within 10 hexes of an enemy city builds its airfield before anything else (and a major buys it), and a nation at war or out for conquest researches Aviation before the other techs of its kind. Every city with an airfield strikes each turn at the enemy unit it sees in reach that it hurts most, or failing that at an enemy city that still stands.
- **Peace.** A major sues for peace at war weariness 35 (a leader out for conquest at 55), after 24 turns in which the enemy has lost no city (a leader out for conquest after 36: a siege takes its time), or when its army is less than 60% of the enemy's. Asked for peace, it agrees for the first two of those reasons, or when its own army is less than 1.4 times the proposer's: it fights on only while it is clearly the stronger, by the same ratio at which it would start a war. Every nation that is no major agrees to any peace. It accepts a peace that makes the other its vassal while it has room for one.
- **The first turns.** No AI declares a war before turn 12, of its own or of containment: the opening belongs to the first cities and buildings. Wars it is drawn into through an alliance are not held back.
- The simplified AI uses policy cards and accepts agreements, but proposes none and opens no trade routes.

## Turn pacing

- During AI turns only battles inside the player's vision are animated. Everything else resolves instantly. Holding Space speeds animations up.
- After a unit acts, selection jumps to the next unit that needs orders. Fortified and sleeping units stop asking.
- A city asks for a project only when its queue is empty. "Repeat last item" is a switch of the city: while it is on, a city that finishes an item with nothing else queued queues the same item again, if it may still build it (a unit, but not a building it now has). A city project needs no such switch: it runs until something else is queued. A built-out city is therefore never a reason to queue an unwanted unit. The switch never keeps a city idle: when its last item was one it cannot build again (a building), there is nothing to repeat, the queue is empty and the city asks for a project like any other; the switch stays as the player set it, the city's panel says that it has nothing to repeat, and the next item that can be repeated is repeated. A city with nothing left to build but city projects asks like any other city with an empty queue, and its panel offers the projects.

## Elimination

A player whose nation is annexed has lost: their game ends in that turn, although the other nations play on and nobody has won yet. The end screen comes at once, with who annexed the nation and in which turn, and gives two ways on: a new game, or "Keep watching", which turns the game into an observer's for the rest of it (the ordinary end screen follows when somebody wins). No turn can be ended for a nation that is gone. The autosave of such a game leads back to the same choice.

## Observer mode

All nations are AI-controlled and the camera follows wars and major events on its own. This is the mode for showing the game to someone without playing it. A game that an eliminated player keeps watching is an observer's game from then on, and is stored and continued as one.

## Saves

Autosave to browser storage, plus export to and import from a file. The game is stored when the other polities have moved and, shortly after, whenever the player has done something in their own turn (research, a build queue, a city's focus, a policy, a unit's move or status, an answer to a proposal), so that a reload in the middle of a turn brings the turn back as it was left. A run of actions is stored once, a little after the last of them, and at once when the page is left. What the rules do not hold is not stored: a move that takes several turns is carried out as far as the unit gets in the turn it is given, and the rest of the way is forgotten by a reload.

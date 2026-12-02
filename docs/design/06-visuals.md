# Visuals

The look is a realistic war-room sand table: real terrain rendered as a physical diorama, with board-game pieces standing on it.

## The procedural rule

Every visual is produced by code: geometry from generators, materials from shaders. No model files, no texture files.

Public geographic datasets are input data, not art assets, and are allowed:

- elevation and bathymetry from a public global elevation dataset;
- national and province borders, rivers and lakes from Natural Earth (public domain);
- vegetation and climate zones from a public climate-classification dataset.

A build-time script turns these into one heightmap and one hex-grid data file. Because small nations and city-states are enlarged (see [01-world-and-map.md](01-world-and-map.md)), the script applies the same warp to every dataset — elevation, borders, rivers, climate — before gridding, so terrain and borders stay aligned. The game loads only those two. The datasets and their licences are listed in `tools/pipeline/DATA.md`, the method in `tools/pipeline/README.md`.

## Terrain

- **Projection**: equal-area conic centred near 105°E, 35°N.
- **Continuous surface**: the ground is one continuous height mesh, not hex-shaped blocks. The hex grid is a thin overlay shown when needed.
- **Vertical exaggeration**: about 10×. Without it even the Himalayas are flat at this scale.
- **Shader-only materials**: rock, grass, desert, snow and tundra come from noise, blended by slope, altitude and climate zone. The noise is one small texture generated at start-up and read at several scales, which is much cheaper than computing it per pixel.
- **No tiles**: the land cover of the hexes is blurred and read through a noise warp, so that one terrain class runs into the next along an irregular line and the ground does not show its hexes. Hills and forest are read from relief, slope and vegetation, never from a patch of colour per hex: what an improvement adds to the ground (the spoil of a mine, for example) is a ragged trace close by and all but gone from the middle distances. Farmland is a patchwork of fields laid out by neighbourhood, as villages lay them out: the land is divided into neighbourhoods a few hexes across with crooked borders, each with its own direction, in which its fields run in rows, and its own size of field; along a row the fields differ in length, and their edges are soft and ragged. So no two neighbourhoods line up, and nothing follows the axes of the map or the outline of a hex. Which fields are tilled is decided field by field, not hex by hex: farmland ends at the edges of fields, in steps that keep to no hexagon, runs on unbroken from one farmed hex into the next, and leaves a field fallow here and there. As the fields shrink towards the size of a pixel their edges soften and their crops blend into the colour of their neighbourhood: from the middle distances farmland is a quieter patchwork, and never a grid of pixels. A pasture is a ragged patch. Neither has an outline along the edges of its hex.
- **Open ground varies**: plains without improvements have broad swells of colour, drier and greener stretches and scrub. Low ground by the sea and in the deltas is lush and wet, threaded by creeks; sand is only a narrow strip along the shore.
- **Snow line**: bare ground is under snow above a line that sinks towards the north, from about 5,400 m over the Himalaya to under 1,000 m on the Arctic coast. Snow lies where the relief lets it: thick on gentle ground, thin and broken on steep faces, with a ragged edge; the ground of the snow fields shows through where it is thin.
- **Features**: a volcano is a cone with a crater, part of the ground itself, with tongues of dark lava running down from the rim into a field of basalt and a few of them still glowing; an oasis is a pond in a ring of green with palms; a marsh is irregular wet ground with winding pools of standing water.
- **Land stays land**: where the elevation data puts land away from the sea below sea level (a delta, a depression), the ground is kept just above it, so that no stray pools of sea appear inland. A city and the yard before its gate stand on dry ground even on a hex that is half sea.
- **Level of detail**: dense mesh near the camera, sparse far away.

## Water

- **Ocean**: colour follows real depth, read per pixel, so the shore is as fine as the relief; ripples, surf that runs up the shore and breaks into foam, and sky reflection.
- **Rivers**: drawn along their real courses as flowing water. The rules use the hex edges a river passes; the picture smooths those edges out over several hexes, so that neither the 120° corners of the hexes nor a ring around a single hex shows, gives the line gentle bends of its own and keeps it within a fraction of a hex of the edges it stands for. A river is thin at its source and grows wider downstream with everything that flows into it. Where the data has a river on all six edges of a hex, the ring is opened on its longer side. The Yangtze, Yellow River, Mekong and Lena should be recognisable.
- **Lakes**: every lake is one sheet of water with a natural shore: a rounded shape around its hexes whose edge wanders in bays and headlands. Its level comes from the ground around it, its bed is dug inside the shore and a low bank is kept outside it, so the water is continuous whatever the elevation data holds there. Groups of lake hexes that only a corner of land keeps apart are one lake, joined by a channel that passes between the two land hexes in the way: Baikal is one crescent. Territory borders are not drawn along a lake's hexes; the shoreline is the border there.

## Vegetation

Procedural trees in a few families — conifer, broadleaf, bamboo, palm, rainforest canopy — distributed by climate zone. Zoomed out, trees merge into forest colour and relief.

- **Which tree where**: jungle is rainforest canopy with palms in the tropics and broadleaf with bamboo north of them; forest turns from broadleaf with bamboo in the warm south to conifer in the north, on high ground and on tundra; an oasis has palms; open grassland and plains carry a stray tree or two.
- **How they are drawn**: the trees of a few hexes are merged into one mesh when the camera comes near, in a detailed version close by and a coarse one farther off. Close by a broadleaf tree is a short trunk under an uneven crown of several lumps, never a ball on a stick; from the middle distances crowns are wide and low and run into each other, so that a forest is a canopy. Beyond about 40 hex sizes they sink into the ground and the ground shader's forest takes over. A city's hex is clear of trees.

## Light and atmosphere

- Physically based sky; sunlight with cascaded shadows. The sky is never in view from the game camera, which always looks down: it is the environment that water and pieces mirror. The cascades are squares on the ground around the point the camera looks at, each drawn again only when something that casts a shadow changed or the view left it. Each cascade keeps a map of the ground and one of the pieces; a moving piece redraws only the latter.
- Aerial perspective: distant mountains turn blue-grey. This is one of the main sources of realism.
- A cloud layer, and cloud shadows drifting slowly over the ground. Near the ground only the shadows show, broad and soft. From the middle distances on the clouds themselves are in view: only the thick middles of them, about a sixth of the land, never opaque, with their shadows closed in under them, and thin over the political map so that it stays readable. Pieces, city markers and labels are drawn after the clouds: cloud never covers or dims them. Cloud is a warm grey-white with soft edges, snow a cold white that follows the relief, so that the two can be told apart over Tibet.
- Light is fixed at afternoon with slow drift. No day/night cycle and no seasons.

## Cities and buildings

- **Cities grow with population and era**: a few houses, then a walled town, then industrial works, then modern towers.
- **A city is larger than a piece**: it is built in the northern part of its hex, wider than deep, on trodden ground cut by lanes, at a size that holds its own beside a piece: a village is enlarged, a metropolis fills its hex. Its landmark stands behind the houses, to the north-west or north-east, where nothing stands before it.
- **The garrison stands before the gate**: the piece on a city's hex stands south of the city, on a bare yard before the south gate, and is drawn at about four fifths of the size of a piece in the field for as long as that is readable. It is still on the city's hex.
- **From far away a city is a marker**: once its houses would be specks, a square in the owner's colour inside a contrasting line takes the city's place, with the sign of a walled town in it (a capital's has a filled keep and is larger). It is never smaller than 18 pixels across, 12 on the political map, lies north of the middle of the hex and leaves the garrison's piece its place south of it.
- **Seven architectural families**: Central Plains, Jiangnan, Tibetan, steppe yurt, Japanese, Southeast Asian (stilt houses and pagodas), Siberian log house. Each nation belongs to one.
- **50 unique buildings**, each with its own procedural model, act as landmarks. All of them, and the cities, are put together from six simple shapes and a small set of parametric pieces (hall, tiered tower, stupa, wall, arch, terrace, round house, pond, stilt house, works, boat), so that fifty models are affordable.
- **Improvements** are visible on the ground: field furrows, terraces, mines, pastures, fisheries.
- **Roads** run through the hex centres as trodden earth, **railways** as ballast with sleepers and rails. A road that is a line of hexes is drawn whole, a ring road too. Where road hexes lie side by side, as around a city whose every field has a road, joining every pair of neighbours would draw a lattice of triangles: there the roads drawn are a tree that runs out from the cities, straight on where it can, with one join where the trees of two cities meet. Every road hex is on a drawn road and every city stays joined to the cities it has a road to; the rules' roads are what they were. **Trade routes** are faint dotted lines in their owner's colour that creep along the route, over the water at sea; they are not shown on the political map.

The renderer's `familyOfPolity` gives the family of a polity; whoever builds the scene passes it with each city.

| Family | Nations |
|---|---|
| Central Plains | 燕, 晋, 齐, 中州, 秦, 陇右, 西夏, 蜀, 巴, 滇, 夜郎, 楚, 潇湘, 辽东, 扶余, 高丽; city-states 津门, 耽罗, 沙州 |
| Jiangnan | 豫章, 淮南, 吴, 越, 闽, 东宁, 岭南, 骆越, 琼崖; city-states 香江, 濠镜, 申 |
| Tibetan | 吐蕃, 青唐 |
| Steppe | 漠南, 漠北; wasteland 西域 |
| Japanese | 东国, 大和, 筑紫, 琉球; city-state 对马 |
| Southeast Asian | 交趾, 占城, 澜沧, 真腊, 暹罗, 蒲甘, 满剌加, 三佛齐, 阇婆, 渤泥, 吕宋, 苏禄, 美洛居; city-states 淡马锡, 汶莱, 底门 |
| Siberian | 黑水, 虾夷, 北海, 率宾; wastelands 坚昆, 极北, 流鬼 |

## Units: xiangqi-style pieces

Units are not figures. They are thick round game pieces, like xiangqi pieces, standing on the diorama.

- **Shape**: a round piece with one Chinese character engraved on top for its class.
- **Owner**: a broad ring in the nation's colour on the top face, around the character, and a broad band in the same colour around the side. The ring lies between two lines that set it off against the material inside it and the ground outside it: pale lines beside a dark colour, dark lines beside a bright one, so that the owner reads from above at any zoom, also on ground filled with the same colour on the political map.
- **Class characters**: each generic unit has its own character, changing with the era, for example 弓 to 弩 for ranged and 骑 to 坦 for cavalry. The full table is in [04-tech-and-policies.md](04-tech-and-policies.md). The characters are drawn into one picture as they are first needed, also in the middle of a game; what the GPU holds is that picture, pixel for pixel, on both backends (`checkGlyphAtlas()` reads it back for tests).
- **Unique units** carry their own character in gold, inlaid in a field of dark lacquer so that it reads on every material, for example a gold 弩 for Shu's repeating crossbowman and 象 for Lan Xang's war elephant. The full list is in [02-nations.md](02-nations.md).
- **Material by era**: pottery and wood (Ancient), bronze (Classical), lacquer (Medieval), jade (Early Modern), brass (Industrial), steel (Modern).
- **Contrast**: every character has a contrast of at least 4.5:1 with what it is engraved in, gold included; the lines beside the owner's ring have at least 3:1 with the ring.
- **HP**: a ring of ticks around the rim that go dark as HP is lost.
- The polished materials mirror the sky, and every piece has a soft shade on the ground under it.

Legible at every zoom:

- **Least size**: a piece is never drawn smaller than 34 pixels across (24 on the political map). Up to the distance where its size on the board is larger than that it has that size; beyond, it grows in proportion to the distance and turns into a marker: the ring broadens and takes the room of the HP ticks.
- **Stacks**: once grown pieces of one owner would overlap, they merge into a stack: one piece that shows the character of the strongest of them and, in a dark disc at its upper right, how many they are. Without a strength from the caller the later era counts as stronger, then the unique unit, then the healthier one. Nothing merges while pieces can stand side by side.
- **Enemies make room**: markers of different owners that would cover each other's characters, on a front for example, are moved apart, each by less than its own radius.
- **Every drawn character is readable**: no marker's disc reaches the character of another, at any zoom. Where moving apart is not enough (a knot of several owners, or a crowded board at the farthest zoom, where a marker is several hexes wide), the markers that are still too near are placed again one by one, the larger stacks and the stronger pieces first: where its piece stands if that is free, else at the nearest free place around it, up to about two and a half radii away. A marker that finds none joins the nearest stack of its owner, whose count then includes it; and only if there is none either is it not drawn at that zoom. It is back as soon as the view comes nearer.
- **Over the lines**: as pieces turn into markers they come to float as high over the ground as the rivers and roads do from that distance, so that no line is drawn across a character. Near the ground a piece stands on its shade.
- **Picking**: a piece that is drawn larger than its hex, or beside the middle of it as a garrison is, answers for its own hex wherever its top face is hit.
- A grown piece stands on the highest ground it covers and grows less in height than across. A piece in an animation is drawn by itself.

Motion and combat:

| Event | Animation |
|---|---|
| Move | The piece is lifted, slides along the path and is set down with a soft knock and a puff of dust |
| Melee | The attacker strikes the other piece and bounces back, like a capture in chess |
| Ranged and siege | The piece stays put; an arc of arrows or shells flies from it and lands in smoke |
| Destroyed | The piece cracks, falls and is taken off the table |
| Naval | The same piece on water, with ripples around it |
| City strike | A volley of arrows flies from the city and lands in dust |
| Promotion | The piece flashes gold and throws sparks |
| City capture | The zone takes the colour of its new owner in a sweep outwards from the city |

Animations are shown only for hexes in view; elsewhere the board changes at once. They have a speed factor and can be skipped.

Why pieces and not figures: realistic rigged people are the weakest thing procedural generation can make. Pieces remove that weakness, read clearly at any zoom, are easy to hit on touch screens, and fit the sand-table concept. The cost is the spectacle of armies meeting; arrows, gunfire and smoke particles make up part of it.

Leaders are never rendered.

## Post-processing

Tilt-shift depth of field, ambient occlusion, tone mapping, slight bloom, anti-aliasing. Tilt-shift matters most: it makes the image read as a physical model. It is strongest close to the ground and gone before the political map. Labels are laid over the finished picture and are never blurred.

| Quality | Effects |
|---|---|
| low | none: the scene is drawn straight to the screen, with the lights dimmed to make up for the missing tone mapping |
| medium | tilt-shift, tone mapping, anti-aliasing |
| high, auto | all five |

On the WebGL fallback ambient occlusion and bloom stay off at every tier.

Ambient occlusion and bloom are soft, so they are computed at a share of the picture's resolution: half of it, and less in a large window, where each has a budget of pixels (a million for ambient occlusion, half a million for the first level of bloom, counted at full render scale). The share does not change with the render scale, so the cost of the finish follows the scale like the rest of the frame.

## Political map

Zoomed out, the realistic ground crossfades into a political map: nations filled with their colours over lightly shaded relief, borders bright, and one name per nation laid out along the shape of its territory and sized to it, in Chinese or English.

A nation's name never covers a piece, the count of a stack or a city marker, at any zoom and in any window: pieces and cities win over names. And a name is never written on another polity's land. For each view a name is

1. written on its own territory: its middle lies on one of its own hexes, and no part of its box lies over a hex of another polity; or
2. written beside its territory, on sea or on land nobody owns: the gap between its box and the nearest of its own hexes is at most half the height of the name, and no part of the box lies over a hex of another polity; or
3. not written in that view.

"Another polity" is whoever else owns a hex, a wasteland region and owned water included; the box is the whole rectangle the name is drawn in, and it is compared with the outlines of the hexes, not their middles. A name that has to share a narrow strait with a neighbour's coast keeps a clear gap to it, and where it can, stays as far from the neighbour's land as it may be from its own.

The names are placed for each view, the player's own nation first, so that it is the last to go without, then the larger territories; each keeps off everything on the board and off the names placed before it. The places tried, in order: the best strip of the territory (through its deepest part, along its shape) at the size the territory allows; another strip of the same territory at that size; then smaller, step by step, the best strip and the others again, down to a floor of 15 pixels (at the least sizes a name may reach over the edge of its territory onto sea or land nobody owns); then, at the least sizes, around hexes all over the territory, on their middles and towards their sides, level and tilted by 25° and 50° either way. A territory too small to hold its name, a city-state for example, then has it written level beside a hex of its shore: below, to the right, to the left, above or at a corner. Where none of these places is free the nation goes without a name for that view: from far away, where a hex is a few pixels wide and a name at its least size some 33 by 15, a small territory with a city and its garrison on it has no room for one, and a territory enclosed by others has no shore to write beside. What the names keep off and where they lie is exposed to tests (`getBoardLayout()`: for every name its corners on screen and on the ground, its height and whether it is `inside` or `beside`; the rectangle of every piece and city on screen; the owner of every hex as drawn), and `checkNameRule` in `src/render/nameRule.ts` checks the three-part rule from that alone.

Zoomed in, the territory tint is faint, so that the terrain's own colours carry the picture; the borders stay clear at every zoom. A border follows the ground: it is level across, on the highest ground under it, and floats a little higher the farther it is from the camera, where the ground is drawn more coarsely and would otherwise bury stretches of it. Towards water nobody owns the shore is the border: no line is drawn where the hex itself lies under the sea, nor around a patch of owned water that has no land in it. Between two polities a border is drawn at sea as on land.

City labels thin out with distance: all cities near, then only large cities and capitals, then only capitals, and none once the nations' names are shown. Labels never overlap: where two would, the less important one is hidden.

A city's label never covers a character, and never lies on the houses or the marker of another city. It sits below the city and its garrison; where the character of a piece or another city is in the way there, to the right, then to the left, then above; and where every place is taken the city goes without a label for that view.

Land nobody owns is a pale relief map on the political map: tinted by altitude and shaded by slope.

## Camera

The map stands on a table of dark wood, which is what shows beside it: the same in every quality tier and from the first frame on, lit like the rest of the scene and fading into the haze only far from the camera, as the ground does.

The camera's target keeps its distance from the edges of the map, so that at most a tenth of the view, measured inwards from any edge of the screen, shows the table beside the map. The distance follows the zoom, the tilt, the turn of the view and the shape of the window. Where the map is narrower than the view, as it is from east to west at the farthest zoom on a wide screen, the map is centred instead: the whole map still fits into one view. One view is exempt: when a city's zone is framed (the view a game opens on), the camera looks exactly at the city, also near an edge; panning from there leads back in and never farther out.

## Fog of war

Terrain is always visible; fog hides only foreign units and city details, and out-of-vision areas are slightly desaturated. The real terrain is the attraction, so it is never covered. Trees out of vision lose their colour as the ground does and are paled towards its grey, not dimmed: a forest there is a soft grey-green, not a scatter of dark specks.

## Performance targets

- 60 fps on laptops and tablets of the last few years; older devices drop a quality tier and hold 30 fps.
- Quality tiers: low, medium, high and auto. Auto is the default: it adapts the internal resolution (the render scale, in steps from 1 down to 0.5) to hold 60 fps. It steps down when the settled mean time between frames is above 60 fps' interval by more than about 1%, on a display of any refresh rate, and steps back up only when it estimates a mean under 16 ms at the higher scale. The other tiers hold a fixed resolution and terrain detail; `high` draws every pixel of the display up to a pixel ratio of 2, which in a very large window is more than an integrated GPU draws 60 times a second.
- How auto decides. On WebGPU the renderer reads how long the GPU worked on a frame from the GPU's own clock, which, unlike the time between frames, is not rounded up to the display's refresh. From it the scale goes straight to the highest step that fits the frame budget and steps up when a higher one would fit, by an estimate that tells the part of a frame that follows the pixels from the part that does not; only where it has seen one scale alone and the GPU has plenty of room does it try the next step, after seven calm seconds. Frames that came late because the page was busy (terrain coming in, a turn being drawn) lower nothing. Without that clock (the WebGL fallback) it works from the time between frames: a bad third of a second costs a step, a higher scale is tried after seven calm seconds at the earliest, given up within a few frames if it does not hold, and tried again after twice the wait.
- Memory stays bounded however far the camera travels and however many games are played: what leaves the scene for good is released through the renderer, and the frame statistics count what the renderer holds (render objects, geometries, textures, pipelines).
- A change of the board redraws what changed: a city is generated again only when its own data changed, a stretch of road or a trade route is laid on the ground only when its course did, and the ground's shadow maps are drawn again only where houses went or came.
- What the board can show is drawn once while the page loads, behind the loading indicator, so that nothing has to be compiled when a piece is first selected or a forest first comes into view.
- The scene is built in stages while the page loads, and the page gets its turn between them: the relief of the real map a few rows of the heightmap at a time, then the map's textures, the ground and the water, then the warm-up. In one piece this was a single task of about a second; in stages no task of the load is longer than the warm-up, which is one draw of everything and cannot be split.
- The page's whole download stays under 6 MB. The heightmap, the largest part, is stored in steps of 2 m (finer within a few metres of sea level, coarser on the deep sea floor) and shipped packed (see `tools/pipeline/README.md`).
- WebGPU first, with a WebGL fallback for browsers without it.
- Three.js's WebGPU side changes fast. Check the current documentation before relying on a specific API.

## Expected quality

| Part | Expectation |
|---|---|
| Terrain, water, atmosphere, clouds, the zoomed-out panorama | Strong. Pure maths and data, where procedural work is at its best |
| Buildings and cities | Good enough at strategic distance, simple up close |
| Units | Strong as pieces: realistic materials on simple shapes |

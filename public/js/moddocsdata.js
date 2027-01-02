// The reference of the modder documentation (mod-docs.html): every XML tag, callback, Lua function and screen element a
// mod can use, in words. tools/test-mod-docs.mjs compares it with the game, so a new function without an entry
// here fails the tests. A row is [what you write, what it does]; `code` in a text is shown as code.

export const EXAMPLES = [
  {
    name: 'Kill Counter',
    summary: 'The first mod of the guide.',
    folder: 'kill_counter',
    files: ['modinfo.json', 'Data/XML/ModScripts/Kill_Counter.xml', 'Data/Scripts/Mods/Kill_Counter.lua']
  },
  {
    name: 'Spoils of War',
    summary: 'The mod for Galactic Conquest of the guide.',
    folder: 'spoils_of_war',
    files: ['modinfo.json', 'Data/XML/ModScripts/Spoils_Of_War.xml', 'Data/Scripts/Mods/Spoils_Of_War.lua']
  },
  {
    name: 'Hold the Centre',
    summary: 'The game mode of the guide.',
    folder: 'hold_the_centre',
    files: ['modinfo.json', 'Data/XML/Modes/Hold_The_Centre.xml', 'Data/Scripts/Modes/Hold_The_Centre.lua']
  }
];

// ---- the XML --------------------------------------------------------------------------------------------------------

export const TAGS = [
  {
    name: 'Mod_Script',
    intro: 'Scripts that run while your mod is on: one in every battle, one on the map of Galactic Conquest, or both. The files go in `Data/XML/ModScripts`. Each holds a `<Mod_Scripts>` list with one or more of them.',
    rows: [
      ['Name="Kill_Counter"', 'The name the game knows it by. Use one that no other mod has.'],
      ['<Text>', 'The name players read. Without it the `Name` is shown with spaces.'],
      ['<Lua_Script>', 'The script for battles, from `Data/Scripts` and without `.lua`: `Mods/Kill_Counter`. An entry without scripts only adds Tweaks pages.'],
      ['<Galaxy_Script>', 'The script for the galaxy map, written the same way: `Mods/Spoils_Of_War`.'],
      ['<Description_Script>', 'A script that writes the descriptions of units on their cards, in battles and on the galaxy map: `Mods/Ship_Numbers`. See Descriptions.'],
      ['<Battles>', '`Space`, `Land` or `Space Land`: the battles `<Lua_Script>` runs in. Both when left out.'],
      ['<Battle_Rules>', 'Changes how battles work, without a script. See below.'],
      ['<Map_Rules>', 'Changes the galaxy map, without a script. See below.'],
      ['<Tweaks_Page>', 'A page of settings in the Tweaks menu. A mod script can have several.']
    ]
  },
  {
    name: 'Battle_Rules',
    intro: 'Systems the original does not have. Each is off until a mod asks for it here. They count in the battles of `<Battles>`, for every player. When two mods have the same rule, the one lowest in the list decides.',
    rows: [
      ['<Shield_Sides>', 'Shields with four sides, in space. See below.'],
      ['<Wrecks>', 'Destroyed ships leave their hull in space. See below.'],
      ['<Lasting_Damage>', 'Ships of a conquest keep their damage after a battle. See below.'],
      ['<Ship_Ranks>', 'Ships of a conquest gain experience and rise in rank. See below.'],
      ['<Choose_Reinforcements>', 'In a conquest, a right click on an entry of the reinforcement menu in space lists the ships of that type with their name, strength, condition and rank. With `<Ship_Ranks>` the entry has a star for each rank of the best one waiting. The one picked comes. A plain click still brings the strongest. An example is `<Choose_Reinforcements />`.'],
      ['<Late_Fleets>', 'Fleets on their way to a planet join a space battle there while it is fought. See below.'],
      ['<Squadron_Piloting>', 'The commander of a space battle can fly the own starfighter squadrons. See below.'],
      ['<Computer_Pilots Levels="My_Pilots">', 'In space, fighters and bombers fight as those of a mode with `<Computer_Pilots>`: they shake off who is behind them, help their wingmen and dodge missiles. Orders work as before. `Levels` is the file from `Data/XML/Pilots`, without `.xml`, with a `<Level>` named `Easy`, `Normal` and `Hard`. Each computer player has the level of its difficulty, and the craft of people that of the best computer player. See Computer_Pilots.'],
      ['<Craft_Hit_Size Least="16" Share="1.05">', 'How near to the middle of a fighter or bomber a shot in space has to come to hit it: `Share` of its size, 0.55 when left out, and at least `Least` units, 10 when left out. A craft whose model has a collision mesh is hit by that mesh, and only comes into range by this size.'],
      ['<Shield_Side_Outline>', 'Shows the shield sides of a ship around its own outline, seen from above, instead of as a ring. Needs `<Shield_Sides>`. An example is `<Shield_Side_Outline />`.'],
      ['<Hull_Follows_Main_Gun>', 'On land, a vehicle that stands still turns its hull when its longest-ranged gun cannot turn far enough to reach its target, even while shorter guns fire. Without the rule it only turns when none of its guns can fire. An example is `<Hull_Follows_Main_Gun />`.'],
      ['Setting="Sides"', 'On any of these rules: a toggle of your Tweaks pages that switches it on and off.']
    ]
  },
  {
    name: 'Map_Rules',
    intro: 'Additions to the map of Galactic Conquest that the original does not have. Each is off until a mod asks for it here. They only change what a player sees, so in multiplayer each player has those of their own mods.',
    rows: [
      ['<Territory_Borders>', 'Draws a border around the planets of each faction, in its colour, on the map and the radar. It follows what the player knows: unexplored planets have none, and a planet out of sight keeps the owner last seen there. A planet with a space station reaches a little further. An example is `<Territory_Borders Reach="2.1" />`.'],
      ['Reach', 'How far a planet reaches, in times the usual distance between two neighbouring planets of the map. From 0.5 to 10, and 2.1 when left out.'],
      ['Setting="Borders"', 'A toggle of your Tweaks pages that switches it on and off, also while the map is open.']
    ]
  },
  {
    name: 'Squadron_Piloting',
    intro: 'In a skirmish or a conquest battle in space the player selects one of their own starfighter squadrons and presses the key for Direct Control. They then fly its first craft, with the wingmen beside them, while the battle goes on. The same key gives the squadron back. When the craft is lost the player goes on in the next one of the squadron. It works in multiplayer too, where the mod of the host decides. It works in the Sandbox as well. Planetary has its own way to take over craft. An example is `<Squadron_Piloting Mode="My_Mode"><Rules Fighter_Damage_Taken="0.4" /></Squadron_Piloting>`.',
    rows: [
      ['Loss_View', 'How many seconds the view stays where a craft was lost before it goes to the next one of the squadron. 1.2 when left out. With 0 it glides there at once.'],
      ['Mode', 'The name of a game mode. The pilot has its `<Cockpits>`, `<Flight_HUD>` and `<Flight_Keys>`. When left out they are the usual ones.'],
      ['<Rules>', 'Rules for the pilot, each as an attribute with a number. They are those of `Control.Set_Rule`, such as `Gun_Heat`. The other craft of the battle keep to the game.']
    ]
  },
  {
    name: 'Late_Fleets',
    intro: 'In a single-player conquest a fleet of either side that is on its way to the planet joins a space battle there while it is fought, later the further out it is. It comes in behind where its side began. What the population limit has no room for waits as reinforcements. The player sees a countdown for their own fleets. Fleets further away, or later than the battle lasts, arrive on the map as usual. Without this rule a fleet the player ordered arrives in its own time, and computer fleets on their last jump to the planet come in with the first fleet to arrive.',
    rows: [
      ['Window', 'How many seconds of travel away a fleet may be at the start of the battle. 30 when left out.'],
      ['Battle_Seconds', 'How many seconds of battle each second of travel takes. 10 when left out, so the last fleets come after 5 minutes.'],
      ['Auto_Resolve', 'How many seconds away a fleet may be to take part in an auto-resolved battle. 5 when left out.']
    ]
  },
  {
    name: 'Lasting_Damage',
    intro: 'A ship that comes out of a space battle with damage keeps it, with its destroyed hardpoints, and starts the next battle with it. A damaged ship counts for less in an auto-resolved battle, and its icon in orbit shows a bar. Nothing repairs it by itself: a galaxy script does, with `Repair_Ship`.',
    rows: [
      ['Auto_Resolve', 'The part of what a side lost in an auto-resolved battle that its surviving ships take as damage to the hull, such as 0.5. None when left out.'],
      ['Hint', 'A text the damage bar of a ship on the map shows besides its damage, such as how it is repaired.']
    ]
  },
  {
    name: 'Ship_Ranks',
    intro: 'Ships gain experience for coming out of a battle and for destroyed enemies, shared by the damage each ship did. Fighters earn it for the ship that launched them. The icon in orbit shows a star for each rank above the first.',
    rows: [
      ['Survive', 'Experience for coming out of a battle.'],
      ['Kill', 'Experience for a destroyed ship, for each point of its `Population_Value`.'],
      ['Station', 'Experience for a destroyed space station.'],
      ['<Rank Name="Veteran" Experience="100">', 'A rank and the experience it takes. Give the first one an `Experience` of 0.'],
      ['Fire_Rate, Shield_Regen', 'On a rank: how much faster the ship fires and recharges its shield. 1.05 is 5% faster.']
    ]
  },
  {
    name: 'Wrecks',
    intro: 'The hull of a destroyed ship stays on the field. Ships steer around it and shots stop on it, and guns prefer a target that is not behind one. A hull whose death animation sinks out of the fighting stops being in the way. An example is `<Wrecks Most="20" Classes="Frigate, Capital, Super" />`.',
    rows: [
      ['Most', 'How many stay. The oldest goes first. 20 when left out.'],
      ['Classes', 'The classes of ship that leave one. Frigate, Capital and Super when left out. Fighters and stations never do.']
    ]
  },
  {
    name: 'Shield_Sides',
    intro: 'A hit drains only the side of the shield that faces it. When that side is gone, shots from there reach the hull. Holds one `<Class>` for each class of ship. Ships of other classes, fighters and stations keep one shield. A script reads a side with `Get_Shield_Side`.',
    rows: [
      ['<Class Name="Capital">', 'The class: `Corvette`, `Frigate`, `Capital`, `Super` or `Transport`.'],
      ['Fore, Aft, Port, Starboard', 'The strength of each side as a share of the `Shield_Points` of the ship. 1 when left out.'],
      ['<Shield_Side_Shares>', 'In the XML of a ship: its own shares, in the same order, such as `1.0, 0.4, 0.7, 0.7`. The original skips this tag.']
    ]
  },
  {
    name: 'Game_Mode',
    intro: 'A way to play that the player chooses for a battle. The files go in `Data/XML/Modes`. Each holds a `<Game_Modes>` list with one or more of them.',
    rows: [
      ['Name="Hold_The_Centre"', 'The name the game knows it by. Use one that no other mod has.'],
      ['<Text>', 'The name players read. Without it the `Name` is shown with spaces.'],
      ['<Description>', 'One or two sentences about the mode, shown in the menus.'],
      ['<Lua_Script>', 'The script with the rules, from `Data/Scripts` and without `.lua`: `Modes/Hold_The_Centre`. A mode without a script only adds Tweaks pages.'],
      ['<Battles>', '`Space`, `Land` or `Space Land`: the battles the mode is for. Both when left out.'],
      ['<Own_Menu>', 'Gives the mode an entry of its own under Single Player, with an empty battle. See below.'],
      ['<Edits_Battle>', '`Yes` lets the script place, move and change units and props. It adds the objects `Teams`, `Battlefield`, `Object_Types` and `Object_Values`.'],
      ['<Direct_Control>', '`Yes` makes a battle players fight as one of the units, like Battlefront. The mode gets an entry among the battle types, and the script gets `Reinforcements`, `Orders`, `Control`, `Hangars`, `Boarding` and `Deploy`.'],
      ['<Battle_Thread>', 'With `<Direct_Control>`: `Yes` runs its battles in space, also those over land, on a thread of their own, alone and as the host, so that a big battle takes less from the frames. When a step on it takes longer than 15 seconds, or the thread has stopped, the battle ends for everyone without a winner. Every mode with a script that is on in the battle has to say it. Your script then cannot reach the page of the player: `Pilot`, except for `Recall` and `Get_Craft`, `On_Quit` and `On_Deploy_Choice` do not work, and the console says so. Campaign battles and saved ones stay on the page.'],
      ['<Main_Menu Label At_Once>', 'With `<Direct_Control>`: a name. The main menu then has a button of this name, and the modes with the same name are found behind it, with a Multiplayer entry of their own, in place of the battle types of Skirmish Battles. `Label="..."` is what the button of this mode says there; `<Text>` when left out. `At_Once="Yes"` starts the battle from that button without the setup screen, for training and the like: on the first map the mode may use, with the first two factions and the settings the player last chose.'],
      ['<Force_Limits>', 'With `<Direct_Control>`: how many units a side may have. See below.'],
      ['<Smallest_Map>', 'With `<Direct_Control>`: the shortest side a space map needs, such as `12000`. Smaller maps are not offered for the mode.'],
      ['<Largest_Map>', 'With `<Direct_Control>`: the longest side a space map may have, such as `20200`. Larger maps are not offered for the mode.'],
      ['<Map_Objects>', 'With `<Direct_Control>` in space: which objects of the map are there, and how low its planets are. See Map_Objects.'],
      ['<Skies>, <Sky Type Brightness Game>', 'With `<Direct_Control>` in space: skies in place of those of the maps, for games whose maps are mostly dark. `<Sky Type="Teal_Nebula" Brightness="0.5" Game="A_TYPE" />` names a type with a `Space_Model_Name`, how bright it is drawn against its own colours, and a type only that game or mod has. `Brightness` is 1 and every game counts when they are left out. Each map always gets the same one of them. A map that has one already keeps its own, as do battles over land, and the lights stay those of the map.'],
      ['<Space_Sky Stars Depth Keep>', 'With `<Direct_Control>` in space: how the sky is drawn, where `<Skies>` says which sky it is. The nebula gets finer threads and dust in its own place and colours, and the stars are drawn as points of many strengths. `Stars` is how many there are and `Depth` how strong the threads and the dust are, each from 0 to 3 and 1 when left out; with 0 the stars or the nebula of the map stay. `Keep="Bespin, My_Sky"` names words in the names of sky models that are left alone: with a sky model of the map whose `Space_Model_Name` has one of them in it, in capitals or not, the whole sky stays as the map has it. The sun stands where the light comes from. The large planets of a map are another row: `Planet` of `<Map_Objects>`.'],
      ['<Space_Fields>', 'With `<Direct_Control>` in space: how nebulae, ion storms and asteroid fields work and look. See Space_Fields.'],
      ['<Type_Copies>', 'With `<Direct_Control>` in space: the file with the types it copies for its battles, from `Data/XML/Type_Copies` and without `.xml`. See Type_Copies.'],
      ['<Briefings>', 'With `<Direct_Control>` in space: what the loading screen says. Each `<Title When="...">` and `<Briefing When="...">` holds a text. The first title and one of the texts that fit are shown. `When="Target=1 Team=2 | Target=2"` names values of settings and the player\'s team, 1 or 2; `|` separates lists of which one has to fit. `<Side Factions="EMPIRE" Word="Imperial" />` gives the word for a side, with a `Marker` only in the game that has that type. In a text `{own}` and `{enemy}` are those words, `{an enemy}` has its article, `{near}` is "near Kuat" or "in deep space", `{on}` is "on Kuat" or "on the planet below" and `{place}` the planet or the map. `{Own}` starts a sentence.'],
      ['<Cockpits>', 'With `<Direct_Control>` in space: the file with the cockpits players can fly from, from `Data/XML/Cockpits` and without `.xml`. See Cockpits.'],
      ['<Flight_HUD>', 'With `<Direct_Control>` in space: the script that draws your own HUD while a player flies a craft, from `Data/Scripts` and without `.lua`: `Flight_HUD/My_HUD`. See A HUD of your own.'],
      ['<Ground_HUD>', 'With `<Direct_Control>` on land: the script that draws your own HUD while a player fights on foot or in a vehicle, from `Data/Scripts` and without `.lua`: `Ground_HUD/My_HUD`. See A HUD of your own on land.'],
      ['<Deploy_Screen>', 'With `<Direct_Control>` in space: the script that draws your own screen where a player chooses a craft, from `Data/Scripts` and without `.lua`: `Deploy_Screen/My_Hangar`. See A deploy screen of your own.'],
      ['<Setup_Screen Reads_Controller="Yes">', 'With `<Main_Menu>`: the script that draws your own screen where a battle is set up, alone and in multiplayer, from `Data/Scripts` and without `.lua`: `Setup_Screen/My_Setup`. `Reads_Controller` leaves the controller to its `On_Key`. Without it the controller also moves the pointer there and presses with it. See A setup screen of your own.'],
      ['<Score_Screen Countdown="20" Vary="Target">', 'With `<Direct_Control>` in space: the script that draws your own scoreboard and the choice of the next map, from `Data/Scripts` and without `.lua`: `Score_Screen/My_Scores`. `Countdown` is how many seconds players have to choose, 20 when left out. `Vary` names a number setting of your mode that each map on offer gets another value of, from 1 up. See A scoreboard of your own.'],
      ['<Shared_Notes>', 'A name. What the deploy screen and the scoreboard keep with `Save` then goes into one book of this name, up to 600 notes, for every mode that names it: a record of all battles a player flew, for example. A note there can be a text of up to 100,000 letters, and all of them together 400,000. `Save` returns false when there is no room. Without it each script has 60 of its own.'],
      ['<Battle_Effects>', 'With `<Direct_Control>` in space: explosions, shots, engine glow and other effects of your own. See Effects and music of your own.'],
      ['<Battle_Music>', 'With `<Direct_Control>` in space: the script that chooses the music, from `Data/Scripts` and without `.lua`: `Battle_Music/My_Music`. See Effects and music of your own.'],
      ['<Stand_In_Sounds>', 'With `<Direct_Control>` in space: sounds for events that the game or a mod beside yours does not have.'],
      ['<Battle_Sounds>', 'With `<Direct_Control>` in space: how guns, jumps, lost craft and ships and the end of a battle sound.'],
      ['<Voices>', 'With `<Direct_Control>` in space: what pilots and officers say. See A battle in the distance and voices.'],
      ['<Battle_Ground File Setting Value>', 'With `<Direct_Control>` in space: the battle is flown over land when your setting `Setting` has the value `Value`. `File` is a file of `Data/XML/Grounds` without `.xml` with the land maps to choose from, see Grounds. The value is only offered in a game that has one of the maps. When `Random` decides, it can only be this one where the planet of the chosen map has a ground in the file. See Battles over land.'],
      ['<True_Sizes>', 'With `<Direct_Control>` in space: the file with the real lengths of ships and craft, from `Data/XML/Sizes` and without `.xml`. See Ships at their true size.'],
      ['<Computer_Pilots>', 'With `<Direct_Control>` in space: the file that says how well computer pilots fly, from `Data/XML/Pilots` and without `.xml`. See Computer pilots.'],
      ['<Pilot_Abilities>', 'With `<Direct_Control>` in space: the file with abilities for craft flown by pilots and the squadrons that have them, from `Data/XML/Pilot_Abilities` and without `.xml`. See Pilot_Abilities.'],
      ['<Made_Sounds>', 'With `<Direct_Control>` in space: the file with sounds the game makes from tones and hiss, from `Data/XML/Made_Sounds` and without `.xml`. See Made_Sounds.'],
      ['<Flight_Keys>', 'With `<Direct_Control>` in space: keys and controller buttons of your own for flying a craft. See Keys of your own.'],
      ['<Pilot_Views>', 'With `<Direct_Control>` in space and `<Flight_Keys>`: more cameras for a pilot. See Pilot_Views.'],
      ['<Headset>', 'With `<Direct_Control>` in space: how the mode is seen in a VR headset. See Headset.'],
      ['<Fronts>', '`Space Land` makes a battle on land and in space at the same time, like Planetary. The mode gets an entry among the battle types, and the script gets `Fronts`.'],
      ['<Tweaks_Page>', 'A page of settings in the Tweaks menu. A mode can have several.']
    ]
  },
  {
    name: 'Battle_Effects',
    intro: 'What battles look like up close, in a mode with `<Direct_Control>` in space. Each part is off until you add it. Files are particle files (`.alo`) and textures of your mod, and colours are three numbers from 0 to 1. Lists of words, such as `Shots` and `Types`, are compared with the XML name of the projectile or craft: the first row with a word that is part of the name counts, and `*` fits every name. A row with a `Game` counts only in the game or mod that has that type, such as `Game="UNSC_INFINITY"`.',
    rows: [
      ['Picture', 'The texture shots and streaks are drawn with: four fields, two by two, with the glow of a laser shot, its core, the glow of an ion shot and its core. Shots fly to the top right in it.'],
      ['<Explosions Small Large Huge Huge_From>', 'For ships and craft whose own data has no explosion, made for a size of 100: `Small`, `Large` for ships, and `Huge` for ships from the size `Huge_From`.'],
      ['<Strikes Hull Shield Above Ships_Only>, <Strike Shots Size>', 'Where heavy shots land: the particle files `Hull` and `Shield`. Each `<Strike>` in it names `Shots` and their `Size`, which grows with the ship that fired. The other shots keep the look of the game, and so do those no larger than `Above` and, with `Ships_Only="Yes"`, all shots of craft.'],
      ['<Hull_Marks>, <Hull_Mark Shots Size Color Seconds>', 'A scorch where heavy shots strike the hull of a ship. It lies on the hull and goes with it. Each `<Hull_Mark>` names `Shots`, how wide the mark is (`Size`, from 1 to 1000 units, 40 when left out), the `Color` it glows in at first, orange when left out, and the `Seconds` it stays, from 1 to 600 (45). Shots on a shield and on craft leave none.'],
      ['<Shots Thin_Models Ship_Size>, <Shot Shots Color>', 'The shape of laser and ion shots. `Thin_Models` draws shots whose model is thinner than that as light as well. `Ship_Size` makes those of ships larger or smaller than those of craft (0.85). Each `<Shot>` in it gives `Shots` a `Color`.'],
      ['<Shots File>', 'The name of a file in `Data/XML/Shots` with more `<Shot>` and `<Hit_Flash>` rows in a `<Shots>` of its own, so that several modes can share them. They come before the rows here.'],
      ['<Shot Length Width Glow Glow_Color Core Wake Side>', 'A row with a `Length`, a `Glow`, a `<Tracer>` or a `<Trail>` draws the shot in place of its model or particles. `Length` and `Width` are those of a streak in `Color`, and `Glow` is the size of the light at its front, in `Glow_Color` or `Color`, with a white middle of the size `Core`. `Wake` is how many seconds the whole way from the gun stays lit after it lands. With a `Side` the row is only for the shots of that faction.'],
      ['<Tracer Wide Long Rounds Apart Stray>', 'In a `<Shot>`: a thin white-hot line for bullets, in place of the streak and glow. `Wide` is half its width. A gun that fires fast can show several `Rounds` for each shot, `Apart` behind each other and up to `Stray` beside its line. Only the first one hits.'],
      ['<Muzzle Size Seconds Color>', 'In a `<Shot>`: a flash at the gun. It is not drawn for the guns of the cockpit the player sits in.'],
      ['<Trail Seconds Width Color Wave>', 'In a `<Shot>`: a trail that stays behind and fades after `Seconds`. `Wave` is how far it drifts.'],
      ['<Shot Shots Craft As>', 'Shots of the types in `Craft` that are drawn as another projectile, the one in `As`: a craft that fires green can be made to fire red. For shots without a model. What the shot does stays as it is.'],
      ['<Hit_Flash Files Size Seconds Color Sparks>', 'In `<Shots>`: a light where shots land, for those whose hit effect has a word of `Files` in its name. The effect itself plays too. `Sparks` is how far sparks fly.'],
      ['<Effect_Sizes>, <Effect Files Size>', 'Makes the particle effects on the models of ships and craft larger or smaller, such as lights that are too bright from close by.'],
      ['<Hull_Tones>, <Craft Models Tone Fill Glow>', 'Darker or lighter hulls for craft whose model has a word of `Models` in its name, for models that are too bright from close by. `Tone` is the share of the light they give back (0.5 is half), `Fill` the same for the softer lights of the map (as `Tone` if you leave it out) and `Glow` for the light of the hull itself.'],
      ['<Gun_Flash Size>', 'A flash at the guns of craft, by `Size`.'],
      ['<Damaged_Craft Smoke Smoke_Below Fire Fire_Below>', 'Trails of damaged craft: the particle file `Smoke` below the hull `Smoke_Below` (0.5 is half), and `Fire` below `Fire_Below`. Made for a craft of size 10.'],
      ['<Dust Amount>', 'Dust that flies past the pilot, up to an `Amount` of 1000.'],
      ['<Ion_Lightning>', 'Lightning over what an ion shot has stopped.'],
      ['<Broken_Craft Pieces Seconds Fire Wings>', 'The hull of a craft that is destroyed breaks into `Pieces`, 2 to 8 and 4 when left out, that fly on the way it had for about `Seconds`, 0.5 to 20 and 4 when left out. Over land they fall. `Fire` is a particle file each of them burns with, made for a piece of size 5. With `Wings="Yes"` the wings come off the body first, and the body breaks into what is left of the `Pieces`. An example is `<Broken_Craft Fire="P_My_Smoke" />`.'],
      ['<Craft_Blasts Color Cool_Color Smoke_Color Sparks Arc_Color Seconds Blasts>', 'How craft go: a short flash, fire that keeps the way the craft had and cools to dark smoke, and sparks. With `<Broken_Craft>` the pieces are black with soot in patches. It is drawn without a file, and an example is `<Craft_Blasts />`. For craft it takes the place of `<Explosions>` and of the explosion in their own data; ships keep those. With `<Broken_Craft>` its pieces trail fire and smoke too, unless that names a `Fire`. A craft that spins away or falls burns on its way, and one that meets the ground burns there. The fire breaks out in `Color`, orange when left out, and dies in `Cool_Color`, which goes with `Color` when left out. `Smoke_Color` is a dark grey without it. `Sparks` is how many fly, up to 60 (16), a third of them in `Arc_Color` if there is one. The smoke lasts for `Seconds`, from 0.5 to 10 (2.6). `Blasts` is how many smaller ones follow the first, up to 6, for craft with torpedoes on board (none).'],
      ['<Craft Types Color Cool_Color Smoke_Color Sparks Arc_Color Seconds Blasts>', 'In `<Craft_Blasts>`: the same for the `Types` it names.'],
      ['<Engine_Glow Size Color>, <Craft Types Color Engines>', 'Light at the engines of the pilot\'s craft, with a flare on boost, by `Size` and `Color`. Each `<Craft>` in it gives `Types` a `Color` or `Engines`: places as `forward left up` with commas between them, such as `"-3 0.5 0"`, for models that do not mark their engines. A place on the left also counts on the right.'],
      ['<Engine_Flames Color Length Boost_Length Glow Boost_Glow Idle Fire>', 'Light in the engines of all craft and ships, a glow about them and a flame behind them that grow with the speed, in place of the effects on their models and of `<Engine_Glow>`. An example is `<Engine_Flames />`. `Length` and `Boost_Length` are how long flames of craft are at full speed (1) and in a boost (2.5), and `Glow` how wide the glow is (1.6), all in widths of the engine, up to 40. `Boost_Glow` is the share by which the glow grows in a boost (0.4), and `Idle` how much of its light an engine keeps at rest, from 0 to 1 (0.36). Those of ships are a quarter as long. Engines on a part of a craft that moves, such as a wing that opens, move with it. When an engine hardpoint of a ship is destroyed, the engines nearest to it go dark, and `Fire` is a particle file some of them burn with until it is repaired, made for a craft of size 10.'],
      ['<Craft Types Color Length Boost_Length Glow Boost_Glow Idle Fire Engines>', 'In `<Engine_Flames>`: the same for the `Types` it names, craft or ships. `Engines` are their places as in `<Engine_Glow>`, used instead of those on the model; they do not move with its parts. A fourth number is how wide an engine is, and a fifth how tall, for one that is a slot: `"-6 0 0.5 9 1"`.'],
      ['<Wing_Vapor Seconds Color>', 'Over land: vapor that craft trail from their wing tips in hard turns, steep dives and a boost. It hangs for `Seconds`, from 0.1 to 5 (0.7), and is white when `Color` is left out, in the light of the map. An example is `<Wing_Vapor />`.'],
      ['<Missile_Glow Size Color Torpedo_Color Hide_Models>', 'Light and a trail on the missiles of craft, by `Size`, `Color` and `Torpedo_Color`. The models of those named in `Hide_Models` are not drawn.'],
      ['<Hyperspace_Streaks Color Stretch Burn_Up>', 'Ships become lines of light as they jump, in `Color`. With `Stretch="Yes"` their hulls are drawn out along their way too, come from farther off, and leave with their engines burning white. `Burn_Up` is how long before the jump that begins, in seconds (1.5), or `Whole` for a glow that grows from the moment they are sent away.'],
      ['<Portals>, <Portal Factions Color Rim Deep_Color>', 'Ships and craft of the `Factions` in a `<Portal>` come and go through an opening in space in place of a jump. A ship comes out of it bow first, larger ones slower: about 4 seconds for a craft and up to 13 for the largest ships, and at most 8 to leave. What is still behind the opening is not in the battle: it cannot be hit or aimed at and does not fire. `Color` is the light of its rim, `Rim` how wide that is for the opening, from 0.02 to 0.5 (0.1), and `Deep_Color` the colour inside, a darker `Color` when left out. Sides without a row jump as always, with `<Hyperspace_Streaks>` if you have them. An example is `<Portals><Portal Factions="*" /></Portals>`.'],
      ['<Flak File Every Reach Size At_Craft Beside Craft_Size>', 'Bursts between ships of both sides, which hit nothing: the particle file `File`, one `Every` so many seconds ("0.65 1.35", from and to), between ships that are `Reach` apart ("400 3200"), of the size `Size` ("16 36"). With `At_Craft`, from and to as well, the guns of ships that may not aim at craft, those with both `Fighter` and `Bomber` in their `Fire_Category_Restrictions`, fire at those of the other side that are so near. `At_Craft="500 5200"` suits large ships, and without it they do not fire at craft. Their shots fly and are heard, and go off `Beside` a craft ("110 300") without harm, of the size `Craft_Size` (as `Size`).'],
      ['<Hull_Fires Fire Smoke Blast Size Worn After Wrecks Fresh>', 'Ships that have been in the battle for a while burn in places on their hull. `Worn` is how much of it burns in the end ("0.1 0.5", from and to) and `After` the seconds that takes ("500 1500"). The share `Fresh` of the ships hardly burns, and the share `Wrecks` burns all over. `Fire` and `Smoke` are particle files made for a craft of size 10, for the fires near the camera, and `Blast` one for small explosions now and then. `Size` makes all fires larger or smaller. See `Fleet.Set_Fires`.']
    ]
  },
  {
    name: 'Stand_In_Sounds',
    intro: 'Sounds for events nobody has given a sound. An event that has one keeps it. The first row that fits an event counts.',
    rows: [
      ['<Sound Event Files Volume Distance Most>', 'The name of the `Event`, its `Files` (one is picked each time), the `Volume` from 0 to 100, the `Distance` it is heard at in full, and the `Most` that play at once. `Event` can hold several names. In a name, `*` stands for any letters and `#` for a digit: `TIE_SPACE_EXPLOSION*`.'],
      ['As', 'In place of `Files`: the name of another event that is heard instead.'],
      ['Replace', '`Yes` also takes the place of an event that has a sound. For a mod that names recordings it does not have.'],
      ['Game', 'The row only counts in a game that has this type, or one of several.']
    ]
  },
  {
    name: 'Battle_Sounds',
    intro: 'How a battle sounds, in a mode with `<Direct_Control>` in space. Each part is off until you add it. `Game` in a row makes it count only in a game that has that type, or one of several.',
    rows: [
      ['Heights', '`Yes` lets shots, hits, explosions and engines be heard from their own height. Without it they are heard from the plane of the battle.'],
      ['<Guns No_Voices>', '`Yes` keeps guns from playing voice lines, which some mods give them.'],
      ['Fill_Missing, Helpers, Ship_Shots', '`Fill_Missing="Yes"` gives a gun of a ship without a sound that of others of its kind: of the same ship, then of all guns with the same shot, then of all guns whose shot is one of `Ship_Shots` (`PROJ_SHIP*`). Guns with a word of `Helpers` in the name of their shot stay as they are.'],
      ['Least_Distance', 'Every gun is heard in full at least this far, also those of the player.'],
      ['Ion, Torpedo, Missile', 'Names of events. `Ion` is for ion cannons with the sound of a torpedo. `Torpedo` and `Missile` are for what craft launch when it has no sound of its own, or only that of the lasers.'],
      ['<Gun Shots Sound Game>', 'In `<Guns>`: the `Sound` of guns that still have none, by words in the name of their shot.'],
      ['<Ship_Pitch Length Change Range Events>', 'The guns of long ships sound deeper. At `Length` a sound is as recorded. Twice as long takes `Change` off (0.09), within `Range` ("0.7 1.12"). Only for the sounds in `Events`.'],
      ['<Heat_Sound When Sound Volume Every>', 'What the pilot hears of their own guns with the rule `Gun_Heat`, in place of the tones of the game. `When` is `Hot` as they get close to overheating, `Overheated`, or `Ready` when they can fire again. `Sound` names events, of which the first that exists is played, with a `Volume` from 0 to 100, at most once in `Every` seconds.'],
      ['<Hit_Sound When Every Within Softer Softest Drift>', 'What a pilot hears when the own shots hit something, in place of the tones of the game. `When` is `Shield`, `Hull`, `Torpedo` for a missile or torpedo, or `Kill`. It is not played within `Every` seconds of the last one. Hits within `Within` seconds of each other get softer, each by the factor `Softer`, down to `Softest`. `Drift` is how much the pitch differs from one to the next (0.05). The rule `Hit_Sounds` and `View.Set_Hit_Volume` still count.'],
      ['<Tone Wave From To After Time Volume>', 'In `<Hit_Sound>`: one of the tones it is made of. `Wave` is `Sine`, `Triangle`, `Square`, `Sawtooth` or `Noise`. It goes from the pitch `From` to `To`, both in hertz, starts `After` seconds and lasts `Time` seconds, with a `Volume` from 0 to 100.'],
      ['<Unit_Death On Types Event Volume Game>', 'What is heard of a craft or ship that is lost, together with the sound in its own XML (`Death_SFXEvent_Start_Die`). `On` is what it flew into or came down on: `Ship`, `Rock` or `Air` in space (`Air`: nothing, it was shot down), and over land also `Building` (one that belongs to a side), `Shield`, `Plant`, `Thing` (a rock, a house of the map or anything else that stands there), `Water`, `Lava`, `Snow`, `Dust`, `Grass`, `Stone`, or `Ground` for any of the last four. The first row that fits is heard. A row without `On` is for what craft are built of. It is heard as well, whatever they hit, and again only the first that fits. `Types` names the types it counts for (`TIE_*`), also ships and stations, or `*` for all there are. When left out it counts for all fighters and bombers. Of the events in `Event` the first that the game has is played, with a `Volume` from 0 to 100. A craft that falls burning (`Falling_Craft` of a `<Ground>`) is heard again where it comes down. The engine brings no sounds for this: without an event that the game or your mod has, nothing more is heard than before.'],
      ['<Jumps Length Deeper Farther Farthest Leaving>', 'The jump of a ship longer than `Length` sounds deeper, by the power `Deeper` of how many times as long it is (0.06), and is heard farther, by the power `Farther` (0.25), up to `Farthest` times as far. This goes for ships that arrive, retreat or are sent away. `Leaving` is the event for those a script sends away with `Fleet.Jump_Out`, which are silent without it. A `SFXEvent_Leave_To_Hyperspace` in the XML of their faction comes first.'],
      ['<End_Lines Match_Result>, <End_Line Factions Won Lost Game>', 'What is said when the battle ends: the events `Won` and `Lost` for these `Factions`. `Match_Result="Yes"` leaves out recordings that are named for the other result.']
    ]
  },
  {
    name: 'Voices',
    intro: 'What pilots and officers say, in a mode with `<Direct_Control>` in space. It plays recordings that the game and its mods already have. For each occasion the rows are tried from the top, and the first with a sound that exists speaks.',
    rows: [
      ['<Voice When Lines>', 'The occasions of the row in `When`, and in `Lines` what to say, best first. A line is a tag in the XML of the craft or of the faction, such as `SFXEvent_Attack`, or the name of a sound. `*` in it stands for the officer: `*_Enemy_Fleet`.'],
      ['When', '`Arrival`, `Lost`, `Kill`, `Tailed`, `Attack_Order`, `Cover_Order`, `Form_Up_Order` and `Free_Order` come from the game, about the craft of the player. Any other name is yours, for `HUD.Speak`.'],
      ['Officer', 'Only for players with one of these officers.'],
      ['Not', 'Words. A sound with one of them in its name is passed over.'],
      ['Volume', 'From 0 to 100.'],
      ['Every', 'The seconds before the row speaks again.'],
      ['After', 'For `Tailed`: how many seconds an enemy must stay behind the craft.'],
      ['<Officers Names Lines>', 'The names officers can have, such as `RHD EHD UHD`, and the tags of a faction whose sound begins with that name. When they do not tell, the officer is the value `Officer` that your battle script gives with `HUD.Set_Value`.'],
      ['<Speaker Craft As>', 'A craft that borrows the lines of another.']
    ]
  },
  {
    name: 'True_Sizes',
    intro: 'The file that `<True_Sizes>` names: how long ships and craft are in metres, so that all of them are drawn, hit and flown around at one scale. Strength, speed and range stay as they are.',
    rows: [
      ['Units_Per_Metre', 'How many units of the map a metre is.'],
      ['Full_Size_Map', 'On a map with a shorter side than this, ships shrink with it. Craft do not.'],
      ['Other_Ships', 'What a ship without a length here is of its usual size, such as `2.5`. Stations keep theirs.'],
      ['<Ship Length Types>', 'The `Length` of these ship types in metres.'],
      ['<Craft Length Models>', 'The `Length`, `Width` or `Height` in metres of craft with one of these models, without `.alo`. Every craft and Hero with that model gets it.'],
      ['<Craft_Hits Least Most>', 'The ball round a craft that shots have to touch, never smaller nor larger than this.'],
      ['<Ship_Shots>, <Shot Shots Size>', 'The shots of a ship grow as it does, times the `Size` of the first row with a word of `Shots` in their name. Without this they keep their size.'],
      ['<Game Marker Model_Metres>', 'What counts for one game or mod alone. `Marker` is a type only that one has. Ships and craft without a length are `Model_Metres` times their model and `Scale_Factor`, and `<Ship>` rows and a `<Ship_Shots>` inside come before the others.']
    ]
  },
  {
    name: 'Map_Objects',
    intro: 'In a mode with `<Direct_Control>` in space: which of the objects a map has are there. Each kind is `Yes`, `No` or the name of one of your settings, so the player can choose. A kind you leave out is there. What is left out is not drawn, stops nobody and is not in `Fleet.Get_Scenery`.',
    rows: [
      ['Scenery', 'The props in the background, such as moons. The planet the battle is fought over always stays.'],
      ['Asteroids', 'Asteroid fields and rocks.'],
      ['Nebulae', 'Nebulae and ion storms.'],
      ['Structures', 'Everything else, such as wrecks and buildings of nobody. Markers and the targets of superweapons always stay. `Fleet.Clear_Map` still removes the units among them.'],
      ['Background_Drop="6000"', 'Lowers what is in the background and below the battle by so much, for more room over a planet. `Fleet.Get_Scenery` tells its lowered place.'],
      ['Planet="Low"', 'Draws the planet of the map as part of the sky, large and low with its curved edge in view, so nothing in the battle is ever behind it. It is the largest object in the background below the battle whose model is drawn as a planet with air and that is at least 4000 long, or `Planet_Size` if that is less. All such objects then leave the map, and moons stay. In a battle of a campaign that a superweapon can come to, or over a world that is destroyed, the planet or what is left of it stays in its place on the map instead. With `Background_Drop` as well, the planet goes by `Planet` and everything else by the drop. Works with and without `<Space_Sky>`. Where the sky stays as the map has it, by `Keep` or because it shows the air of a planet instead of space, the planets stay in their places too.'],
      ['Planet_Size="20000"', 'From which size on something in the background is the planet and not scenery. 20000 when left out.']
    ]
  },
  {
    name: 'Space_Fields',
    intro:
      'In a mode with `<Direct_Control>` in space: how the nebulae, ion storms and asteroid fields of the maps work and look. Each part is off until you ask for it.',
    rows: [
      [
        'Height="Yes"',
        'Each field works only as high and as low as it is drawn, so craft can fly over and under it. An ion storm then puts out the shields of a craft at most a quarter of a second after it flies in, and until `Ion_Storm_Shield_Disable_Time` of `GameConstants.xml` has passed since it left. The ways ships choose and the map functions `Is_Point_In_Nebula`, `Is_Point_In_Ion_Storm` and `Is_Point_In_Asteroid_Field` still count the field at every height. Without this all of it does, as in the original.'
      ],
      [
        '<Solid_Cloud Kind="Nebula">',
        'Draws the nebulae, or with `Kind="Ion_Storm"` the ion storms, as solid clouds in the place of the skins and puffs of the game. The row alone is enough. A field that is both is an ion storm here. These are not the `<Clouds>` of battles over land. It never takes more than a fifth of the light of a craft or a ship away.'
      ],
      [
        'Color="0.4 0.7 1"',
        'With `<Solid_Cloud>`: red, green and blue from 0 to 1. Without it each cloud has the colours it has in the game or the mod beside yours.'
      ],
      ['Density="1"', 'With `<Solid_Cloud>`: how much of the stars it hides, from 0 to 3.'],
      ['Size="1"', 'With `<Solid_Cloud>`: how large it is drawn next to where it works, from 0.3 to 3. At 1 both are the same.'],
      ['Brightness="1"', 'With `<Solid_Cloud>`: how bright it shines, from 0 to 4.'],
      [
        'Lightning="Yes"',
        'With `<Solid_Cloud>`: keeps the flashes the game has in it. `Yes` for an ion storm and `No` for a nebula when left out.'
      ],
      [
        '<Rocks Small="1">',
        'Draws the small stones of asteroid fields, and the scraps of fields of wreckage, as solid lumps that stay in their places, in place of the flat cards that fade and come again elsewhere. `Small` is how many there are, from 0 to 3 and 1 when left out. Craft fly through them, as they do through the cards. This is for objects of the map with `Is_Asteroid_Field`, or with `ASTEROID` or `JUNK` in their name, and of their effects for those with `asteroid_field` in the name or a name that starts with `p_junk` and a number. Other effects stay flat cards.'
      ],
      [
        'Steady="Yes"',
        'With `<Rocks>`: the large rocks turn on without end, where the clip of some leaps back to its start. `Yes` when left out. What a craft hits stays where it is.'
      ]
    ]
  },
  {
    name: 'Grounds',
    intro: 'The file that `<Battle_Ground>` names: the land maps a battle in space can be flown over, and how large they become. The numbers in `<Grounds>` count for all maps, those in a `<Ground>` for that one.',
    rows: [
      ['<Ground Map Name Offered>', 'A land map, such as `_MP_LAND_GEONOSIS`. Maps the game does not have are left out. `Name` is for you. With `Offered="No"` it is only there for a battle that names the map itself.'],
      ['Made="Yes"', 'For a land map made for such a battle: its land and all props on it are taken just as the map file has them, also those that hang in the air, such as roofs, bridges and rock over a cave. Nothing is spread out, smoothed, moved, added or left out, and past the edge the last heights of the map go on. The battle is as large as the play area of the map, or as `Half` says. Craft and shots hit the props by their own shape. `Spread`, `Height`, `Steepest`, `Mountains`, `More_Plants`, `Most_Things`, `Buildings` and `<City>` do nothing here, but see `Country`. Props can be types from `<Type_Copies>`, so the map needs no `GameObjectFiles.xml` of its own.'],
      ['Floor="0"', 'The height in the map file that becomes height 0 of the battle, where battles in space are fought too. Without it this is the middling height of the land.'],
      ['Country="Yes"', 'With `Made`: past the edge of the map open country goes on as round other maps, with hills, woods, lakes and far mountains made of the ground and the plants of your map. The map itself stays as you made it. `Steepest`, `Mountains`, `More_Plants` and `Most_Things` count for the country. The nearer the ground at the edge of your map is to the ground beside it, the better they meet.'],
      ['Drawn="No"', 'With `Made`: the land itself is not drawn, only met by craft and shots. For a map whose ground is made of props with a shader of their own, which lie just over the land. It is drawn when this is left out.'],
      ['Not_Solid="My_Lamp Leaves"', 'With `Made`: parts of names, with spaces between them. Craft and shots go through props with one of them in the name of their type or model, and through parts of a model with one in theirs. Grass, bushes and lights are never solid.'],
      ['Not_With="A_TYPE"', 'Types that only some mods have. In a game with one of them there are no battles over land.'],
      ['Spread="2"', 'How many times larger than the map the land is.'],
      ['Height="2"', 'How many times higher its hills are.'],
      ['Widest="11200"', 'The longest side the battle may have. A map that would be longer is made less large.'],
      ['Half="4600"', 'The battle ends this far from the middle, also when the map goes on. In a city it goes at least this far, also past the edge of the map.'],
      ['Ceiling="1100"', 'How far over the highest hill craft can fly.'],
      ['Clear="70"', 'How far above the hills near them computer pilots stay when they fly low.'],
      ['Look="240"', 'How far round them they look for those hills.'],
      ['Deadly="0.6"', 'A craft that meets the ground at this share of its top speed is lost. Slower ones bounce off and are damaged.'],
      ['Steepest="1.45"', 'The steepest the land may be: how much it rises over the same distance.'],
      ['Mountains="1500"', 'How high the mountains in the distance are.'],
      ['Buildings="No"', 'Leaves out the houses of the map. Its trees and rocks stay.'],
      [
        'Falling_Craft="Yes"',
        'A craft that spins away as it dies (`Spin_Away_On_Death` in its own XML) falls burning to the ground and blows up where it comes down, and one that dies on the ground blows up right there. When left out it spins away in the air as in space.'
      ],
      ['More_Plants="3"', 'How many more of each plant and small rock there are, as the land is larger than its map.'],
      ['Fly_Over="240"', 'Computer pilots fly over things up to this tall, and round taller ones.'],
      [
        'Most_Things="13000"',
        'The most things that stand on the land, up to 100000. With `Made` it counts what grows round your map, not what is on it.'
      ],
      ['Cell="40"', 'The size of the squares the land is made of. Smaller ones look better and cost more.'],
      ['Margin="3400"', 'How far past the edges of the battle the land has squares of that size.'],
      ['Reach="60000"', 'How far the land goes on in the distance.'],
      ['<City Level Lots Open>', 'In a `<Ground>`: the map is a city, and its streets go on as far as you can see instead of open country. `Level` is how high the streets are on the map. `Lots="30 80"`: ground of the map between these heights is a sunken lot, which is built over, and all lower ground is water. `Open="1320"`: up to this place along the map (y) it is open country, which is built over as well. Heights and places are those of the map. The city is as wide as `Spread` says, whatever `Widest` is.'],
      ['<City Avenue Quays Canal>', 'Where the new streets start from, as two places on the map. `Avenue="3260 3580"` is a wide street of the map that runs along y, by its two edges in x. `Quays="1160 2120"` is one that runs along x, by its edges in y. With `Canal="1320 1720"` the water between these two places in y goes on past the map.'],
      ['<City Towers Lines>', 'Parts of the names of things on the map, with spaces between them. Those with a word of `Towers` are the towers of the city: they are put in rows along the streets, facing them, in the whole city. Those with a word of `Lines`, such as walls and railings, become as much longer as the land is.'],
      ['<City Wall On_Walls>', 'Types of props. `Wall` is a low wall that goes along the new streets. `On_Walls` are things that stand on it here and there: mostly the first of them, now and then one of the others.']
    ]
  },
  {
    name: 'Country',
    intro:
      'In a `<Ground>`: what lies past the edges of a land map, instead of the kinds the engine picks itself. Works on ordinary maps and on `Made="Yes"` maps alike. Without it the engine chooses, and `Country="Yes"` keeps working as before.',
    rows: [
      [
        '<Country Mountains="No">',
        'Holds the `<Region>` rows for this map. With `Mountains="No"` there are no far mountains on the horizon; they are there when left out.'
      ],
      [
        'From="1000"',
        'In `<Country>`: how far past the edge of the battle things begin to grow, up to 6000, also where the ground is still that of the map. Use it when the trees of a map end before the map does. When left out they begin where the map ends.'
      ],
      ['Until="11000"', 'In `<Country>`: how far past the edge of the battle trees go on, up to 16000. 8000 when left out.'],
      [
        'Rest_Until="5000"',
        'In `<Country>`: how far past the edge of the battle everything else, such as rocks and plants, goes on, up to 16000. 3200 when left out.'
      ],
      [
        '<Region Land="Wood">',
        'One kind of land around the map. Only the regions you list are used. `Land` is one of `Map`, `Plain`, `Ridge`, `Mesa`, `Canyon`, `Wood`, `Dunes`, `Rocks`, `Lake` and `River`.'
      ],
      ['Share="3"', 'How often this region comes, against the others. 1 when left out.'],
      ['Trees="1"', 'How many trees grow there, from 0 to 1. The engine\'s own number for that kind of land when left out.'],
      ['Rocks="0.2"', 'How many rocks lie there, from 0 to 1. The engine\'s own number when left out.'],
      ['Plants="0.3"', 'How many smaller plants grow there, from 0 to 1. The engine\'s own number when left out.'],
      ['Clearings="0"', 'How much of a wood is open, from 0, unbroken forest, to 1, all open. The engine\'s own clearings when left out.'],
      ['Every="75"', 'How far apart things stand there, from 40 to 400. 150 when left out, which is an open wood; half of it stands four times as many. `Most_Things` still counts.'],
      ['Things="My_Tree My_Fern"', 'Prop types that stand in this region, with spaces between them. When left out, the trees, rocks and plants of the map.'],
      ['Layers="My_Moss"', 'Ground texture names from the map to paint this region with, with spaces between them. When left out, the engine picks from the map\'s own textures.']
    ]
  },
  {
    name: 'Ways',
    intro:
      'The ways computer pilots know through a land map: along a tunnel, under a street or between trees. Without them they stay above everything. The file goes in `Data/XML/Grounds/Ways`, and the `<Ground>` of the map names it. Give the pilots `<Foresight>` too, in Computer_Pilots. Without it many of them crash on a map with ways.',
    rows: [
      ['<Ground Ways="My_Ways">', 'The file with the ways of this map, without `.xml`.'],
      [
        '<Way Name>',
        'One way. `Name` is for you. Pilots fly along it in both directions, to get away from someone behind them or after an enemy who is in it. Where the end of a way lies in another, they can fly on into that one.'
      ],
      [
        '<Point>-1200, 300, 90</Point>',
        'The line in the middle of the way, from two points on: x, y and the height to fly at. They are places of the battle, as your scripts have them: 0, 0 is the middle of the map, and heights count from its middling ground or from `Floor`. Pilots fly in at the first or the last, so let these lie a little outside, where a craft has room to line up and nothing is over it.'
      ],
      ['Width="100"', 'How wide the free room round the line is.'],
      ['Height="80"', 'How far above and below the line there is room.'],
      ['Round="200"', 'The radius of the bends at the corners. Without it the corners are sharp. Pilots slow down for tight ones.'],
      [
        'Covered="Yes"',
        'Something is over it, so pilots only fly out at its ends. Without it they also climb out along the way when nobody is after them any more.'
      ],
      ['Follow="Yes"', 'Pilots only fly into it after an enemy.']
    ]
  },
  {
    name: 'Weathers',
    intro:
      'Weather your mode chooses for a battle over land, in the file that `<Battle_Ground>` names. Each `<Weather>` stands for one value of a setting. `Value` and `Name` are enough for clear weather, and `Scenario` for one that falls. See Battles over land.',
    rows: [
      [
        '<Weathers Setting="Weather">',
        'Goes in `<Grounds>` and counts for all its maps. `Setting` is one of your settings, so chance (`Random`) or the host decides it. A value without a `<Weather>` leaves the map its own weather.'
      ],
      ['<Weather Value="2" Name="Rain">', 'The weather for this value. Your scripts get the name.'],
      ['Scenario="Rain_Constant"', 'What falls, is heard and flashes: a name from `WeatherScenarios.xml`. Without it the sky is clear.'],
      [
        'Lands="Temperate Forest"',
        'Kinds of land it can be on: `Temperate`, `Arctic`, `Desert`, `Forest`, `Swamp`, `Volcanic` or `Urban`. On another land the first `<Weather>` with a `Scenario` that suits it is taken. All kinds when left out.'
      ],
      [
        'Missile_Range="0.8"',
        'The share of their range that is left to missiles and torpedoes: for a lock, and for those that look for a target themselves. From 0.05 to 4, and 1 when left out.'
      ],
      ['Gun_Reach="0.85"', 'The same for the range of guns on the ground.'],
      [
        'Sight="1400"',
        'How far off pilots see other craft, for people and computer pilots of both sides. A craft farther away has no mark and cannot be a target. When left out, or at 0, they see as far as ever.'
      ],
      [
        'Wind="0.6"',
        'How strong the wind of this weather is: 0 for still air, 1 for a storm, 2 at most. A compiled shader (`.fxo`) of your models gets it as a `float4` with the semantic `WIND_BEND_VECTOR`, as the headers of the game name it: where it blows as x and y, in z how far it has blown so far, and how strong it is now. So your trees and flags can bend alike on every computer, and with `dot(place.xy, wind.xy) - wind.z` gusts can run over them. The shaders of the game do not use it.'
      ],
      [
        'Wet="0.8"',
        'How wet the land gets in this weather, from 0 to 1. A compiled shader (`.fxo`) of your models gets it as a `float` with the semantic `MAP_WETNESS`: it goes up as the rain comes and down over a minute and a half once it stops, the same for all players. In a weather without a `Scenario` it stays as it is, for puddles after the rain. Without it your shader keeps the value it has for that constant. The shaders of the game do not use it.'
      ],
      ['Gusts="0.5"', 'With `Wind`: how far it drops between its gusts. 0, when left out, for a steady wind, 1 for one that nearly stops.'],
      [
        'Wind_From="240"',
        'With `Wind`: where it comes from, in degrees as in the map editor: 0 is the right edge of the map, 90 the top and 180 the left. When left out chance decides for each battle. The clouds go the same way.'
      ],
      [
        'Sky="0.4 0.45 0.5"',
        'The colour of the clouds of this weather, as red, green and blue from 0 to 1. They cover the sky and hide the sun, and the haze has their colour. At night they are darker. Without it the map keeps its own sky.'
      ],
      [
        'Sun="0.35"',
        'The share of the sunlight that comes through. The less it is, the fainter the shadows. From 0.05 to 4, and 1 when left out.'
      ],
      [
        'Haze="0.4"',
        'How far off the haze of `<Ground_Look>` is in it: 0.4 brings it to less than half the distance. From 0.05 to 4, and 1 when left out.'
      ]
    ]
  },
  {
    name: 'Times',
    intro:
      'Times of day for a battle over land, in the file that `<Battle_Ground>` names. `<Times>` and `<Lamps>` go in `<Grounds>` and count for all its maps, a `<Light>` goes in a `<Ground>`. `<Light Time="Night" />` is enough for a map file with a light of that name. See Battles over land.',
    rows: [
      [
        '<Times Setting="Time_Of_Day">',
        'The time of day your mode chooses, by one of your settings, like the weather: `<Setting Name="Time_Of_Day" Label="Time of day" Type="Choice" Choices="Random, Day, Night" Random="2 3" />`. On a map that lacks the time, chance takes one it has. The weather is laid over its light.'
      ],
      ['<Time Value="3" Name="Night">', 'The time of day for this value of the setting. `<Light>` and your scripts use the name.'],
      [
        '<Lamps Names="Windows Signs">',
        'Up to 16 groups of lamps on your maps, with names of your own. A compiled shader (`.fxo`) of your models gets their brightness as sixteen numbers in this order, in a constant `float4 lamps[4]` with the semantic `MAP_LAMPS`, and draws each lamp as bright as its group. A `<Lamp>` that lights the ground can be in such a group too.'
      ],
      [
        '<Light Time="Night">',
        'In a `<Ground>`: the map has this time of day from `<Times>`. A map without any `<Light>` keeps its own light.'
      ],
      [
        'Environment="Night"',
        'The light of the map file it has then, by its name in the map editor. Without it that is the one with the name of the time.'
      ],
      ['Haze="1500 9000"', 'From where to where what is far off fades then, in place of the `Haze` of `<Ground_Look>`.'],
      [
        'Lamps="Windows:0.5 Signs:1"',
        'How bright each group of `<Lamps>` is then, from 0 to 4. A group that is not named keeps the brightness 1.'
      ],
      [
        '<Depths From="0" To="-600">',
        'In a `<Light>`: the haze and shade further down at this time, in place of the `<Depths>` of `<Ground_Look>`, with the same attributes.'
      ],
      ['<Air>', 'In a `<Light>`: the layers of haze at this time, each a `<Layer>`, in place of those of `<Ground_Look>`.']
    ]
  },
  {
    name: 'Prop_Look',
    intro:
      'A prop of a land map that stands as an animation of its model leaves it, or in another colour: a gate that is open, a crane that is lowered, a hut of darker wood. It works for the maps and models of the game as they are. A `<Prop_Look>` goes in a `<Ground>` of the file that `<Battle_Ground>` names, or in `<Grounds>` for all its maps, and counts for all props of its type. The one in the `<Ground>` comes first. For one of them alone, give it a type of its own with `<Type_Copies>`.',
    rows: [
      [
        '<Prop_Look Type="My_Gate">',
        'The type of the props, as the map file names it. It needs `Animation`, `Tint` or both. Such a prop stands still, also when its model has an animation of its own.'
      ],
      [
        'Animation="Deploy"',
        'The animation it stands in: the end of the name of its file, without that of the model. For `My_Gate.alo`, `Deploy` is `My_Gate_Deploy_00.ala` and `Deploy_01` the next. Craft and shots hit the prop as it is seen then. Parts of a model that bend like skin keep their shape.'
      ],
      ['At="1"', 'How far along the animation it stands: 0 is its beginning and 1, when left out, its end.'],
      [
        'Tint="0.8 0.85 1"',
        'The light on it is multiplied by this colour, as red, green and blue from 0 to 4: 1 leaves it as it is, less makes it darker. Grass keeps the colour of the ground.'
      ]
    ]
  },
  {
    name: 'Prop_Far',
    intro:
      'A lighter model of your own for props of a type when seen from afar, and how far off they are drawn at all. A `<Prop_Far>` goes in a `<Ground>` of the file that `<Battle_Ground>` names, or in `<Grounds>` for all its maps. Rows in a `<Ground>` come before those of `<Grounds>` for the same type. Give several rows for one type to step through more than one model with distance. The shadow is that of the model that is seen, while hits keep using the near one. Without it, the game draws the prop as before.',
    rows: [
      ['<Prop_Far Type="My_Tower">', 'The type of the props, as the map file names it. It needs `Model`, `Seen` or both.'],
      [
        'Model="My_Tower_Far"',
        'The lighter model drawn from `From` onward: a file in `Data/Art/Models`, with or without `.alo`. Its leaves, if it has any, are cut out with a hard edge and do not sway, so that very many cost little.'
      ],
      ['From="1600"', 'How far off the lighter model takes over, in units, from 100 to 100000. 3400 when left out.'],
      [
        'Seen="9000"',
        'How far off props of this type are drawn at all, in units, from 100 to 100000. Left out, the distance goes by the height of the prop as before.'
      ],
      [
        'Shadow="Yes"',
        'This lighter model also throws the shadow while the eye is nearer than `From` and the full model is seen. It makes shadows much cheaper where very many props have fine models. The two should have the same outline. No when left out.'
      ]
    ]
  },
  {
    name: 'Lane',
    intro:
      'Traffic over the land: things that fly along a line, one behind the other and one way. A `<Lane>` goes in a `<Ground>` of the file that `<Battle_Ground>` names, for a map of the game as for one of your own, and needs only `Models` and two points.',
    rows: [
      [
        '<Lane Models="My_Speeder">',
        'In a `<Ground>`: what flies there. `Models` are their files without `.alo`, in the folder `Data/Art/Models`; each thing gets one of them by chance. The front of a model looks along -y, as with ships. Craft and shots hit them, and everyone sees each at the same place.'
      ],
      [
        '<Point>-9000, -620, -130</Point>',
        'In a `<Lane>`: a corner of its line, as x, y and height in the battle, which has its middle at 0, 0. Heights count from the middling ground of the map or from `Floor`, as for `<Ways>`, so keep it above the hills on its way. It needs two or more. Things come in at the first and are gone at the last, so put both out of sight, or make them the same place for a round trip. Two of the points have to be different.'
      ],
      ['Speed="74"', 'How fast they fly, in units a second, from 1 to 1000. 70 when left out.'],
      ['Gap="90"', 'How far one is behind the other on average, from 10 to 5000. They fly in loose groups. 100 when left out.'],
      ['Round="260"', 'The radius of the bends at the corners. Without it the corners are sharp.'],
      ['Solid="No"', 'Craft and shots go through them. They hit them when it is left out.']
    ]
  },
  {
    name: 'Waves',
    intro:
      'Waves on the water of a battle over land, in the file that `<Battle_Ground>` names: in `<Grounds>` for all maps, in a `<Ground>` for that one. Everyone sees the same waves, and your script can change them and the level of the water with `Ground.Set_Waves` and `Ground.Set_Water_Level`. They are for plain water, not for lava, ice or water that your mod draws with a shader of its own. Without the row water is flat.',
    rows: [
      [
        '<Waves Solid="Yes">',
        'With `Solid` craft and shots meet the waves as they are drawn, `Ground.Get_Height` counts them, and computer pilots stay above the highest. Without it they only look like waves, and everything meets flat water.'
      ],
      [
        '<Wave Height="14" Length="320" />',
        'In `<Waves>`: one row of waves, `Height` from trough to crest, up to 400, and `Length` from crest to crest, up to 6000. Up to four of them are added up, and a sea looks best with two or three of different length and direction. The water is drawn in squares of 40 units, 20 on a `Made` map, so a wave is never shorter than four of them, and looks round from about eight. Smaller ripples are in the picture of the water.'
      ],
      ['Direction="30"', 'In `<Wave>`: where it runs, in degrees, with 0 along x. 0 when left out.'],
      ['Speed="22"', 'In `<Wave>`: how fast it runs, in units a second. Long waves are faster than short ones when it is left out.'],
      [
        'Sharpness="0.5"',
        'In `<Wave>`: from 0 for a round swell to 1 for narrow crests with wide troughs between them. 0.3 when left out.'
      ],
      ['Foam="1"', 'In `<Waves>`: how white the crests are, from 0 to 2. 0 when left out.'],
      [
        'Calm_Depth="4"',
        'In `<Waves>`: where the water is no deeper than this it stays flat, such as in a pond beside a sea or along a beach. A lake as deep as the sea has waves too. 4 when left out.'
      ],
      ['Full_Depth="40"', 'In `<Waves>`: from this depth on waves are as high as they get. 40 when left out.'],
      [
        'Wind="0.5"',
        'In `<Waves>`: how much higher they are in a `<Weather>` with a `Wind` of 1, as a share of their height, from 0 to 4. Gusts do not change them. 0 when left out.'
      ]
    ]
  },
  {
    name: 'Water_Contact',
    intro:
      'What water does to craft that touch it in a battle over land. It goes in `<Grounds>` for all maps or in a `<Ground>` for that one, and can be there several times: the first row that fits a craft counts for it, those of the map first. People, computer pilots and players who join have the same. Without a row, and for craft no row fits, water stops them as the ground does and breaks those that are fast. A script can give a single craft its own with `Control.Set_Water_Contact`.',
    rows: [
      [
        '<Water_Contact Does="Float">',
        '`Crash` is as on the ground. `Bounce` throws a craft back up. `Slow` lets it fly on under water, but slower. `Stop` holds it where it came down, and `Float` lets it glide out: both then lie on the water, go up and down with waves, and take off when they point up. With `Nothing` they fly through it as through air.'
      ],
      [
        'Types="Shuttle, Transport"',
        'The craft the row is for: parts of names of types, or of categories such as `Bomber`. All of them when left out.'
      ],
      [
        'Deadly="0.5"',
        'The speed into the water at which a craft is lost, as a share of its top speed, and 0 for never. A flat way in counts less than a steep one. Without it that of the `<Ground>` counts, and for `Slow` and `Nothing` no speed is deadly.'
      ],
      ['Steep="35"', 'A craft that comes down steeper than this is lost, in degrees from the water. Not for `Crash`.'],
      [
        'Damage="0.1"',
        'The share of its hull and shield a craft loses each time it touches the water. Not for `Crash`, where the speed decides.'
      ],
      ['Damage_A_Second="0.02"', 'The same for every second it is in the water, such as in acid.'],
      [
        'Slows="1.2"',
        'How quickly it gets slower in the water, from 0 to 20: with 1 it keeps about a third of its speed after a second. For `Bounce` the share of its speed it loses at once.'
      ],
      ['Least="0.3"', 'The share of its top speed it always keeps in the water. For `Slow`, `Stop` and `Float`.'],
      ['Depth="1"', 'For `Stop` and `Float`: how deep its lowest point lies in the water, in units. Below 0 it lies that high over it.'],
      [
        'Push="4"',
        'For `Stop` and `Float`: how hard the water lifts it to where it lies. For `Bounce`: how hard it is thrown back, 0 for along the water and 1 for as steep as it came.'
      ],
      ['Tilt="1"', 'For `Stop` and `Float`: how far it leans with the waves, from 0 to 1.'],
      ['Drift="12"', 'For `Stop` and `Float`: how fast the slopes of waves carry it along, in units a second. 0 when left out.'],
      [
        'Shots="No"',
        'Shots and missiles fly through the water, down to its bed. It counts for all of them, so one row with it is enough. They end at the water when it is left out. Wrecks always end there.'
      ]
    ]
  },
  {
    name: 'Ground_Look',
    intro: 'How a battle in space over land looks and sounds. It goes in the file of `Data/XML/Grounds` that your mode names, beside the maps. Light, sky, weather, water, plants and animals are those of the map. Everything has a value of its own, so you only write what you want to change.',
    rows: [
      ['<Ground_Look Lands="Desert Volcanic">', 'Counts for these kinds of land only, with the same names as in `<Weather>`. What it does not say is as in the `<Ground_Look>` without `Lands`. A row in it, such as `<Plants>`, takes the place of the whole row there: what you leave out of it is as if the other were not there. Only the rows `<Low_Flight>` are put together. When several fit a land, the first in the file counts. For one map alone, put a `<Ground_Look>` into its `<Ground>`: that one comes first.'],
      ['Alone="Yes"', 'With `Lands` or in a `<Ground>`: nothing is taken over from the others, so that a map can do without a row they have.'],
      ['Haze="2500, 19000"', 'How far off the land begins to fade into the haze, and where it is gone. Fog of the weather brings the first nearer.'],
      ['Sun="1.3"', 'How strong the sun of the map is.'],
      ['Dimmest="0.56"', 'The least light in the shade, from 0 to 1, so that dark maps can be flown over.'],
      ['Water_Setting="Detailed_Water"', 'The name of a setting of your mode with `Scope="Personal"`. When a player turns it off, water mirrors less sharply, every other frame and without craft.'],
      [
        'Many_Props="Yes"',
        'For a land with very many props, such as a city of thousands of buildings: in WebGPU the solid ones that stand near each other go to the graphics card in one go, which saves the page much work in every frame. After a jump to a part of the map nobody has seen yet, the first frame there takes longer. The graphics card also gets more to draw, as props just outside the view are sent along with their neighbours. Without it each kind of prop is sent on its own. The picture is the same, but where two surfaces lie in exactly the same place the other one may be seen.'
      ],
      ['<Low_Flight Over Event Volume>', 'The sound a player hears when flying low and fast over `Dust`, `Snow` or `Water`: an event of `SFXEvents` that loops, and how loud it is at the most. `Dust` also counts for ground without a row.'],
      ['<Air Haze="1" Streaks="1">', 'Haze that hangs in the air and streams past a pilot, and thin streaks at high speed and in a boost. The numbers are how thick each is, from 0 to 4. Without the row there is neither. Haze that lies over the land in layers goes in it too, see `<Layer>` below: a row with layers has only those, unless it gives these numbers. So does one with `<Mist>`.'],
      ['<Land_Sky Clouds="1" Glow="1">', 'The sky of the map for eyes low over the land: its clouds get finer shapes and are lit from the side of the sun, and the sun stands where the light comes from. Their colours, how many there are and how fast they drift are those of the map. `Clouds` is how thick they are and `Glow` how strong the sun is, from 0 to 2. A sky that is one painted picture stays as it is, and weather with a `Sky` covers it. The clouds that craft fly through are `<Clouds>`.'],
      ['<Low_Dust>', 'Finer dust and spray under craft that fly low, in place of the plain kind: water in sheets of drops with thin mist, earth over grass, thrown up behind the engines, thin where it would hide your own craft, and a few bits that go past the cockpit. An example is `<Low_Dust />`.'],
      ['<Low_Dust Engines="Yes" />', 'The same by what the engines of a craft are: dust rises where each of them blows, more and higher for strong ones, with grains of the ground in it, bright by day and dark by night. The shade of a cloud does not darken it. Over water each craft leaves a wake as wide as its engines, with spray that is flung up and falls as drops. Water with `<Waves>` has this wake also without `Engines`. Where a script moves the level of water that had no `<Waves>`, a plain `<Low_Dust />` keeps its own wake.'],
      ['<Depths From="0" To="-600">', 'Another haze and shade further down, for a city with deep streets: warm above the roofs and cold below. Above the height `From` everything is as it was, and below `To` only the new colours are left. Leave out one of them to change only the other. Where the low ground is open to the horizon, take colours near those of the sky, or its edge stands out. An example is `<Depths From="0" To="-600" Haze="0.05 0.14 0.16" Shade="0.1 0.22 0.25" />`.'],
      ['Haze="0.05 0.14 0.16"', 'In `<Depths>`: the colour of the haze down there, as red, green and blue.'],
      [
        'Shade="0.1 0.22 0.25"',
        'In `<Depths>`: the light down there where the sun does not reach. The sun, lamps and shots shine as before.'
      ],
      [
        '<Ground_Detail Close="1" Contrast="1.2">',
        'The land is drawn for pilots who fly low: its pictures do not show how they repeat, lie on cliffs from the side instead of running down them, and stay sharp close by. `Close` is how strong the finest detail is, from 0 to 2. `Contrast` is how far light and shade differ, from 1, as on the map, to 2. The numbers are those you get without them. It costs more to draw. Without the row the land looks as in a land battle.'
      ],
      [
        '<Sharper_Pictures Most="1024">',
        'The pictures the land is painted with are larger, for pilots who see them from close by: up to `Most` dots across, which is 512, 1024 or 2048. Without the row it is 512. Smaller pictures are enlarged to 1024 with smooth lines, or to `Most` if that is less. A land with more than 24 pictures gets no larger ones than 1024, and neither does the relief of the pictures. Each step up takes four times the graphics memory: a map with 30 pictures needs about 80 MB at 1024. A player who has turned textures down gets less.'
      ],
      [
        '<Plants Fuller="1" Sway="1" Bend="1">',
        'Trees and bushes for pilots who fly past them: with fuller crowns, darker within and with light coming through the leaves. They and the grass move in the `Wind` of the weather, or in a light breeze without one. A tree with a shader of your mod stays as it is and can read the wind itself. `<Plants />` is enough. Without the row plants look as in a land battle and stand still.'
      ],
      [
        'Fuller="1"',
        'In `<Plants>`: how many leaves are added, from 0 to 2. They cost the most to draw; with 0 a plant keeps its own. Far off only its own are drawn.'
      ],
      ['Sway="1"', 'In `<Plants>`: how far the wind moves them, from 0 to 3.'],
      ['Bend="1"', 'In `<Plants>`: how far they bend away from craft that fly by low, from 0 to 2.'],
      [
        '<Cliffs Relief="1" Ledges="0.6" Ledge_High="24" Chips="0.8">',
        'Steep rock has relief: buttresses and gullies, crags and beds of harder stone, lit by the sun of the map and darker in the hollows. Only its light changes. Craft and shots meet the same ground as before. `<Cliffs />` is enough. Without the row a cliff is a smooth slope with a picture on it. It costs more to draw, but only where there is rock.'
      ],
      ['Relief="1"', 'In `<Cliffs>`: how deep the gullies and crags are, from 0 to 1.'],
      ['Ledges="0.6"', 'In `<Cliffs>`: how strong the beds stand out, from 0 to 1. With 0 the rock has none, as for lava or ice.'],
      ['Ledge_High="24"', 'In `<Cliffs>`: about how thick a bed is, from 4 to 400.'],
      ['Chips="0.8"', 'In `<Cliffs>`: how strong the smallest edges are, seen from close by, from 0 to 1.'],
      ['Pictures="rock cliff"', 'In `<Cliffs>`: words in the names of the pictures that are rock. Without it `rock`, `cliff`, `stone`, `mount`, `crater`, `lava` and `volc` count, and some short forms of them in the maps of the game.'],
      ['<Foot_Shade Strength="1">', 'The ground is darker at the foot of trees, rocks and buildings, so that they stand on the land and not above it. `Strength` is from 0 to 2. A ground that is not drawn (`Drawn="No"` on a `Made` map) cannot show it.'],
      ['<Shore Wet="1" Foam="1">', 'The ground is dark and wet along the water, and thin lines of foam run in over the shallows. `Wet` and `Foam` are how much of each, from 0 to 2. Lava, ice and water that your mod draws with a shader of its own have no foam, and only plain water makes the ground wet.'],
      ['<Craft_Light Shade="0.5" Least="0.3">', 'Craft are lit by the place they fly at: darker under a roof, between walls and in a wood. `Shade` is how much of that they take, from 0, lit as in the open everywhere, to 1, as dark as the ground there. `Least` is the share of the light of the sky that is always left with a `Shade` of 1. They are `0.5` and `0.3` when left out. Without the row craft are lit as in the open everywhere. With it they also lose, under the clouds of one of your `<Weathers>`, as much light as the ground does, unless `Shade` is 0.'],
      ['<Water_Weather Rain="1" Snow="1" Dust="1">', 'The weather changes plain water: rain makes rings on it, roughens it and dulls what it mirrors, snow makes it still and grey, and in a sandstorm or falling ash dust lies on it. The numbers are how strong each is, from 0 to 2. It comes and goes with the weather, that of the map or one of your `<Weathers>`, and a `Wind` makes the water rougher. `<Water_Weather />` is enough. It only changes what is drawn. Without the row water looks the same in all weather.'],
      ['<Shield Unit Color>', 'The shield over a place on the ground. `Unit` is the building whose shield it looks like, without it one of the same faction. `Color` is three numbers from 0 to 1 that are mixed into its own.']
    ]
  },
  {
    name: 'Layer',
    intro:
      'Haze that lies over the land at a height: over the roofs of a city and in its streets, or as a low mist on the ground. Each layer is a row in an `<Air>`, which can stand in three places: in a `<Ground_Look>`, in a `<Light>` for that time of day, and in a `<Weather>` for that weather. The weather comes before the time of day, and both before the look. They put all its layers in the place of the others, and an `<Air />` without any takes them away. There can be six at once. They cover the land, the craft, the water, the clouds and the sky behind them, together with the haze by distance and `<Depths>`. They only change what is drawn: nobody sees less far for it in the battle.',
    rows: [
      [
        'Kind="Ground"',
        'One that lies on the ground: as thick everywhere below its height, and thinner above it. When left out it is a flat one, thickest at its height and thinner above and below.'
      ],
      [
        'Height="-235"',
        'The height it lies at, in the units of the map. With `Kind="Ground"` it is that of the lowest ground of the map when left out.'
      ],
      ['Spread="95"', 'How far above its height it is only a third as thick, and for a flat one also below.'],
      [
        'Hides_At="1400"',
        'How thick it is: looking along where it is thickest, two thirds of what is this far off are hidden. So 5000 is thin and 800 is thick.'
      ],
      [
        'Color="0.43 0.48 0.52"',
        'Its colour, as red, green and blue. It does not follow the light of the map, so give each time of day its own.'
      ],
      ['Most="0.72"', 'The most it hides, from 0 to 1, however far off something is. 1 when left out.'],
      ['Sun="0.5"', 'How much light of the sun it takes on when you look toward the sun, from 0 to 1. 0 when left out.'],
      ['Patches="0.6"', 'How uneven it is, from 0 to 1: large patches are thicker and others thinner. 0 when left out.'],
      ['Drift="8"', 'How fast the patches drift, in units a second. They stand still when left out.'],
      ['Drift_To="90"', 'With `Drift`: where they go, in degrees with 0 along x. 0 when left out.']
    ]
  },
  {
    name: 'Mist',
    intro:
      'Flat wisps of mist in the hollows of the land, where the ground is lower than the land about it. It is a row in the `<Air>` of a `<Ground_Look>`, beside its `<Layer>` rows, and `<Mist />` alone is enough. They drift to and fro over their hollow and are only drawn.',
    rows: [
      ['Thick="0.35"', 'How thick a wisp is in the deepest hollows, from 0 to 1. 0.35 when left out.'],
      [
        'Color="0.75 0.8 0.85"',
        'Their colour, as red, green and blue from 0 to 1. It is not lit, so at night give them a dark one. When left out they are pale grey in the light of the time of day.'
      ],
      ['Around="380"', 'How far off the land is that the ground is compared with. 380 when left out; a larger number finds wide valleys.'],
      ['Deep="50"', 'How much lower the ground is where they are as thick as they get. 50 when left out.'],
      ['Size="250"', 'How large a wisp is: about its length from the middle to an end. 250 when left out.'],
      ['Drift="8"', 'How fast they drift, in units a second. 8 when left out, and with 0 they stand still.']
    ]
  },
  {
    name: 'Lamp',
    intro:
      'Lamps, glowing plants and fires that light the ground about them, the grass and low plants on it, and the air. Each `<Lamp>` is a row in a `<Ground_Look>` for lamps of one kind, and they stand still. A map can have hundreds: together they cost about as much as one. Their light does not reach walls, trees or craft, and it goes through what stands in its way. Plants take their light as they are put on the land, so they keep it when a script changes the daylight or a lamp is lost. In the shade plants take less of this light than the ground does, about half with the usual shadows. A ground that is not drawn (`Drawn="No"` on a `Made` map) has only the glow in the air, and so has a lamp on the land past the edge of the map.',
    rows: [
      [
        'Types="My_Mushroom My_Lantern"',
        'The types of the map that are such lamps, each where it stands. A wreck gives no light. When two rows name the same type, the first counts.'
      ],
      [
        '<Place>-2702, 1883, 64</Place>',
        'In a `<Lamp>`, with or without `Types`: a lamp at this place, in the units of the battle. The third number is its height. When left out it is as high over the ground as `Height` says.'
      ],
      ['Color="1 0.62 0.3"', 'The colour of its light, as red, green and blue from 0 to 1.'],
      ['Reach="200"', 'How far its light goes, up to 3,000 units. Small pools of light are finest on a map whose lamps are not far apart.'],
      ['Height="8"', 'How high the light is over the foot of the thing. 0 when left out.'],
      [
        'Bright="1"',
        'How bright it is on the ground and on plants, from 0 to 10. 1 when left out, about as light as a clear day close to it. Give a lamp on a deck or a bridge 0, or it lights the ground under it.'
      ],
      [
        'Air="0.5"',
        'How bright the glow in the air about it is, from 0 to 10. 0.5 when left out, and with 0 there is none. It is gone from 3,200 units away.'
      ],
      [
        'Group="Plants"',
        'Its group in `<Lamps Names="Plants">`. `Lamps="Plants:0.1"` in the `<Light>` of a time of day then makes it weaker by day. Without a group it is always as bright as it was made.'
      ]
    ]
  },
  {
    name: 'Clouds',
    intro:
      'Clouds over the land that craft fly past and through, with shadows on the ground. `<Clouds />` alone gives a good sky: how much of it they cover follows the kind of land, and no two battles have the same. In `<Grounds>` the row counts for all maps, in a `<Ground>` for that map, and in a `<Weather>` for that weather. A weather with a `Sky` has only those of its own row. Without a row there are no clouds.',
    rows: [
      [
        'Kind="Heaps"',
        '`Heaps` are single clouds with a flat foot and a round top, for fair weather. `Ceiling` is a low, torn cover for rain and snow. `Banks` lie on the ground and stand round the battle like a wall, for a sandstorm. `Heaps` when left out.'
      ],
      ['Cover="0.4"', 'How much of the sky they cover, from 0 to 1.'],
      [
        'Foot="260, 1260"',
        'How far above the highest ground the lowest and the highest cloud begin. The room below is free of them. One number gives all of them the same height. For `Banks` it counts from the lowest ground.'
      ],
      ['Top="2500"', 'How far up the tallest cloud reaches, counted from the same ground as `Foot`.'],
      ['Color="1 0.95 0.9"', 'Their colour as a share of the light of the map, so they are dark at night. White is `1 1 1`.'],
      [
        'Dark="0.72"',
        'How light their shaded side is, from 0 to 2: 0 is black and 1 as light as the haze of the map. 0.72 when left out, and 0.41 for `Ceiling` and `Banks`.'
      ],
      ['Softness="2"', 'How easy it is to see through them: 2 is twice as easy as usual. From 0.1 to 10, and 1 when left out.'],
      [
        'Shadow="0.42"',
        'How much of the sunlight their shadow takes, from 0 to 1. A ceiling and banks have no shadow of their own when it is left out.'
      ],
      ['Speed="18"', 'How fast they drift, in units a second.'],
      [
        'High="0.8"',
        'How much there is of the thin clouds far above, which no craft reaches: streaks and ripples over `Heaps`, a closed grey sheet over a `Ceiling`. 0 for none.'
      ],
      [
        'Lock_Time="2.5"',
        'How many times as long a lock takes when clouds hide the target completely, and in proportion when they hide a part of it. Computer pilots wait as much longer between their missiles. Without this and the next two, clouds are only to be seen.'
      ],
      [
        'Missile_Cone="0.4"',
        'The share of its cone that is left to a missile whose target is hidden completely. For the missiles of the rules `Missile_Cone` and `Torpedo_Cone`.'
      ],
      [
        'Missile_Looks="0.5"',
        'How many seconds pass between two looks of such a missile at its target. In between it flies for where the target was.'
      ]
    ]
  },
  {
    name: 'Type_Copies',
    intro: 'The file that `<Type_Copies>` names: types your mode copies under a new name, such as a Hero with the ship of another. They are there for the battles of the mode only, on the computers of all players. Your scripts use them by name like any other type. In a game that has no type to copy, or has one of that name, the copy is left out.',
    rows: [
      [
        '<Type_Copy Name="MY_ACES" Of="Rebel_X-Wing_Squadron">',
        'A copy. Inside, write the tags that differ, as in the XML of the game. A part with tags of its own, such as `Unit_Abilities_Data`, replaces that of the type.'
      ],
      ['Text', 'The name players read.'],
      ['Craft="4"', 'A squadron has at least so many craft. The last one is repeated.'],
      ['Lead="TIE_Defender"', 'The craft that flies first in a squadron.']
    ]
  },
  {
    name: 'Unit_Ability',
    intro: 'What a `<Unit_Ability>` in the XML of any type or type copy can have in addition. The original skips these.',
    rows: [
      ['Own_Name="Rapid Fire"', 'The name players read, in place of the usual one.'],
      ['Own_Text="..."', 'The same for its description.'],
      ['<Shield_Fill>', 'The share of the shields it brings back at once, from 0 to 1.'],
      ['<Shield_Refill_Per_Second>', 'The share it brings back in every second while it works.'],
      ['<Type>', '`MISSILE_CLUSTER` is a type of ability only this edition has: a handful of light missiles at the craft ahead, the nearest first. The rows below are for it.'],
      ['<Projectile>', 'The type of the missiles.'],
      ['<Missiles>, <Seconds_Between>', 'How many there are, and the time between two of them.'],
      ['<Effective_Radius>, <Cone>', 'How far it reaches, and how many degrees from its nose.'],
      ['<Most_Targets>, <Missiles_Each>', 'How many craft it goes for at most, and with how many missiles each.'],
      ['<Damage_To_Craft>', 'What each does to craft. The damage of the missile when left out.']
    ]
  },
  {
    name: 'Pilot_Abilities',
    intro:
      'The file that `<Pilot_Abilities>` names: abilities for craft flown by pilots, and which squadron has which. Only the leader of a squadron has them. The key for the ability of a Hero uses the first one that is ready. Times are in seconds, distances in units of the map, angles in degrees to each side and shares of 1. Computer pilots use them at a level of `<Computer_Pilots>`, and looks are drawn in a mode with `<Battle_Effects>`; `<Battle_Effects />` is enough. Your HUD reads them with `View.Get_Abilities` and `View.Get_Threat`.',
    rows: [
      ['Spare="Rapid_Fire"', 'The ability of a Hero in the list whose game gives it none that is in the file.'],
      ['Off="LUCKY_SHOT"', 'Kinds of abilities of the game nobody can use in the mode. Those of your file still work.'],
      ['<Ability Name="Grip">', 'An ability. The rows below are its attributes, then the tags in it.'],
      ['Like="Grip"', 'It starts from an earlier ability and holds only what differs. Its own `<Look>`, `<Sound>`, `<Use>` or `<Stop>` rows replace all of that kind.'],
      ['Type="POWER_TO_WEAPONS"', 'The kind of the game it stands for. A Hero whose game gives it this kind keeps its name, a shorter time and a longer recharge. Without it the ability is a kind of its own, called like its name.'],
      ['Named="FLARE"', 'It takes the place of another ability of the same `Type` for a craft whose game calls that by one of these words.'],
      ['Text, Info', 'The name players read, and what it does in a few words. The texts of the game when left out.'],
      ['Act="Boost"', 'What it does. `Boost`: something for the craft itself. `Hold`: weakens a target for as long as it is ahead. `Shot`: one heavy shot. `Volley`: the squadron fires together. `Missiles`: light missiles at the craft ahead. `Droids`: a missile whose droids cut the hull of its target. `Cloud`: a cloud behind the craft. `Blast`: a charge that hurts every enemy near it.'],
      ['Seconds, Recharge', 'How long it lasts, and until it can be used again. With `Droids`, `Seconds` is how long they cut.'],
      ['Exact="Yes"', 'It lasts for `Seconds` even when the game has a shorter time for it.'],
      ['Gun_Rate, Speed, Turn', '`Boost`: how many times as fast it fires, flies and turns.'],
      ['Shield_Fill, Shield_Refill', '`Boost`: the share of the shields that comes back at once, and in each second.'],
      ['No_Damage="Yes"', '`Boost`: no shot hurts it. A crash does.'],
      ['Fill_Boost="Yes"', '`Boost`: the afterburner of a person stays full.'],
      ['Hides="Yes", Seen_Within', '`Boost`: its enemies do not see it and cannot lock on to it until it fires. From so near they see it.'],
      ['Jam_Radius', '`Boost`: nothing can lock on to craft of its side this near.'],
      ['Range, Cone, Break_Range', 'How far off a target can be, how far off the nose, and with `Hold` how far off it is let go.'],
      ['Craft_Only="Yes"', 'It does not work on ships.'],
      ['Target_Speed, Target_Turn, Target_Damage, Shield_Drain', '`Hold`: factors for how fast the target flies and turns and what its shots do, and the shield points it loses each second.'],
      ['Aim_Seconds', '`Shot` and `Volley`: how long it aims before it fires.'],
      ['Projectile', 'What it fires: names of projectiles, the first the game has. One of a type copy can have a look of its own. The shot of the craft when left out.'],
      ['Damage, Damage_To_Craft', 'What each shot does to a ship and to a craft, whatever the armor. With `Blast`, `Damage` is where it goes off, and `Damage_To_Craft` is what craft take there (`Damage` when left out).'],
      ['Shot_Speed, Shot_Range', 'How many times as fast its shots fly, and how far.'],
      ['Helpers, Seconds_Between', '`Volley`: how many others of the squadron fire, and the time between two shots. The second counts for `Missiles` too.'],
      ['Missiles, Most_Targets, Missiles_Each', '`Missiles`: how many it fires, at how many craft at most, and how many at one craft at most.'],
      ['Flight_Seconds, Hull_Per_Second, Throw_Off_Seconds, Throw_Off_Speed', '`Droids`: how long the missile can take, what the droids do, and how long the target has to fly how many times as fast as its top speed to lose them.'],
      ['Every, Hang_Seconds, Size, Damage_Per_Second, Most_Damage', '`Cloud`: the time between two puffs, how long one hangs, how far it reaches, what it does to an enemy craft in it, and the most it does to one craft (0 for no limit).'],
      ['Fuse, Radius, Edge_Damage, Edge_Damage_To_Craft, Wave_Speed', '`Blast`: the time until it goes off, how far its ring runs, what it does at the edge (and to craft when `Edge_Damage_To_Craft` is given; `Edge_Damage` when left out), and how fast the ring is.'],
      ['<Sound At="Start" Event="MY_SOUND">', 'A sound. `At` is `Start`, `Fire`, `Hit`, `End` or `Block` (a shot that `No_Damage` keeps off). `Event` names sound events, and the first the game has plays.'],
      ['<Warning Text Way_Out Color Screen>', 'What the pilot who is hit reads, and how to get away. `Screen` is a word for your HUD, such as `Edges`.'],
      ['<Use>, <Stop>', 'When a computer pilot uses it, and when it ends it early. All a row asks for has to be so, and one row is enough.'],
      ['Enemy_Within, Enemy_Beyond, Aim_Within, Aim_Beyond', 'In `<Use>`: how far off its target is, and how many degrees off its nose. `Craft_Only` asks for a target that is a craft.'],
      ['Behind_Within, Craft_Ahead, Ahead_Within', 'In `<Use>`: an enemy craft so near behind it, or so many craft ahead of it within a distance.'],
      ['Shield_Below, Shield_Above, Is_Hurt, Is_Followed, Missile_Near', 'In `<Use>`: the share of its shields, that it is badly hurt, that an enemy is behind it, and that a missile comes for it.'],
      ['<Look Kind="Glow">', 'Something drawn while it works. `Glow`, `Ring` (rings that turn), `Edge` (a ball of light), `Shock` (rings that run out), `Ripple` (rings along the hull), `Sparks`, `Static`, `Waves` (rings as far as it jams or reaches), `Faults` (on the hull), `Trail`, `Flares`, `Bolts` and `Strands` (from the craft to its target), `Brackets` (a ring that closes on the target), `Swarm` (droids), `Cloud`, `Gather` (light drawn in before it goes off), `Wave` (the ring of a `Blast`), `Shake` (the view of pilots within `Size`) and `Hush` (the battle falls silent within `Size`). Four more draw what you make yourself, see below: `Model`, `Hull`, `Band` and `Beam`.'],
      ['On="User"', 'In `<Look>`: `User`, `Nose`, `Tail`, `Guns`, `Wings`, `Target`, `Targets`, `Helpers` or `Place` (of a `Blast`).'],
      ['During="On"', 'In `<Look>`: the parts it is drawn in. `Aim`, `Fly` (the missile of `Droids`), `On`, `Boom`, `Gone` (droids that are thrown off) and `End` (just after it is over). All but the last when left out.'],
      ['Seen_By="Own_Side"', 'In `<Look>`: `Own_Side`, `Enemy`, `Pilot` (who uses it), `Others` or `All`. When left out everyone sees it, unless the craft hides from them.'],
      ['Color, Second_Color', 'In `<Look>`: three numbers from 0 to 1.'],
      [
        'Model="My_Shield.alo"',
        'With `Kind="Model"`: a model from `Data/Art/Models`, as large as the craft for each unit of its own size. It can have any shader, a compiled one of your mod too.'
      ],
      [
        'Facing="Craft"',
        'With `Model`: `Craft` (its X ahead, Y to the left, Z up), `Hull` (the same, stretched to the length, width and height of the hull), `Eye` (its X to the viewer) or `Level` (its axes along those of the map, whichever way the craft turns). `Craft` when left out.'
      ],
      ['Size_To="4"', 'With `Model`: its size after `Seconds`, starting from `Size`. With `Band` and `Beam`: how wide the far end is.'],
      [
        'Shader="My_Skin.fx"',
        'With `Hull`, `Band` and `Beam`: a compiled shader of your mod, `Data/Art/Shaders/My_Skin.fxo`. `Hull` draws the hull of the craft once more with it, `Band` a ribbon that stays behind the spot for `Seconds`, and `Beam` a ribbon to the target. On a ribbon U goes across from 0 to 1 and V along it in units, and the vertex colour holds the age or the place along it (red), the place (green) and how much to show (alpha).'
      ],
      ['Texture="My_Noise.tga"', 'With `Shader`: a texture from `Data/Art/Textures`, which it reads as `Look_Texture`.'],
      ['Values="1 0.5"', 'Up to four numbers of your own for the shader, as `Look_Values`. These are a `float4`, as are `Look_Color` (with the strength), `Look_Second_Color` and `Look_Time`: its age in seconds, how much of `Seconds` is over from 0 to 1, a number from 0 to 1 that is another one each time the ability is used, and 1 once the ability is over. `float Look_Left` is how many seconds the ability has left. There is also, with `Hull`, `float4 Look_Part[3]`: rows that turn a point into the frame of the craft, X ahead, Y left and Z up, with 1 for its size.'],
      ['Size, Width, Count, Every, Seconds, Pace, Strength, Dark', 'In `<Look>`: how many times as large as the craft it is, how wide its lines are, how many there are, the time until it comes again (0 for once or always), how long it takes, how fast it moves, how bright it is, and how much light it takes from what is behind it. Left out: 1, 1, 3, 0, 0.6, 1, 1 and 0. The most is 5000, 500, 60, 60, 60, 50, 5 and 1.'],
      ['<Heroes Game="MARKER_A MARKER_B">', 'Squadrons that have abilities. With `Game` they count only in a game or mod with one of these types.'],
      ['<Hero Types="Red_Squadron" Abilities="Grip Rapid_Fire">', 'Squadrons or craft and what they have. The first row for a squadron counts. Without `Abilities` it has those of the file whose `Type` its game gives it.']
    ]
  },
  {
    name: 'Made_Sounds',
    intro: 'The file that `<Made_Sounds>` names: sounds without a recording. Each is a sound event while the battle of the mode lasts, for `<Pilot_Abilities>` and everything else that names one. Pitches are in cycles a second and times in seconds.',
    rows: [
      ['<Made_Sound Name="MY_SOUND" Seconds="1.2">', 'A sound and how long it is.'],
      ['Volume, Distance, Most', 'Its loudness in percent, how far off it is still at its loudest, and how many of it can play at once.'],
      ['<Tone Shape="Sine">', 'A part of it. The parts are added up. `Sine`, `Saw`, `Square` or `Hiss`.'],
      ['Pitch, Pitch_To, Glide', 'Its pitch, the pitch it glides to, and how long that takes: the whole sound when left out. For `Hiss` it is the highest pitch in it.'],
      ['Falling', 'It falls to `Pitch_To` quickly at first and then slower, the sooner the higher this is.'],
      ['Above, Above_To', 'For `Hiss`: the lowest pitch in it.'],
      ['Level, Start', 'How loud the part is, and when it starts.'],
      ['Rise, Fall, Fade', 'How long it takes to get loud, until it has fallen to a third, and to fade at the end of the sound.'],
      ['Swell, Grow', 'It is loudest in the middle, or at the end, the more so the higher this is.'],
      ['Repeat, Every, Pitch_Each', 'How often it is struck, the time between two, and what is added to the pitch each time.'],
      ['Waver, Waver_By', 'How often a second the pitch goes up and down, and how far.'],
      ['Tremble, Tremble_By', 'The same for its loudness, as a share.'],
      ['Gate, Gate_To', 'How often a second it is cut off, and the share that is left meanwhile.'],
      ['Jump', 'How often a second the pitch jumps to another one between `Pitch` and `Pitch_To`.']
    ]
  },
  {
    name: 'Computer_Pilots',
    intro: 'The file that `<Computer_Pilots>` names: levels of computer pilots who turn onto their target, dodge, break off after a pass, help each other and fall back when badly hurt. Your script gives each side a level with `Control.Set_Pilots`. Times are in seconds, distances in units of the map and shares and chances are of 1. A value that is left out is an average one.',
    rows: [
      ['<Level Name="Hard" Like="Normal">', 'A level. With `Like` it starts from an earlier one and holds only what differs.'],
      ['<Reaction>', 'How long an enemy can be behind it before it notices.'],
      ['<Turn>', 'The share of its turn rate it uses in a fight.'],
      ['<Aim_Delay>, <Telegraph>', 'The time between two looks at where its target will be, and how long it aims before it fires.'],
      ['<Sights>', 'It fires at what is within this many degrees of its nose.'],
      ['<Fire_Delay>, <Shot_Spread>', 'Factors for the pause between its shots and for how wide they go at a person.'],
      ['<Evade_Pause>, <Jink_Time>', 'The time between two evasions, and between the turns within one. With a `Jink_Time` of 0 it makes a single turn.'],
      ['<Brake>, <Surge>', 'The shares of its speed it brakes to and speeds up to. Above 0.75 it never brakes to let a pursuer fly past.'],
      ['<Break_Away>', 'A factor for how long it flies on after a pass.'],
      ['<Break_Curve>', 'How fast it goes on turning after a pass, in radians a second. 0, or left out: it flies straight on.'],
      [
        '<Run_Weave>, <Run_Turn_Time>',
        'While it runs from a pursuer: a factor for how far it swings to either side, and about how many seconds lie between two swings.'
      ],
      ['<Corkscrew>', 'How many units wide it winds round its course while it jinks or flies from a missile. 0, or left out: it does not.'],
      ['<Judgement>, <Adapt_Time>', 'How much it picks an evasion that suits both craft, and how soon it tries another when one fails.'],
      ['<Missile_Sight>, <Missile_Dodge>', 'How far off it sees a missile, and the chance that it breaks away.'],
      ['<Missile_Dodge_Turn>', 'The share of its turn rate it uses to break away from a missile. 1.2 when left out.'],
      ['<Ability_Chance>', 'How often it takes a chance to use an ability of `<Pilot_Abilities>`. It looks twice a second.'],
      ['<Missile_Chance>, <Bomber_Missile_Chance>, <Wingman_Missile_Chance>', 'The chance that a pilot fires a missile or torpedo at a craft it has lined up: in a fighter, in a bomber, and as the wingman of a person. Against ships they always fire. 1 when left out.'],
      ['<Missile_Pause>, <Bomber_Missile_Pause>', 'How many times longer than its craft has to a pilot waits until the next missile, and how much longer still a bomber does that fired at a craft.'],
      ['<Missile_Pause_Random>', 'Up to this many seconds more until the next missile, drawn anew for each one.'],
      ['<Gun_Rest>', 'Its guns run hot like those of a person, where your script sets the rule `Gun_Heat`. From this share of the heat on it lets them cool. At 1 it fires until they overheat. 0, or left out: its guns stay cool.'],
      ['<Missile_First>', 'Seconds until the first missile. Pilots who came together fire theirs one after the other.'],
      ['<Missiles_On_Craft>, <Missiles_On_Person>', 'The most missiles of one side that are after the same craft of a computer pilot, or of a person, at once. 0 for any number.'],
      ['<Missile_Gap_On_Craft>, <Missile_Gap_On_Person>', 'The seconds between two missiles at the same craft of a computer pilot, or of a person.'],
      ['<Missile_Least>, <Torpedo_Least>', 'No missile is fired at anything nearer than this, and no torpedo at a craft nearer than this.'],
      ['<Help_Reaction>', 'How long until it turns on whoever attacks its wingman.'],
      ['<Help_Any_Friend>', 'The chance, from 0 to 1, that it goes after an enemy who hunts any friend, also one that is not its wingman, while nobody is after that enemy. It is 0 when left out.'],
      ['<Finish_Target>', 'Before it helps a friend it stays with an enemy it has just gone after, or has right before its guns, for up to this long. An example is `5`. It is 0 when left out, and it turns away at once.'],
      ['<Teamwork>, <Drag>', 'The chances that it comes at a shared target from the side, and that it leads a pursuer past the guns of a friend.'],
      ['<Hunt_Strays>', 'How much it prefers enemies who are alone or damaged.'],
      ['<Retreat_Odds>', 'Badly hurt, it falls back when it is outnumbered this many times.'],
      ['<Boost>', 'The chance that it boosts when that helps.'],
      ['<Most_On_Craft>', 'How many go after one craft at once, whoever flies it. For a person the lower of this and the next two counts. Whoever defends its wingman comes on top. A low number also means fewer kills. There is no limit when it is left out.'],
      ['<Most_On_Person>, <Most_On_Person_With_Friends>', 'How many go after one person at once, without and with other people on the side of that person.'],
      ['<Person_Speed>, <Person_Turn>, <Person_Break_Away>', 'Its speed, turning and `Break_Away` against a person, as shares of the usual ones.'],
      ['<Person_Hit_Speed>', 'Its speed against a person just after it was hit, in place of `Person_Speed`.'],
      ['<Person_Craft_Speed>', 'Against a person it never flies faster than this share of the top speed of that person\'s craft. 0, or left out: that does not matter.'],
      ['<Person_Boost>', 'The chance that it boosts against a person, in place of `Boost`.'],
      ['<Craft_Aim_Error>', 'How far its shots at the craft of another computer pilot go ahead of or behind it at most, twice this share of the way that craft moves until they arrive. 0, or left out: they are aimed right.'],
      ['<Missile_Reach>', 'It fires missiles at ships and craft from this far off, when that is more than its launcher reaches. They then fly far enough as well.'],
      ['<Run_Break>', 'How many seconds a bomber sent at a ship flies on past it before it comes back for another run. It goes in fast and fires all the way. 0, or left out: it flies as its squadron does.'],
      ['<Run_Swing>', 'How far such a bomber swings to either side on its way in while an enemy is behind it. Needs `Run_Break`.'],
      ['<Person_Lead>', 'How much of the motion of a person its shots are aimed ahead by, from 0 to 1. Below 1 (when left out) they fall behind a person who keeps moving.'],
      ['<Chase_Gap>, <Chase_Turn>, <Chase_Time>', 'How it lets a person chase it: how far ahead it stays, how hard it turns meanwhile, and for how long.'],
      ['<Ground_Room>, <Cover>', 'In a battle over land. Craft keep clear of the ground, and only go low after an enemy that does or to get away from one. `Ground_Room` is how near they then come to the ground and to what stands on it, and `Cover` the chance, from 0 to 1, that a pilot who is chased down there looks for something to hide behind. It is 0 when left out.'],
      ['<Ways>', 'The chance, from 0 to 1, that a pilot takes a way of the land when one helps. It is 0.5 when left out. See Ways.'],
      [
        '<Foresight>',
        'For land with much standing on it, such as a city. The pilot looks so many seconds ahead along the way its craft will really fly, and takes the smallest detour round, between, under or over what is there. `1` does well for most, and `0.6` is less careful. A map with Ways should have it. It takes more time the more stands close by: try a battle on your fullest map. At 0, or when left out, it goes along a wall it meets.'
      ],
      [
        '<Chase_Blindness>',
        'How much later, up to 1.5 seconds, it sees a wall while it is low and close behind an enemy. Whoever is chased can then make it crash by flying close round things. An example is `0.8`. It is 0 when left out.'
      ],
      [
        '<Course_Line>, <Course_Pace>, <Course_Error>',
        'How it flies a course of your script (`Control.Set_Course`). `Course_Line` is how far it goes to the inside of the bends, from 0 to 1 (0.6 when left out). `Course_Pace` is how much of its turning it plans the bends with, from 0.2 to 1.4 (0.8): less is careful, and with more than 1 it is too fast and flies wide. `Course_Error` is how far it can be off at a point, as a share of the room there, up to 3 (0). Above 1 it misses some points and has to come round again.'
      ]
    ]
  },
  {
    name: 'Flight_Keys',
    intro: 'In a mode with `<Direct_Control>` in space: the keys and controller buttons for flying a craft, in the groups the list of controls shows. See Keys of your own.',
    rows: [
      [
        'Change_As="My Mod"',
        'On `<Flight_Keys>`: players can then give its actions other keys, on a page of this name in the keyboard settings. Buttons of a controller (`Pad_`) stay as they are. Modes with the same name share what a player chose.'
      ],
      ['<Group Name="...">', 'A column of the list of controls.'],
      ['Headset="Yes"', 'On a `<Group>`: its lines without a `Code` are for VR controllers. The list shows a player with VR controllers only these and the keys with a `VR_` code, and everyone else the others.'],
      ['<Key Code="..." Action="...">', 'What a key or button does. Several codes with one action all do it; with as many actions each code gets its own. Leave `Code` out for a line that only tells players something, such as what the mouse does.'],
      ['Hold="0.6"', 'With the actions `Own_1` to `Own_4`, whose work your battle script does in `On_Flight_Key`: how many seconds the key is held until it counts, up to 5. Without it, it counts at once.'],
      ['Label', 'What the list shows as the key. Without it the names of the keys.'],
      ['Text', 'What the list says about it. Without it the usual words.']
    ]
  },
  {
    name: 'Headset',
    intro: 'In a mode with `<Direct_Control>` in space: how it is seen in a VR headset. Players turn VR on themselves in the Tweaks menu. See Your mode in a VR headset.',
    rows: [
      ['HUD="Yes"', 'Your `<Flight_HUD>` is drawn in the headset, ahead of the craft. Without it the pilot sees the few marks the game draws for VR.'],
      ['HUD_Width="80"', 'How wide the HUD is, in degrees from 40 to 110. It is 80 when left out.'],
      ['HUD_Distance="60"', 'How far away the HUD seems to be, in metres from 1 to 200. It is 60 when left out. Marks lie on what they mark at any distance.'],
      ['Start_View="Behind"', 'The pilot begins behind the craft. Otherwise a pilot in a headset begins in the cockpit, when the craft has one.'],
      ['Screen_Width="2.2"', 'How wide the panel with your deploy screen, scoreboard and scenes is, in metres from 0.8 to 5. It is 2.2 when left out.'],
      ['Screen_Distance="1.7"', 'How far that panel is from the player, in metres from 0.6 to 5. It is 1.7 when left out.']
    ]
  },
  {
    name: 'Pilot_Views',
    intro:
      'In a mode with `<Direct_Control>` in space and `<Flight_Keys>`: more cameras for the craft a pilot flies. The pilot holds the key you give the action `Pick_View` and presses the key of a view; the key of `Change_View` goes back. The craft flies and aims as before. Distances are times the size of the craft, up to 40. Every pilot has them in multiplayer too, each for themselves.',
    rows: [
      [
        '<View Key="..." Name="...">',
        'A view, up to 20. `Key` is the code of its key as in `<Flight_Keys>`, such as `Digit4` or `KeyV`, and `Name` is what `Camera` in `View.Get_State()` says.'
      ],
      ['Show="Cockpit"', 'One of the usual views in place of a camera of its own: `Cockpit` or `Behind`.'],
      [
        'At="-0.9 0 -0.3"',
        'Where the camera is: how far ahead of the craft, to its left and above it. `0 0 0`, the middle of the craft, when left out. It rides on the craft unless the view has `Round` or `Wait`. Of `Show`, `Round` and `Wait` the first in this order counts.'
      ],
      ['Look="Craft"', 'A camera on the craft looks at the craft. Without it, it looks ahead with it.'],
      ['Tilt="8"', 'How many degrees a camera that looks ahead is tipped up, or down below 0. 89 at most either way.'],
      ['Top="Nose"', 'For a camera above or below that looks at the craft: the nose of the craft points to the top of the picture.'],
      [
        'Round="40"',
        'The camera goes slowly round the craft, level, once in so many seconds, from 4 to 600, as far away and as high as `At` is.'
      ],
      [
        'Wait="6"',
        'The camera stands still at `At` ahead of the craft while it flies past, by turns to its left and right. Then it waits again farther on, after so many seconds at the latest, from 1 to 60.'
      ],
      ['Lens="68"', 'How wide it sees, in degrees from 15 to 110. 68 when left out.']
    ]
  },
  {
    name: 'Cockpits',
    intro: 'The cockpits of a mode with `<Direct_Control>`, in a file in `Data/XML/Cockpits`. Players then switch between the view from behind and the cockpit while they fly. For each craft the game first looks for its name in `<Units>`, then in `<Name_Has>`, then at `<Flown_As>`, and takes the default when nothing fits.',
    rows: [
      ['<Eye Ahead="0.28" Up="0.12">', 'Where the eye of the pilot is, in sizes of the craft from its middle.'],
      ['<Cockpit Name="Interceptor">', 'One cockpit, and the name a script knows it by.'],
      [
        '<Model>',
        'Its `.alo` file from `Data/Art/Models`. The eye is at 0, 0, 0 and looks along X, with Y to the left and Z up. Keep every part at least 0.12 from the eye. Light is not added, so paint it into the textures and vertex colours, or set `<Lit>`.'
      ],
      [
        '<Lit>',
        '`Yes` to draw the model with its own shaders in the light of the battle, as the craft outside: the sun moves over it as the craft turns. A compiled shader of your mod works too. Live screens keep their own light. A see-through surface, such as a window, does not hide the marks outside.'
      ],
      [
        '<Light Script="Cockpits/Lights" Rate="30">',
        'A script that turns lamps on and off, and how often it runs in a second, up to 60. See `For the lights of a cockpit`.'
      ],
      ['<Units>', 'The types flown from it, by name.'],
      ['<Name_Has>', 'Words to look for in the name of a type. `*` stands for more letters and `+` for a second word: `TIE+*BOMBER*`.'],
      ['<Flown_As Faction="Empire" Category="Bomber" Hero="Yes">', 'Craft of a faction, of a category, heroes, or all of these at once.'],
      ['<Default>', '`Yes` for the cockpit of every other craft.'],
      ['<Screen Mesh="SCREEN_1">', 'A mesh of the model with a live picture on it.'],
      ['Script="Cockpits/Radar"', 'The script that draws the picture, from `Data/Scripts` and without `.lua`. See `On the screens of a cockpit`.'],
      ['Width="256", Height="256", Rate="10"', 'The size of the picture in points, and how often it is drawn in a second, up to 30.'],
      [
        '<Moving_Part Bone="STICK" By="Pitch">',
        'A part that moves while the craft is flown: the meshes on this bone of the model, with their points measured from it. `By` is what it follows: `Pitch` (1 is nose up), `Yaw` and `Roll` (1 is right), all three from -1 to 1; `Throttle` and `Boost` from 0 to 1; `S_Foils`, 1 when open; `Bank`, how far the craft lies over, for a ball that stays level. Without a VR headset the small turns of a mouse show larger on `Pitch`, `Yaw` and `Roll`. A bone can have several, one for each axis.'
      ],
      ['Axis="Y"', 'The axis of the bone it turns about or slides along: `X`, `Y` or `Z`.'],
      [
        'Turn="-12 12", Slide="0 0.05"',
        'Where it goes, from the lowest value to the highest: in degrees, or in the units of the model. One number alone starts from 0.'
      ],
      ['Speed="12"', 'How fast it follows. Higher is quicker.'],
      [
        '<Piece Name="STICK" Box="0.35 -0.05 -0.53 0.46 0.05 -0.2">',
        'Cuts a part out of a model that has no bone for it. `Box` has two opposite corners, in the units of the model from the eye: ahead, left and up. Every shape that lies wholly inside goes on a new bone with this name, for `<Moving_Part>` and `<Control>`.'
      ],
      ['Pivot="0.41 0 -0.5"', 'Where the bone of the piece is, which the part turns about. The middle of the box when left out.'],
      [
        'From="My_Cockpit.alo", At="0.2 0 0", Texture="My_Metal.dds"',
        'For a cockpit without such a part: `From` takes the piece out of another model, with `Box` and `Pivot` as they are there. `At` moves it ahead, left and up from that place, and `Texture` draws it with another picture, such as one of this cockpit. Several `<Piece>` lines with the same name make one part.'
      ],
      [
        '<Control Bone="STICK" Use="Stick">',
        'A part that hands can use in a VR headset. `Use` is `Stick` or `Throttle`, which a closed grip takes hold of, or `Button`, which a finger presses.'
      ],
      ['Action="Power_Shields"', 'What a button does: an action of `<Flight_Keys>`. It lasts until the finger leaves the button, and needs no key of its own.'],
      ['Reach="0.08", Travel="0.1", Depth="0.006"', 'In the units of the model: how near a hand takes hold of it, how far a throttle goes from nothing to full, and how deep a button goes in.'],
      ['Label="SHIELDS", Label_At="0 0.06 0", Label_Size="0.012"', 'A word on a plate beside it, only seen in a headset: how far from the middle of the part it stands, and its height.'],
      [
        '<Every_Cockpit>',
        'Beside the cockpits: `<Piece>`, `<Moving_Part>` and `<Control>` lines that all of them have. A cockpit that has nothing in the box goes without the part. Its own line for the same name comes before these.'
      ]
    ]
  },
  {
    name: 'Tweaks_Page',
    intro: 'A category in the Tweaks menu. It holds `<Group>` boxes with settings, then notes.',
    rows: [
      ['Name="Rules"', 'The name in the list of categories.'],
      ['Section="My mod"', 'A heading above the page in that list. Pages with the same section stand together.'],
      ['Pause_Menu="Yes"', 'In a battle with this mode the pause menu has a button with the name of the page that opens it. Of several such pages the first one gets it.'],
      ['Shared="Pilots"', 'Pages with the same word here, in several modes of your mod, are one page with one set of values. Write the same page in each mode.'],
      ['<Group Name="...">', 'A titled box with `<Setting>` rows.'],
      ['<Note>', 'A line of explanation under the boxes.']
    ]
  },
  {
    name: 'Setting',
    intro: 'One row of a Tweaks page. The script reads its value with `Battle.Get_Setting`, or `Galaxy.Get_Setting` on the galaxy map.',
    rows: [
      ['Name="Target"', 'The name the script uses.'],
      ['Label="Seconds to hold"', 'The text of the row.'],
      ['Type="Slider"', '`Slider` for a number, `Toggle` for on and off, `Choice` for one of several words, or `Info` for a line that only tells something.'],
      ['Choices="Full, Half, None"', 'The words of a `Choice`. The script reads the number of the one that is picked, from 1.'],
      ['Text="None"', 'What an `Info` line says. A script changes it with `HUD.Set_Value` and the name of the row. The menu shows it as it was when it opened.'],
      ['Default="120"', 'The value until the player changes it. `Yes` or `No` for a toggle, and for a `Choice` the word or its number.'],
      ['Min, Max, Step', 'The range of a slider and the size of one step. 0, 100 and 1 when left out.'],
      ['Steps="50 500:10 2000:50"', 'Steps that grow: from 50 by tens to 500, then by fifties to 2000. Use it in place of `Min`, `Max` and `Step`.'],
      ['Format="Percent"', 'How the value is written: `Percent`, `Percent_Multiplier` (150 as 1.50x), `Tenths` (15 as 1.5), `Tenths_Multiplier` (15 as 1.5x) or `Seconds`.'],
      ['Zero_Text="Off"', 'A word shown in place of 0.'],
      [
        'Random="1 2 3"',
        'While the setting is 0, or a `Choice` is on its first word, each battle gets one of these values by chance, and the script reads that one. For a `Choice` leave out 1, the word itself.'
      ],
      ['Max_Text="Unlimited"', 'A word shown in place of the highest value.'],
      ['Tip="..."', 'What the player reads while the mouse rests on the row.'],
      ['Extra_Width="36"', 'More room for a long value, in pixels.'],
      ['Scope="Personal"', 'A setting of the player only, such as a camera distance. It is not part of the rules of the battle. The scripts of a page (`View.Get_Setting`, `Deploy_Screen.Get_Setting`) read it as it is now, and `Battle.Get_Setting(name, player, person)` reads that of one player, or of one person who plays that side.'],
      ['Game_Setting="..."', 'Ties the row to a setting this edition already has. The row may go further than the one of the game. The shipped mods use it for settings that are older than they are. A new mod does not need it.']
    ]
  },
  {
    name: 'Own_Menu',
    intro: 'The entry under Single Player opens a screen to pick the battlefield. The battle starts without bases or units.',
    rows: [
      ['Team_Slots="6"', 'How many teams the battle can hold, up to 8.'],
      ['Start_Teams="2"', 'How many of them take part at the start.'],
      ['Credits="10000"', 'What each team starts with.'],
      ['<Line>', 'A line of explanation on the setup screen.']
    ]
  },
  {
    name: 'Force_Limits',
    intro: 'Holds one `<Limit>` for each kind of unit. On land the limit is for each player, in space for each team. The script can change it with `Reinforcements.Set_Limit`.',
    rows: [
      ['<Limit Kind="Soldier">', 'The kind: `Soldier` or `Vehicle` on land, `Fighter`, `Frigate` or `Capital` in space.'],
      ['Amount="50"', 'The number of units.'],
      ['Setting="Soldiers"', 'Takes the number from a setting of the mode in place of `Amount`.'],
      ['Unlimited_At="31"', 'From this number on there is no limit.']
    ]
  }
];

// ---- what the game calls --------------------------------------------------------------------------------------------

export const CALLBACKS = [
  {
    title: 'In a battle',
    rows: [
      ['Definitions()', 'Called first. Set `ServiceRate` here: the seconds between two calls of `On_Update` (0.1 when you leave it out). Also give your own values their start.'],
      ['On_Battle_Start()', 'The battle begins.'],
      ['On_Update(elapsed)', 'Called again and again while the battle runs. `elapsed` is the time in seconds since the last call.'],
      ['On_Unit_Killed(unit, killer, by, person)', 'A unit was lost. A squadron counts when its last fighter falls. `killer` is a player, or nil. In a battle with `<Direct_Control>`, `by` is the craft or ship that hit it last, or nil, and `person` the number of the one who flew it, or nil.'],
      ['On_Craft_Killed(craft, killer, size, by, person)', 'In space: a single fighter or bomber was lost. `size` is how many craft its squadron has when it is whole. In a battle with `<Direct_Control>`, `by` is the craft or ship that hit it last, or nil, and `person` the number of the one who flew it, or nil for a computer pilot. A crash counts for whoever was chasing the craft, if anyone was.'],
      ['On_Hardpoint_Destroyed(ship, by)', 'In a space battle with `<Direct_Control>`: a hardpoint of a ship was destroyed by the other side. `by` is the craft or ship that hit it last.'],
      ['On_Unit_Built(unit, player)', 'A player finished building a unit.'],
      ['On_Ship_Left_Behind(ship)', 'A ship you hold with `Ships.Restrict` stayed while its fleet retreated. Return true when you dealt with it, for example with `Ships.Capture`. Otherwise it gets away.'],
      ['On_Battle_Loaded()', 'A saved battle was loaded. Your values and HUD are back. Show your screens again here.'],
      [
        'On_Flight_Key(player, name, person)',
        'With `<Flight_Keys>`: a pilot used a key with one of the actions `Own_1` to `Own_4`, and `name` is that action. `person` is 0 for the one whose computer runs the battle, and otherwise the number of the player who joined.'
      ],
      [
        'On_Quit()',
        'The player picked Quit in the menu and confirmed it. Return true to stay for now, for example to show how it went first. Quitting again within 20 seconds always leaves. Not in a battle in space with `<Battle_Thread>`.'
      ],
      [
        'On_Course_Flown(unit)',
        'Computer pilots came to the end of a course you gave them with `Control.Set_Course`. `unit` is their craft or squadron, and a squadron is told once, when its first craft is there.'
      ],
      [
        'On_Water_Touched(unit, person, speed, position)',
        'A craft touched the water in a battle over land. `person` is who flies it, as in `On_Flight_Key`, or nil for a computer pilot, and `speed` is how fast it came. It is told once until the craft has left the water for half a second, also when the craft is lost by it. To see whether one has landed, ask `Ground.Is_On_Water` a little later.'
      ],
      ['On_Water_Left(unit, person)', 'It is clear of the water again. Not told for a craft that is lost.'],
      [
        'On_Gate_Passed(name, craft, person, time, forward)',
        'A craft or ship came through a gate of `Gates.Set`. `person` is who flies it, as in `On_Flight_Key`, or nil for a computer pilot. `time` is the moment in seconds of the battle, more exact than a step of it: compare it with others, or with `Battle.Get_Time()`. `forward` is true when the craft flew the way the gate faces, or into a ball. Of a squadron only the leader counts.'
      ],
      ['On_Battle_End()', 'The battle is over.']
    ]
  },
  {
    title: 'On the galaxy map',
    rows: [
      ['Definitions()', 'Called first, as in a battle. `ServiceRate` is 1 when you leave it out.'],
      ['On_Galaxy_Start()', 'A conquest begins, or your mod is new to a saved one.'],
      ['On_Galaxy_Loaded()', 'The map is back: a saved conquest was loaded, or a battle is over. Your values and HUD are back. Show your screens again here.'],
      ['On_Update(elapsed)', 'Called again and again while time runs on the map. `elapsed` is the time in seconds since the last call.'],
      ['On_New_Cycle(cycle)', 'A new cycle began, and everyone has been paid their income.'],
      ['On_Planet_Captured(planet, player, former)', 'A planet has a new owner. `former` is the player that had it.'],
      ['On_Battle_Decided(planet, winner, loser, front, ships)', 'A battle was fought or resolved. `front` is "Space" or "Land". `ships` lists the ships and squadrons of a space battle, each a table with `Type`, `Owner` and `Lost`. It is nil for a battle on land and for a story mission.'],
      ['On_Computer_Order(player, type, planet)', 'A computer player is about to build `type`. Return a type you made from it to have that one built, such as the player\'s own version of a ship. Without an answer, or when it cannot be built there, `type` is built. Only answer here and leave the map as it is.'],
      ['On_Battle_Preparing(planet, attacker, defender)', 'A space battle of a single-player conquest is about to begin. With `Deployment` you can place the ships and choose who begins. The battle starts when this function returns, unless you hold it. Not called for Battlefront battles and story missions.'],
      ['On_Refit_Finished(done, type, player, planet, unit)', 'A refit your script ordered is over. `done` is false when the ship had left; its price is then paid back and there is no `unit`.'],
      ['On_Ship_Promoted(unit, rank, number)', 'A ship rose in rank, with `<Ship_Ranks>`. `rank` is the name and `number` counts from 1.'],
      ['On_Fleet_Arrived(planet, player, units)', 'A fleet reached a planet. `units` is a list.'],
      ['On_Unit_Built(what, player, planet)', 'A planet finished building something. `what` is a unit or building. For an upgrade or a base level it is a type.'],
      ['On_Unit_Killed(unit, killer, planet)', 'A unit was lost. `killer` is a player, or nil.']
    ]
  },
  {
    title: 'In a description script',
    rows: [
      ['On_Describe_Type(type, tech)', 'The card of a type is about to open. Return a list of lines to show in place of its description, or nil to keep it. `tech` is the tech level of the player who reads it. The name, class, cost, abilities and the good and weak against icons stay.'],
      ['On_Add_To_Description(type, tech)', 'The card of a type is about to open. Return a list of lines to show below its description, or nil for none. The description itself stays, and when several mods add lines, all of them are shown.'],
      ['On_Describe_Units(units)', 'The mouse is on a unit in the overview of a planet. Return a list of lines to show above its description. `units` has that unit first and then the others of its type in the same fleet or on the same planet. Each has `Type`, `Name` (nil without one), `Hull` (0 to 1) and `Lost_Hardpoints`. With `<Ship_Ranks>` a ship also has `Experience`, `Rank` (0 is the first), `Rank_Name` and `Next_Rank`, the experience it needs for the next one. Asked again while the mouse stays there, so the lines follow what happens.']
    ]
  },
  {
    title: 'On the screens of a cockpit',
    rows: [
      ['Draw_Screen(Pen)', 'Draw the picture of this screen now. The script runs on the computer of the pilot and has `Flight` and `Pen`, and nothing it can change the battle with. After an error it is not called again.']
    ]
  },
  {
    title: 'For the lights of a cockpit',
    rows: [
      [
        'Set_Light(Light)',
        'Set the lamps to the state the craft is in now. The script runs on the computer of the pilot and has `Flight` and `Light`, and nothing it can change the battle with. After an error it is not called again.'
      ]
    ]
  },
  {
    title: 'On a HUD of your own',
    rows: [
      ['Draw_HUD(Pen)', 'Draw what moves with the view now: the reticle and the marks. Runs every frame, so keep it short.'],
      ['Draw_Scene(Pen)', 'Draw over the opening, a scene (`HUD.Show_Scene`) or the end of the battle. `View.Get_Scene` tells which. Without this function a scene has black bars and its title.'],
      ['Draw_Arrival(Pen)', 'Draw over the ride through hyperspace, when the rule `Ride_Arrival` is on. `View.Get_Arrival` tells how far it is.'],
      ['Draw_Headset(Pen)', 'Draw the HUD of a player in a VR headset, in place of `Draw_HUD` and `Draw_Panels`. Runs every frame. Without this function those two are drawn there too. Only with `<Headset HUD="Yes" />`.'],
      ['Draw_Panels(Pen)', 'Draw the panels now. Runs 20 times a second onto a picture of its own that starts empty. All of them run on the computer of the pilot and have `Flight`, `View` and `Pen`, and nothing they can change the battle with. After an error the HUD of the game is back.']
    ]
  },
  {
    title: 'With Deploy_Screen',
    rows: [
      ['On_Deploy_Choice(player, name, value)', 'In your battle script: a player chose something on the screen, which sent it with `Deploy_Screen.Tell`. Only for players on the computer that runs the battle, so for the host in multiplayer. Not in a battle in space with `<Battle_Thread>`.'],
      ['Draw_Deploy(Pen)', 'Draw the whole window, which starts empty. Runs up to 20 times a second while the screen is up, and right after the player did something.'],
      ['On_Press(name)', 'The player clicked or tapped a place you marked with `Pen.Mark_Area`.'],
      ['On_Key(code)', 'A key or a button of the controller, by the names Keys of your own uses. The left stick counts as `Pad_Up`, `Pad_Down`, `Pad_Left` and `Pad_Right`. Return true when you used it, or the game does what it always does with the key.'],
      ['On_Wheel(steps)', 'The mouse wheel turned: 1 is down and -1 is up. All of these run on the computer of the player and have `Deploy_Screen` and nothing else of the battle. After an error the deploy screen of the game is back.']
    ]
  },
  {
    title: 'With Setup_Screen',
    rows: [
      [
        'Draw_Setup(Pen)',
        'Draw the whole window, which starts empty. Runs up to 20 times a second. `On_Press`, `On_Key` and `On_Wheel` work as on a deploy screen. Escape and the button B leave the screen when you did not use them. After an error the screen of the game is back.'
      ]
    ]
  },
  {
    title: 'With Score_Screen',
    rows: [
      ['Draw_Result(Pen)', 'Draw the whole window after the battle, up to 20 times a second. `On_Press`, `On_Key` and `On_Wheel` work as on a deploy screen, but only now.'],
      ['Draw_Scores(Pen)', 'Draw the scoreboard during the battle, while the player holds the key of the action `Scoreboard`. Nothing can be clicked then.'],
      [
        'On_Left(is_won)',
        'The player leaves before `Draw_Result`, or closes the page: the last chance to `Save` what `Score_Screen.Get_Record` says. `is_won` is nil when the battle was not decided yet.'
      ]
    ]
  },
  {
    title: 'With Battle_Music',
    rows: [
      ['Update_Music()', 'Twice a second, on the computer of each player. Decide here what plays. The script has `Music` and nothing else of the battle. After an error the music of the game is back.'],
      ['On_Resume()', 'The music was stopped by a pause or a movie. Play something again here.']
    ]
  },
  {
    title: 'With Fronts',
    rows: [['On_Front_Decided(front, winner)', 'One front has a winner. `front` is "Land" or "Space". Say here what it means for the other front.']]
  },
  {
    title: 'With Direct_Control: losses and units',
    rows: [
      ['On_Casualty(player, kind, type)', 'Land: a unit fell. `kind` is "Soldier" or "Vehicle".'],
      ['On_Reinforced(player, size, count, replacement)', 'Space: craft or a warship arrived. `size` is "Fighter", "Corvette", "Frigate", "Capital" or "Super_Capital". `replacement` is false while a side fills its ranks for the first time.'],
      ['On_Choose_Unit(player, choices)', 'A side sends a new unit. Return the place of your choice in the list. Each choice has `Type`, `Kind` and `Cost`. Land choices also have `Range` and `Power` (the unit\'s `AI_Combat_Power`), and in a conquest `Reserve`, the soldiers their company has left.'],
      ['On_Choose_Role(soldier, soldiers)', 'Land: return "Trooper", "Rocket", "Scout" or "Heavy". Each soldier has `Type`, `Health`, `Firepower`, `Range` and `Launcher`.']
    ]
  },
  {
    title: 'With Direct_Control: orders for the AI',
    rows: [
      ['On_Command_Squads(player, battle)', 'Land, every two seconds: give each squad an order. The table is described under Orders.'],
      ['On_Command_Flights(player, flights, targets)', 'Space: give orders to flights of fighters and bombers.'],
      ['On_Command_Warships(player, groups, targets)', 'Space: give orders to groups of warships.']
    ]
  },
  {
    title: 'With Direct_Control: hangars and boarding',
    rows: [
      ['On_Stock_Hangar(player, craft)', 'Return a list of places in `craft`, in the order the hangar fills its pads. Each craft has `Type`, `Kind` ("Fighter" or "Bomber") and `Cost`.'],
      ['On_Choose_Consoles(ship, systems)', 'Return up to three `{ Kind, Name }` rows: the systems that get a console inside the ship. Each system has `Kind`, `Name` and `Count`. "Reactor" is a console for a ship without systems.'],
      ['On_Console_Destroyed(ship, console, player)', 'A boarder destroyed a console. Return true when your script has done the damage itself. Otherwise the ship loses that system.'],
      ['On_Ship_Boarded(ship, player)', 'Every console of the ship is destroyed.']
    ]
  },
  {
    title: 'With Edits_Battle',
    rows: [
      ['On_Object_Clicked(object, shift)', 'Left click on a unit or prop. Return true when your script handles it, so the game does not.'],
      ['On_Object_Right_Clicked(object, is_unit)', 'Right click on a unit or prop. Return true when your script handles it.'],
      ['On_Selection_Changed()', 'The player selected other units.'],
      ['On_Placing_Ended()', 'Placing with `Battlefield.Start_Placing` stopped.'],
      ['On_Values_Loaded()', 'The changed XML values of an earlier battle are back.'],
      ['On_Escape()', 'The player pressed Escape. Return true when your script closed something. Otherwise the game menu opens.']
    ]
  }
];

// ---- the Lua objects ------------------------------------------------------------------------------------------------

export const OBJECTS = [
  {
    name: 'Galaxy',
    needs: 'Galaxy_Script',
    intro: 'The conquest and its map. This object is only there on the galaxy map, where it takes the place of `Battle`.',
    rows: [
      ['Get_Name()', 'The name of your mod script.'],
      ['Get_Setting(name)', 'The value of one of your settings. It is always what the player has now.'],
      ['Get_Time()', 'Seconds the conquest has run. It stops while the map is paused.'],
      ['Get_Cycle()', 'The number of the cycle, as shown on the screen.'],
      ['Get_Players()', 'The players in this conquest.'],
      ['Get_Planets(player)', 'The planets of a player, or all of them.'],
      ['Get_Planet_Name(planet)', 'The name players read, in their language.'],
      ['Get_Units(planet, player)', 'The units and buildings at a planet, in orbit and on the surface. Leave the player out for everyone\'s, and the planet for those everywhere.'],
      ['Is_Ship(unit)', 'Whether it is a single ship of a fleet: no squadron, no company of troops and no building.'],
      ['Is_Travelling(unit)', 'Whether its fleet is between two planets.'],
      ['Get_Destination(unit)', 'The planet its fleet is on the way to, or nil while it is at a planet.'],
      ['Get_Jumps(unit, planet)', 'How many planets further that is along the trade routes for its fleet: 0 where it is, nil when no route leads there or while it travels.'],
      ['Send_Fleet(unit, planet)', 'Orders the fleet the unit is in to a planet. Returns whether it left.'],
      ['Get_Station_Level(planet, player)', 'The level of the space station a player has there, 0 without one. Leave the player out for anyone\'s.'],
      ['Get_Type_Name(unit)', 'The name of its type as players read it.'],
      ['Get_Unit_Name(unit)', 'Its own name, such as that of a famous ship, or nil.'],
      ['Set_Unit_Name(unit, name)', 'Gives it a name of its own, up to 40 characters. It shows in battles and is saved.'],
      ['Get_Ship_Hull(unit)', 'The hull a ship has left, from 0 to 1. Always 1 without `<Lasting_Damage>`.'],
      ['Get_Lost_Hardpoints(unit)', 'How many of its hardpoints are destroyed.'],
      ['Repair_Ship(unit, amount, rebuild)', 'Repairs its hull and hardpoints by a share of their full health, such as 0.1. Destroyed hardpoints only come back when `rebuild` is true.'],
      ['Get_Ship_Experience(unit)', 'The experience of a ship.'],
      ['Add_Ship_Experience(unit, points)', 'Gives a ship experience. Does nothing without `<Ship_Ranks>`.'],
      ['Get_Ship_Rank(unit)', 'The name of its rank, or nil without `<Ship_Ranks>`.'],
      ['Refit(unit, type, cost, seconds)', 'Turns a ship in orbit into another type with the same base, as a job in the build queue of its planet. The planet has to be able to build that type. Returns nil, or a text that says why it cannot be done.'],
      ['Refit_Station(planet, type, cost, seconds)', 'The same for the space station of a planet.'],
      ['Get_Refit_Problem(unit, type)', 'Why a ship cannot be refitted now, or nil when it can.'],
      ['Get_Station_Refit_Problem(planet, type)', 'The same for a space station.'],
      ['Get_Station_Type(planet)', 'The type of the space station at a planet, or nil.'],
      ['Refund(player, amount)', 'Pays credits back. Unlike `Give_Money`, a bonus on the player\'s income does not raise the amount.'],
      ['Hold_Time(on)', 'Pauses the map while a window of yours is open, and lets it go on with false. Does nothing in multiplayer.'],
      ['Get_Income(what)', 'The income of a player or a planet each cycle.'],
      ['Message(text, player, good)', 'A line of text for everyone, or for one player. `good` (true or false) colours it as good or bad news.']
    ]
  },
  {
    name: 'Deployment',
    needs: 'Galaxy_Script',
    intro:
      'Decides how the ships of a fleet begin a space battle. It knows the ships from `On_Battle_Preparing` until the battle begins. Each ship has a number, its `Id`. A place is `{ Id, X, Y, Facing }`: `X` counts to the right and `Y` ahead, towards the enemy, from where the side gathers on the map. `Facing` is in degrees clockwise and 0 faces the enemy. These are the numbers the element `Plan` uses.',
    rows: [
      ['Get_Ships(player)', 'The ships of a side as a list. Each has `Id`, `Unit`, `Type`, `Type_Name`, `Name`, `Class`, `Population`, `Hull` (0 to 1), `Length`, `Beam`, `Begins` (whether it would begin by itself) and `Fixed` (it is no part of the choice). Troops aboard the flagship are left out.'],
      ['Get_Population_Limit(player)', 'How much population of a side fits in the battle, or 0 without a limit.'],
      ['Get_Distance()', 'How far it is from the defenders to where the attackers arrive, or nil when the map cannot be read.'],
      ['Get_Usual_Places(ids)', 'Where these ships would stand by themselves: a list of places.'],
      ['Make_Room(places, held, limit)', 'Moves ships apart that touch and returns the new places. The ships whose numbers are in `held` stay, the others give way. None goes farther than `limit` from the middle.'],
      ['Set_Beginning(player, ids)', 'These ships begin the battle, as many as the population limit holds. The others wait as reinforcements.'],
      ['Set_Places(places)', 'Puts ships in these places when the battle begins. No ship begins nearer to the enemy than 60% of the way.'],
      ['Hold_For(screen)', 'The battle waits as long as your screen with this name is shown.']
    ]
  },
  {
    name: 'Types',
    needs: 'Galaxy_Script',
    intro:
      'Reads what the XML says about any type, and makes types of your own while the conquest runs, such as a player\'s version of a ship. A made type is a variant of a type in the XML. It is saved with the conquest, fights in battles and is the same for everyone in multiplayer. Limits, locks and bonuses that name its base count for it too. It never changes once it is made.',
    rows: [
      ['Find(name)', 'The type with this name, or nil.'],
      ['Find_Hardpoint(name)', 'The hardpoint with this name, or nil. The functions that read tags work on it too.'],
      ['Find_All(tag, player)', 'Every type that has this tag, unless it says No. With a player only those of the player\'s faction.'],
      ['Find_Buildable(player, where)', 'Every type some planet of the player can build now, with its structures, tech level and locks. `where` is "Ground" or "Space".'],
      ['Get_Text(type, tag)', 'What a tag says, or an empty text. Tags a type takes over from the one it is a variant of are included.'],
      ['Get_Number(type, tag, usual)', 'A tag as a number. `usual` is returned when it is not there, 0 without it.'],
      ['Get_Flag(type, tag)', 'Whether a tag says Yes.'],
      ['Get_List(type, tag)', 'The names in a tag as a list.'],
      ['Get_Rows(type, tag)', 'For a tag that is there more than once: a list with the parts of each.'],
      ['Get_Display_Name(type)', 'The name players read, in their language.'],
      ['Is_Category(type, name)', 'Whether it is of a category, such as "Capital".'],
      ['Get_Damage_Share(damage, armor)', 'How much of a kind of damage gets through a kind of armor, from `<Damage_To_Armor_Mod>`: 1 is all of it. `<Shield_Armor_Type>` works as armor too.'],
      ['Has_Behavior(type, name)', 'Whether it has a behavior.'],
      ['Is_Of_Faction(type, player)', 'Whether the player\'s faction is in its `<Affiliation>`.'],
      ['Get_Hardpoints(type)', 'Its hardpoints as a list.'],
      ['Get_Element(type)', 'The name of its element in the XML, such as "SpaceUnit" or "StarBase".'],
      ['Get_Space_Health(type)', 'Its hull in a space battle, with what `GameConstants.xml` changes about it.'],
      ['Get_Abilities(type)', 'The abilities a player can switch on: a list of tables with `Id`, `Kind`, `Effect` (the same for abilities that do the same), `Has_Details`, `Name`, `Description`, `Recharge` and `Duration` in seconds, and `From_Black_Market`.'],
      ['Is_Locked(type, player)', 'Whether a script or missing research keeps the type from the player now.'],
      ['Is_Known(type, player)', 'Whether it is of the player\'s faction, at its tech level and not locked.'],
      ['Is_Obtainable(type, player)', 'Whether the player\'s faction can own the structures it needs.'],
      ['Needs_Structures(type)', 'Whether it needs a structure to be built.'],
      ['Get_Cost(type, planet)', 'What it costs the owner of a planet there, discounts included.'],
      ['Get_Build_Time(type, planet)', 'How many seconds building it takes there.'],
      ['Make(table)', 'Makes a type and returns it, or nil when something is wrong with the table.'],
      ['Get_Problem()', 'After `Make`: what was wrong, or nil.'],
      ['Get_Base(type)', 'The type a made type is a variant of. Any other type is its own base.'],
      ['Is_Made(type)', 'Whether it is a made type.'],
      ['Is_Retired(type)', 'Whether it can no longer be built.'],
      ['Retire(type, on)', 'Stops a made type from being built. Units that have it keep it. With false it can be built again.'],
      ['Is_In_Use(type)', 'Whether a unit has it or a planet is building it.'],
      ['Remove(type)', 'Takes a made type away for good. Returns false when it is still in use.']
    ],
    fields: {
      title: 'The table of Types.Make',
      rows: [
        ['Name = "MY_CRUISER"', 'Its name: letters, digits and underscores. No other type may have it.'],
        ['Based_On = type', 'The type it is a variant of.'],
        ['Text = "My cruiser"', 'The name players read.'],
        ['Tags = { Max_Speed = 2.5 }', 'The tags that differ. Give a list for a tag that is there more than once, and an empty text to clear one.'],
        ['Tags = { Squad_Sizes = "4 6 5" }', 'For a company: how many soldiers each of its squads gets in a ground battle, in the order of `<Company_Units>`. They have to add up to all of them. The tag works in XML too. Without it each squad gets `<Max_Squad_Size>`.'],
        ['Hardpoints = { { Name, Based_On, Tags } }', 'New hardpoints, each a variant of one in the XML. List them in the tag `HardPoints` to use them.'],
        ['Places = { { Name, X, Y, Z, Yaw, Pitch } }', 'New points on the model. A hardpoint uses one by its name, for example in `Fire_Bone_A`. A yaw of -90 looks to the bow.'],
        ['Abilities = { "STAR_DESTROYER:TRACTOR_BEAM" }', 'The abilities it has instead of those of its base, by their `Id`. Leave it out to keep them.'],
        ['Icon_Mark = "#ffcd3c"', 'Puts a diamond of this colour in the corner of its icon, so players can tell it from its base.']
      ]
    }
  },
  {
    name: 'Descriptions',
    needs: 'Description_Script',
    intro:
      'What a description script has besides `Types`. There `Types` only has the functions that read a type: `Find`, `Find_Hardpoint`, `Get_Text`, `Get_Number`, `Get_Flag`, `Get_List`, `Get_Rows`, `Get_Display_Name`, `Is_Category`, `Has_Behavior`, `Get_Damage_Share`, `Get_Hardpoints`, `Get_Element` and `Get_Space_Health`. The script runs on every player\'s own computer, only for what that player reads, so it cannot change the game or share values with your other scripts.',
    rows: [
      ['Get_Name()', 'The name of your mod script.'],
      ['Get_Setting(name)', 'The value of one of your settings, as this player has it now.']
    ]
  },
  {
    name: 'Flight',
    needs: 'Cockpits',
    intro: 'What the instruments of a craft know. Only the scripts of cockpit screens and of a HUD of your own have it.',
    rows: [
      ['Get_State()', 'The craft and its target, as a table. See below.'],
      ['Get_Contacts(range)', 'What is around the craft: a list of tables with `Ahead`, `Right`, `Is_Enemy`, `Is_Target` and `Is_Craft`. Cloaked enemies are not in it.']
    ],
    fields: {
      title: 'The table of Flight.Get_State',
      rows: [
        ['Time', 'A clock in seconds, for things that move.'],
        ['Name', 'The name of the craft.'],
        ['Speed, Top_Speed, Throttle, Boost, Is_Boosting', 'Its speed, its speed at full throttle, and from 0 to 1 the throttle and what is left of the boost.'],
        ['Can_Boost', 'Whether enough of the boost is left to begin one.'],
        ['Cruise, Cruise_Speed', 'How far it is into a cruise, from 0 to 1, and the fastest it can cruise, 0 when it cannot.'],
        ['Is_Drifting, Is_Inside, Is_Ionized', 'Whether it slides with its engines cut, whether the pilot looks from the cockpit, and whether ion shots hold it.'],
        ['Is_In_Headset, Holds_VR_Controllers', 'Whether the pilot wears a VR headset, and whether they fly with its two controllers now, and not with a gamepad or flight stick.'],
        ['Gaze', 'Where the head of a pilot in a VR headset looks, as seen from the craft: `Right`, `Up` and `Ahead`, each from -1 to 1. Nil without a headset.'],
        ['Camera', 'The `Name` of the view of `<Pilot_Views>` the pilot looks from, or nil in the usual ones.'],
        ['Countermeasures, Protected', 'Seconds until countermeasures are ready again, and until the protection of a craft that just arrived ends. 0 when there is nothing to wait for. `Countermeasures` is nil when the rule turns them off.'],
        ['Switched_Off', 'What your script has switched off with `Control.Set_Weapons`, as a table such as `{ Lock = true }`, or nil. A held craft has everything switched off.'],
        ['Power', 'How the power is split: `Engines`, `Weapons`, `Shields` (nil without shields) and `Most`, the most one of them can have. Nil when the rule `Power_Split` is off.'],
        ['Kills, Assists, Deaths, Score, Points', 'What the pilot did in this battle, and the points left to buy craft with.'],
        ['X, Y, Z, Heading, Roll', 'Where the craft is in the battle, which way it faces and how far it is rolled, in radians.'],
        ['Hull, Shield, Has_Shield', 'From 0 to 1.'],
        ['Gun_Charge, Can_Fire, Gun_Range', 'What is left in the guns from 0 to 1, whether that is enough for a shot, and how far they reach.'],
        ['Gun_Heat', 'With the rule `Gun_Heat`: `Share`, how hot the guns are from 0 to 1, and `Is_Locked` while they have overheated. `Share` is then what is left of the wait. Otherwise nil.'],
        ['Strong_Shot', 'The charged shot of a craft without missiles, with the rules `Linked_Shot` or `Ion_Shot`: `Kind` ("Linked" or "Ion"), `Charge` from 0 to 1, and `Wait` in seconds. Otherwise nil.'],
        ['Weapon', 'Its bombs or missiles, or nil: `Kind` ("Bomb", "Missile" or "Rocket"), `Is_Torpedo`, `Needs_Lock`, `Left`, `Most`, `Range`, `Lock` from 0 to 1, `Reloads` (whether they come back in flight, by the rule `Missile_Reload`), and `Can_Rearm` (whether the pilot\'s side has a ship that gives them back).'],
        ['Wingmen, Wingmen_Attack', 'How many fly along, and whether they attack the target.'],
        ['Wing', 'With the rule `Wing_Orders`: `Order` ("Attack", "Cover", "Form_Up" or "Free"), `Formation` ("Sword", "Daggers" or "Shield") and `Spacing` ("Close", "Regular" or "Loose"). Otherwise nil.'],
        ['Is_Hero, Is_Repairing', 'Whether the craft is a hero, and whether a ship repairs it now (`Control.Set_Repairs`).'],
        [
          'Weather',
          'The weather your `<Weathers>` chose: `Name`, `Level` and `Wind`, as from `Battle.Get_Weather`. Nil without one. The script of your lights can hand it to your glass, for rain or dust on it.'
        ],
        ['Is_In_Nebula, Is_In_Ion_Storm, Is_In_Asteroid_Field', 'Whether the craft is in such a field of the map now.'],
        [
          'Are_Shields_Out',
          'Whether its shields stop nothing now: in an ion storm and for some seconds after, or because they were shot down.'
        ],
        ['Missile_Warning, Is_Over_Land', 'Whether a missile is on its way to the craft, and whether the battle is fought over land.'],
        ['Held_Key', 'While a key with `Hold` is held: its `Action`, and `Share`, how far it is from 0 to 1. Otherwise nil.'],
        ['Strain', 'How long and hard the craft has been turning, from 0 to 1.'],
        ['Ion', 'While an ion hit slows the craft: `Left` and `Most`, the seconds left and in all, and `Age`, the seconds since the hit. Otherwise nil.'],
        ['Abilities', 'By kind, whether each is on: `Abilities.SPOILER_LOCK`.'],
        ['Target', 'The target, or nil. It has `Name`, `Type`, `Cockpit`, `Is_Craft`, `Is_Enemy`, `Distance`, `Radius`, `Hull`, `Shield` and `Has_Shield`. `Is_Behind_Cover` is true when, by the rule `Lock_Needs_Sight`, no missile can lock on because something stands before it.'],
        ['Target.Place, Lead, Weapon_Lead', 'Where the target is from the eye, and where to aim the guns and the missiles to hit it. Each has `Ahead`, `Right` and `Up`.'],
        ['Target.Nose, Top, Side', 'Which way the target faces: its front, its top and its right side, written the same way.']
      ]
    }
  },
  {
    name: 'Light',
    needs: 'Cockpits',
    intro: 'The lamps of a cockpit. Only the script in `<Light>` gets it.',
    rows: [
      ['Get_Cockpit()', 'The name of the cockpit.'],
      ['Show_Mesh(name, on)', 'Shows a mesh of the model, or with `false` hides it. A lamp can be a lit mesh over a dark one.'],
      [
        'Set_Value(name, value, ...)',
        'Sets a parameter of your own compiled shader: one number, or as many as it has, up to 64. Needs `<Lit>`.'
      ]
    ]
  },
  {
    name: 'View',
    needs: 'Flight_HUD',
    intro: 'What the pilot sees, for a HUD of your own. Places are `X` and `Y` in points of the screen, from the top left corner. Most tables with a place also have `On_Screen`, `Is_Ahead`, and `Toward_X` and `Toward_Y`: the direction from the middle of the screen, for an arrow at the edge.',
    rows: [
      ['Keep_Part(part, on)', 'Keeps a part of the HUD of the game, or with `false` leaves it out again. All are left out at first. See below.'],
      ['Get_Units(range)', 'The ships and craft on the screen, up to 80 and the nearest first: `X`, `Y`, `Distance`, `Is_Enemy`, `Is_Craft`, `Is_Target`, and `Pilot`, the name of a player who flies it. Cloaked enemies are not in it.'],
      ['Get_Target()', 'Where the target is, or nil: a place with `Distance`, `Reach`, how far it reaches to each side of that place on the screen, the places to aim at, `Lead` for the guns and `Weapon_Lead` for the missiles, each with `In_Reach`, and `Hardpoints`, a list of places with `Name`, `Hull` and `Is_Chosen`. Its name and health are in `Flight.Get_State().Target`.'],
      ['Get_Aim()', 'Where the guns point: `X` and `Y`. `Is_Behind` is true while a camera looks the other way, so the place is not in the picture. `Stick_X` and `Stick_Y` are how far the pilot steers, from -1 to 1, and `Has_Pad` is true with a controller.'],
      ['Get_Markers()', 'The marks of your battle script (`HUD.Marker`): places with `Distance`, `Reach`, how far a marked ship reaches to each side on the screen (0 for a place), `Text`, `Color` and `Is_Edge`, which your script asked for to have an arrow at the edge of the screen.'],
      ['Is_Over_Land()', 'Whether the battle is fought over land (`<Battle_Ground>`), where marks need a darker back to be read.'],
      ['Get_Height(x, y)', 'The height of the ground or the water over it at that place, or nil in space.'],
      ['Get_Value(name)', 'A value your battle script gave with `HUD.Set_Value`, or nil.'],
      ['Get_Setting(name)', 'The value of one of your settings. A personal one is as this player has it now.'],
      ['Set_Stick_Response(value)', 'How the stick of a controller turns the craft: 1 evenly, more turns harder from a small push, less is finer near the middle. A full push is always a full turn. 0 leaves it to the mouse sensitivity, as without your script.'],
      ['Set_Hit_Volume(value)', 'How loud the sounds of the pilot\'s own hits are: 1 as usual, 0 for none.'],
      ['Set_Shake(share)', 'How much of the shaking of the view is left, from 0 to 1: of hits, blasts, boost and hard turns.'],
      ['Set_Flashes(share)', 'How bright flashes still are, from 0 to 1: at guns, where shots land, of large blasts and of lightning. At 0 a pilot does not see where such shots land.'],
      ['Get_Warnings()', 'A table with `Missile` and `Enemy_Behind` (places with `Distance`, or nil), `Is_Near_Edge`, and `Leaving`: outside the battlefield, a place that leads back, with the `Seconds` left.'],
      ['Get_Hurts()', 'The last hits on the craft: places they came from, with `Age` in seconds and `Is_Shield`.'],
      ['Get_Hits()', 'The last hits of the pilot: `Age`, `Is_Kill`, `Is_Shield` and `Is_Heavy`.'],
      ['Get_Results()', 'The points the pilot just got: `Text` and `Age`.'],
      ['Get_Feed()', 'The last losses of the battle: `Text`, `Color`, `Age` and `Is_Own`.'],
      ['Get_News()', 'The announcements: `Text`, `Detail`, `Tone`, `Age`, and `Is_Mode` when your battle script made it (`HUD.Announce`).'],
      ['Get_Nose(distance)', 'The place so far ahead of the nose of the craft, such as where the shots of its guns meet.'],
      ['Get_Contact(range, pause)', 'The enemy that came within range last, or nil: `Name`, `Distance`, `Is_Craft` and `Age`. Each squadron and ship comes once, with at least `pause` seconds between two.'],
      ['Get_Scene()', 'The scene on the screen, or nil: `Kind` ("Opening", "Scene" or "Ending"), `Title`, `Detail`, `Age`, `Length`, `Can_Skip`, and `Is_Won` at the end.'],
      ['Get_Arrival()', 'The ride through hyperspace, or nil: `Share` is 1 in the tunnel and goes to 0 as the craft leaves it. Also `Left` in seconds, `Name`, and `Time`, a clock for things that move. A side with a `<Portal>` has `Portal` too: its `Color` and `Deep_Color`, three numbers each, and `Opens_In`, the seconds until the view is through it.'],
      ['Play_Sound(name)', 'Plays a sound of the game or your mod for this player alone.'],
      ['Get_Message()', 'The short message to the pilot, or nil: `Text`, `Color` and `Left`, the seconds it stays.'],
      ['Get_Abilities()', 'Up to four abilities of the craft: `Name`, `Kind`, `Key`, `Is_Active` and `Wait` in seconds. Those of `<Pilot_Abilities>` also have `Status` (`On`, `Waiting`, `Blocked` or `Ready`), `Left` in seconds, and `Block`: what is in the way, such as `Lock a target`.'],
      ['Get_Threat()', 'What an ability of an enemy does to the craft now, by its `<Warning>`: `Name`, `Text`, `Way_Out`, `Color`, `Screen`, the `Seconds` left, `Distance` for a charge near it, and `From`, the place of who used it. `nil` when there is none.'],
      ['Get_Controls()', 'The list of controls: `Is_Open` and `Rows`, each with `Key`, `Text` and, with `<Flight_Keys>`, `Group`.'],
      ['Get_Key(action)', 'The key a player has for an action, or nil: one of the key settings, such as `"DIRECT_VIEW"`, or one of `<Flight_Keys>`, such as `"Next_Hardpoint"`. A player with VR controllers gets the button of those, when the action has one, and that of the gamepad or keyboard while they fly with something else.'],
      ['Has_Instruments(x, y)', 'Whether the instruments of the cockpit are at this point of the screen.']
    ],
    fields: {
      title: 'The parts of View.Keep_Part',
      rows: [
        ['Marks, Reticle, Gauges', 'The marks on ships and craft, the crosshair with the ring of the stick, and the arcs round it. For a crosshair of your own, leave out `Reticle` and draw yours with `Pen`: in the middle of the view, or at `View.Get_Aim()`, where the guns point.'],
        ['Status, Weapon, Power, Abilities', 'The panels of the craft, its weapon, its power and its abilities.'],
        ['Radar, Target', 'The radar and the panel of the target.'],
        ['Map', 'The map of the battle in the corner at the bottom left, in the look of the faction. It is not over a scene or while the HUD is hidden.'],
        ['Hurt, Results, Kill_Feed, Warnings', 'Where hits came from, points, losses and warnings.'],
        ['Reinforcements, Announcements, Controls', 'Reinforcements on their way, announcements, and the list of controls.'],
        ['Mode_Texts, Mode_Markers', 'The texts and bars of your battle script, and its marks.']
      ]
    }
  },
  {
    name: 'Soldier',
    needs: 'Ground_HUD',
    intro: 'What a HUD of your own on land knows about its player, on foot or in a vehicle.',
    rows: [
      ['Get_State()', 'A table with how the player is doing. See below.'],
      ['Get_Contacts(range)', 'Who the radar shows, up to 900 away, as seen from above: `Ahead` and `Right` of the player, `Kind` ("Soldier", "Vehicle", "Aircraft" or "Structure"), `Is_Enemy` and `Is_Wild` for animals and natives.']
    ],
    fields: {
      title: 'What Soldier.Get_State tells',
      rows: [
        ['Name, Type, Side', 'The name of the unit on the screen, its type and its faction.'],
        ['Health, Shield, Has_Shield', 'Shares from 0 to 1, and whether it has a shield. `Health_Points` is the health as a number.'],
        ['Is_Hero, Is_Healing, Is_Crouching', 'Whether the player is a hero, is being healed or crouches.'],
        ['Weapon', 'The weapon in hand: `Name`, `Is_Ready` and `Kind`. "Heat" also has `Heat` from 0 to 1 and `Is_Overheated`. "Rounds" has `Rounds`, `Most_Rounds` and `Reload_Left` in seconds. The third kind is "Melee". With grenades there are `Grenades` and `Most_Grenades`.'],
        ['Vehicle', 'Nil on foot. Otherwise `Name`, `Type`, `Health`, `Shield`, `Has_Shield`, `Is_Gunner`, `Is_Aircraft`, `Is_Boosting`, `Speed` in km/h, `Height` in metres for aircraft, `Ready` (how far its gun is loaded, 0 to 1), `Shots`, `Most_Shots` and `Warning`, a text such as "MISSILE INCOMING".'],
        ['Kills, Deaths, Score', 'What the player did so far.'],
        ['Reinforcements, Credits', 'What the side has left. A battle has one of the two.'],
        ['Heading, Time', 'Where the player looks, in radians, and the seconds of the battle.']
      ]
    }
  },
  {
    name: 'View',
    id: 'View-on-land',
    title: 'View on land',
    needs: 'Ground_HUD',
    intro: 'What the player sees, for a HUD of your own on land. Places are written as for a HUD in space: `X` and `Y` in points of the screen, `On_Screen`, `Is_Ahead`, and `Toward_X` and `Toward_Y`. Distances are those of the map; the HUD of the game shows an eighth of them as metres.',
    rows: [
      ['Keep_Part(part, on)', 'Keeps a part of the HUD of the game, or with `false` leaves it out again. All are left out at first. See below.'],
      ['Get_Aim()', 'The crosshair: `X` and `Y`, `Spread`, how many points beside it a shot can go, `On` ("Enemy", "Friend" or nil), `Is_Zoomed`, `Is_Scoped` while the player looks through a scope, and `Has_Pad` with a controller.'],
      ['Get_Units(range)', 'Who the player can see on the screen, up to 80 and the nearest first: `X` and `Y` above the head, `Distance`, `Name`, `Kind`, `Is_Enemy`, `Is_Target`, `Health`, `Shield`, `Has_Shield`, and `Pilot`, the name of a player. It reaches as far as the marks of the game do.'],
      ['Get_Target()', 'Who the crosshair is on or was a moment ago, or nil: a place with `Distance`, `Reach` to each side on the screen, `Name`, `Kind`, `Is_Enemy`, `Health`, `Shield` and `Has_Shield`.'],
      ['Get_Lock()', 'The vehicle a rocket launcher locks on to, or nil: a place with `Distance`, `Reach`, `Share` from 0 to 1 and `Is_Locked`.'],
      ['Get_Points()', 'The points to capture: places with `Distance`, `Letter`, `Owner` and `Taken_By` ("Friend", "Enemy" or nil), `Progress` from 0 to 1, `Is_Fought_Over`, and `Is_Inside` when the player is there.'],
      ['Get_Markers()', 'The marks of your battle script (`HUD.Marker`): places with `Distance`, `Reach`, `Text`, `Color` and `Is_Edge`.'],
      ['Get_Value(name)', 'A value your battle script gave with `HUD.Set_Value`, or nil.'],
      ['Get_Setting(name)', 'The value of one of your settings. A personal one is as this player has it now.'],
      ['Get_Hurts()', 'The last hits on the player: `Age` in seconds, and `Toward_X` and `Toward_Y`, the way they came from as seen from above, with up for ahead.'],
      ['Get_Hits()', 'The last hit of the player, as a list of one or none: `Age`, `Is_Kill` and `Is_Head`.'],
      ['Get_Results()', 'The points the player just got: `Text`, `Is_Kill` and `Age`.'],
      ['Get_Feed()', 'Who fell near the player: `Killer`, `Killer_Is_Enemy`, `Victim`, `Victim_Is_Enemy`, `Is_Own` and `Age`.'],
      ['Get_News()', 'The announcements: `Text`, `Tone` and `Age`.'],
      ['Get_Hint()', 'What the player can do here, such as "E: get in AT-ST", or nil.'],
      ['Get_Message()', 'The short message to the player, or nil.'],
      ['Get_Abilities()', 'Up to three abilities: `Name`, `Kind`, `Key`, `Is_Active` and `Wait` in seconds.'],
      ['Get_Key(action)', 'The key a player has for one of the key settings, such as `"SHOOTER_GRENADE"`, or nil.'],
      ['Play_Sound(name)', 'Plays a sound of the game or your mod for this player alone.']
    ],
    fields: {
      title: 'The parts of View.Keep_Part on land',
      rows: [
        ['Reticle', 'The crosshair and the marks of a hit. For a crosshair of your own, leave it out and draw yours at `View.Get_Aim()`.'],
        ['Scope', 'The dark edge and the lines of a scope. Without it the view still zooms in.'],
        ['Aim_Aids', 'The arcs of grenades and artillery, and the brackets of a rocket lock.'],
        ['Marks', 'The marks on friends, players and the points to capture.'],
        ['Status, Weapon, Vehicle, Abilities', 'The panels of the player, the weapon, the vehicle and the abilities.'],
        ['Radar, Compass, Target, Capture', 'The radar, the compass, the panel of the target and the bar of the point the player is at.'],
        ['Hurt, Damage, Results, Kill_Feed', 'Where hits came from, the numbers of damage done, points and losses.'],
        ['Reinforcements, Announcements, Hints, Controls', 'What each side has left, announcements, what the player can do here and the key for the list of controls.'],
        ['Mode_Texts, Mode_Markers', 'The texts and bars of your battle script, and its marks.']
      ]
    }
  },
  {
    name: 'Deploy_Screen',
    needs: 'Deploy_Screen',
    intro: 'What the player can choose from, for a deploy screen of your own. The battle decides what is offered and who gets it, so a screen can only ask.',
    rows: [
      ['Get_Craft()', 'What there is to choose from, as a list. See below.'],
      ['Get_State()', 'A table with `Selected` (a number in that list, or nil), `Points` to spend, `Score`, `Kills`, `Assists`, `Deaths`, `Reinforcements`, `Side` (the name of the faction), `Is_Coming` (a craft is on its way), `Can_Retreat`, `Has_Pad`, `Is_In_Headset`, `Time` in seconds, and `Pointer`, the marked place under the mouse.'],
      ['Get_Value(name)', 'A value your battle script gave with `HUD.Set_Value`, or nil.'],
      [
        'Get_Record()',
        'What the player of this computer did with their own hands in this battle, with the rule `Pilot_Records`. Otherwise nil. See `Get_Record` of `Score_Screen`.'
      ],
      ['Select(number)', 'Chooses one of the list. Without a number nothing is chosen, as when the screen opens.'],
      ['Launch()', 'Asks for what is chosen. Nothing happens when the player cannot have it now.'],
      ['Tell(name, value)', 'Sends something the player chose here to your battle script, which hears it in `On_Deploy_Choice`.'],
      ['Get_Icon(type)', 'The picture of the button of a type, for `Pen.Draw_Icon`, or nil.'],
      [
        'Save(name, value)',
        'Keeps a number or a short text on this computer, for your screen alone or, with `<Shared_Notes>`, for the scoreboard too, such as the lessons a player finished. Without a value it is thrown away.'
      ],
      ['Load(name)', 'What `Save` kept, or nil.'],
      ['Quit()', 'Leaves the battle for the main menu.'],
      ['Open_Settings()', 'Opens the settings of Battlefront. Leave it out if your screen should have no way to them.'],
      ['Get_Setting(name)', 'The value of one of your settings. A personal one is as this player has it now.'],
      ['Retreat()', 'In Galactic Conquest: asks whether to retreat.']
    ],
    fields: {
      title: 'What each of the list tells',
      rows: [
        ['Number, Type, Name, Role, Text, Section, Price', 'Its place in the list, and what `Deploy.Set_Craft` said about it.'],
        ['Icon', 'The picture of its button, for `Pen.Draw_Icon`, or nil.'],
        ['Is_Ready, Refusal, Wait', 'Whether the player can have it now. If not, why: `Points`, `Coming`, `Taken` or `Waiting`, with the seconds left.'],
        ['Health', 'From 0 to 1, for a ship that is in the battle already.'],
        ['Size, Speed, Hull, Shield', 'How many fly together, and the values of one of them.'],
        ['Notes, Bars', 'The words and the bars your battle script gave it with `Deploy.Set_Craft`: a list of texts, and a table such as `{ Speed = 0.6 }`. Empty without them.'],
        ['Weapon', 'Its missiles: `Kind` (`Missile`, `Rocket` or `Bomb`) and `Most`, how many it carries. Otherwise nil.'],
        ['Strong_Shot', '`Linked` or `Ion` when it has a charged shot in place of missiles.'],
        ['Abilities', 'A list of tables with `Kind` and `Name`.']
      ]
    }
  },
  {
    name: 'Setup_Screen',
    needs: 'Setup_Screen',
    intro:
      'What can be chosen before a battle, for a setup screen of your own. In multiplayer the host decides: on other computers a player can change their own side and their personal settings.',
    rows: [
      [
        'Get_State()',
        'A table with `Mode` (its name), `Map` (the one chosen), `Is_Host` (true when alone), `Is_Multiplayer`, `Is_Hot_Join`, `Is_Ready` (the player said so), `Problem` (why the battle cannot start, or nil), `Invite` (the link for others, for the host), `Is_Battle` (opened from the pause menu), `Has_Pad`, `Time` in seconds and `Pointer`, the name of the marked place under the mouse.'
      ],
      [
        'Get_Maps()',
        'The maps your mode can be played on now, as a list. Each has `Map`, `Name`, `Players`, `Is_Land` and `Has_Both` when a space map belongs to it. On other computers only the one the host chose. `Pen.Draw_Map` draws one by its `Map`.'
      ],
      ['Choose_Map(map)', 'Chooses a map by its `Map`. Returns whether it did: only the host can, and only one of `Get_Maps`.'],
      ['Get_Factions()', 'The factions there are, each with `Faction` and `Name`.'],
      ['Get_Seats()', 'The players as a list. See below.'],
      [
        'Set_Seat(number, changes)',
        'Changes the seat with this `Number`, 1 for the first: a table with `Kind`, `Side` or `Faction`, such as `{ Kind = "Hard" }`. Side 0 is for a person who only watches. All seats on a side share its faction. Returns whether the player may change this seat.'
      ],
      ['Get_Settings()', 'The settings on the Tweaks pages of your mode, as a list. See below.'],
      [
        'Set_Setting(name, value)',
        'Changes one of them and keeps it, as on the Tweaks page: true or false for a toggle, else a number. Returns whether the player may change it.'
      ],
      [
        'Set_Hot_Join(yes)',
        'Whether others can still join after the battle began: true for yes, anything else for no. Only for the host of a multiplayer game; otherwise nothing happens.'
      ],
      [
        'Start()',
        'Starts the battle. If it cannot start, your screen stays and `Problem` says why. On other computers it tells the host that the player is ready, or no longer.'
      ],
      ['Leave()', 'Back to the menu.'],
      ['Show_Game_Screen()', 'Closes your screen and shows the one of the game under it, which has the chat and saved games.'],
      [
        'Save(name, value)',
        'Keeps a number or a short text on this computer. Without a value it is thrown away. With `<Shared_Notes>` the deploy screen and the scoreboard read it too.'
      ],
      ['Load(name)', 'What `Save` kept, or nil.']
    ],
    fields: {
      title: 'What each seat and each setting tells',
      rows: [
        [
          'Number, Kind, Name, Side, Faction',
          'Of a seat: `Kind` is `Person`, `Open`, `Closed`, `Easy`, `Medium` or `Hard`. `Side` counts from 1 and is nil for a person who only watches.'
        ],
        ['Is_You, Is_Ready, Can_Change', 'Of a seat: whose it is, and whether this player can change it.'],
        ['Name, Label, Tip, Page, Group, Kind', 'Of a setting: what its row says. `Kind` is `Toggle`, `Choice` or `Slider`.'],
        [
          'Value, Text, Choices, Min, Max, Step',
          'Of a setting: its value now, that value in words, and what is allowed. The value of a choice is its number in `Choices`.'
        ],
        ['Is_Personal, Can_Change', 'Of a setting: whether it is for this player only, and whether they can change it here.']
      ]
    }
  },
  {
    name: 'Score_Screen',
    needs: 'Score_Screen',
    intro: 'Who did what in the battle, and the choice of the next one, for a scoreboard of your own. In multiplayer everyone votes and the host decides, so on other computers a screen can only ask.',
    rows: [
      ['Get_Pilots()', 'Everyone on the board as a list, best score first. See below.'],
      ['Get_State()', 'A table with `Is_Over`, `Is_Won`, `Is_Watching` for someone who only watches, `Time` in seconds, `Side` and `Enemy` (the names of the factions), `Mode` (the label `Mode_Name`), `Is_Multiplayer`, `Is_Host`, `Is_Host_Gone`, `Can_Choose` (false in Galactic Conquest, where the battle only leads back), `Left` (seconds until the next battle), `Vote` (the card the player chose, or nil), `Is_Swapping`, `Has_Pad`, `Is_In_Headset` and `Pointer`, the marked place under the mouse.'],
      [
        'Get_Record()',
        'What the player of this computer did with their own hands in this battle, while they flew and not by their wingmen. The script of the mode has it for everyone with `Control.Get_Record(person)`. Nil without the rule `Pilot_Records`. In multiplayer it can be a second old. A table with `Kills` and `Losses`, which are tables (below), `People` and `Heroes` among the kills, `Assists`, `Hardpoints`, `Shots` and `Hits` of the guns the player aims, `Missiles` and `Missile_Hits`, `Damage_To_Craft` and `Damage_To_Ships`, `Best_Streak` of kills in one craft, and `Craft`, a list with `Type`, `Time` in seconds, `Kills`, `Losses`, `Shots` and `Hits` of every craft flown.'
      ],
      ['Get_Cards()', 'The three maps on offer, each with `Number`, `Map`, `Name`, `Votes` and `Setting`, its value of the setting that `Vary` names. Empty while they are looked up.'],
      ['Get_Value(name)', 'A value your battle script gave with `HUD.Set_Value`, or nil.'],
      ['Vote(number)', 'Votes for a map. When the time is up, the one with the most votes is played.'],
      ['Swap_Sides()', 'Turns changing sides on or off. Only for the host of a multiplayer battle, where it begins switched on.'],
      ['Launch()', 'Starts the next battle now. Only alone or as the host.'],
      ['Play_Again()', 'Starts the same battle again. Only alone.'],
      ['Leave()', 'Goes to the main menu, or back to Galactic Conquest.'],
      [
        'Save(name, value)',
        'Keeps a number or a short text on this computer. Without a value it is thrown away. With `<Shared_Notes>` the deploy screen reads it too.'
      ],
      ['Load(name)', 'What `Save` kept, or nil.']
    ],
    fields: {
      title: 'What each of the pilots tells',
      rows: [
        ['Name, Is_Person, Is_You, Is_Own_Side', 'Who it is. Computer pilots have the names of `Control.Set_Pilot_Names`.'],
        ['Kills, Assists, Deaths, Hardpoints, Score', 'What they did.'],
        ['Fighter, Bomber, Transport, Corvette, Frigate, Capital, Super, Structure', 'The `Kills` of `Get_Record`, by size.'],
        [
          'Craft, Ship, Crash, Other',
          'The `Losses` of `Get_Record`, by what destroyed the craft. `Other` is leaving the battle, for example.'
        ]
      ]
    }
  },
  {
    name: 'Music',
    needs: 'Battle_Music',
    intro: 'The music each player hears, for a script of `<Battle_Music>`. It plays the files of the game and of the mods that are on.',
    rows: [
      ['Play(files, options)', 'Plays a list of files one after another, over and over. `Once = true` plays only the first of them that is there, one time. `Fade` is the seconds in which it comes up. Files nobody has are left out. Returns false when none is there.'],
      ['Stop()', 'Silence.'],
      ['Is_Playing()', 'Whether something plays.'],
      ['Get_Files(faction, kind)', 'The files a faction has for space battles in its XML: `"Battle"`, `"Ambient"`, `"Win"` or `"Lose"`.'],
      ['Get_State()', 'A table with `Time`, `Faction` of the player, `Is_Choosing` (on the deploy screen), `Is_Flying`, `Fought` (seconds since the side of the player last fought, or nil) and `Is_Over`.'],
      ['Get_Value(name)', 'A value your battle script gave with `HUD.Set_Value`, or nil.'],
      ['Remember(name, text)', 'Keeps a text for the battles that follow, until the browser tab is closed.'],
      ['Recall(name)', 'What was kept, or nil.']
    ]
  },
  {
    name: 'Pen',
    needs: 'Cockpits',
    intro: 'What a screen of a cockpit, a HUD or a deploy screen of your own is drawn with. Their `Draw_` functions get it. Places are in points from the top left corner. Colours are texts such as `"#ffb02e"` or `"rgba(255, 90, 40, 0.6)"`. The last picture of a cockpit screen stays until `Clear`.',
    rows: [
      ['Get_Cockpit()', 'The name of the cockpit. Only for a screen.'],
      ['Get_Mesh()', 'The mesh the picture is on. Only for a screen.'],
      [
        'Mark_Area(name, x, y, width, height)',
        'A place that answers to the mouse, until the next drawing. One marked later lies on top. Only for a setup screen, a deploy screen and, after the battle, a scoreboard.'
      ],
      [
        'Draw_Map(number, x, y, width, height)',
        'The picture of a map on offer, cut to fill the box. False while there is none. Only for a scoreboard, and for a setup screen with the `Map` of `Get_Maps` as the first value.'
      ],
      ['Get_Width()', 'The width of the picture.'],
      ['Get_Height()', 'The height of the picture.'],
      ['Clear(color)', 'Empties the picture, or fills it with a colour.'],
      ['Set_Color(color)', 'The colour of what follows.'],
      ['Set_Shaded_Color(top, bottom, stops)', 'A colour for what follows that changes from one height to another, for texts too: `{ 0, "#fff5c8", 1, "#c4962c" }`.'],
      ['Set_Opacity(share)', 'From 0, unseen, to 1.'],
      ['Set_Line_Width(width)', 'The width of lines.'],
      ['Set_Dashes(on, off)', 'Dashed lines, by the length of the dashes and the gaps. Without numbers lines are whole again.'],
      ['Set_Font(name, weight)', '"Fixed" for letters of one width, or "Game" for the font of the command bar. Letters are bold unless the weight is "Normal".'],
      ['Set_Spacing(room)', 'Room between the letters of what follows.'],
      ['Save()', 'Keeps the colours, widths and place of the pen.'],
      ['Restore()', 'Goes back to the last `Save`.'],
      ['Move(x, y)', 'Moves the point everything is measured from.'],
      ['Turn(angle)', 'Turns what follows round that point, in radians.'],
      ['Stretch(across, down)', 'Makes what follows larger or smaller. With one number, the same both ways.'],
      ['Clip_Box(x, y, width, height)', 'Hides what follows outside this box, until `Restore`.'],
      ['Draw_Icon(name, x, y, width, height)', 'A picture of a button of the game, as large as fits in the box. Returns false when there is none of that name.'],
      ['Draw_Picture(file, x, y, width, height)', 'A picture file of your mod in `Data/Art/Textures` (PNG, WebP, JPG, DDS or TGA), as large as fits in the box. Returns false when the file is missing.'],
      ['Draw_Lines(x, y, x, y, ...)', 'A line from point to point. A table of numbers works too.'],
      ['Fill_Shape(x, y, x, y, ...)', 'The same, closed and filled.'],
      ['Fill_Shaded_Shape(stops, x, y, x, y, ...)', 'A filled shape that changes colour from top to bottom, with `stops` as in `Fill_Shaded_Box`.'],
      ['Draw_Curve(x, y, bend_x, bend_y, x, y, ...)', 'A curve: a start, then a bend and an end for each piece.'],
      ['Draw_Circle(x, y, radius, from, to)', 'A circle, or the part between two angles.'],
      ['Fill_Circle(x, y, radius)', 'A filled circle.'],
      ['Draw_Oval(x, y, across, down)', 'An oval, by its two radii.'],
      ['Draw_Box(x, y, width, height)', 'A box.'],
      ['Fill_Box(x, y, width, height)', 'A filled box.'],
      ['Fill_Shaded_Box(x, y, width, height, stops)', 'A box that changes colour from top to bottom: `{ 0, "#5c4c1a", 1, "#221c0b" }`.'],
      ['Fill_Glow(x, y, radius, stops)', 'A glow that changes colour from the middle outwards, written the same way.'],
      ['Get_Text_Width(text, height)', 'How wide a text would be, in the font set now.'],
      ['Write(text, x, y, height, align, widest)', 'A text. `align` is "left", "center" or "right". With `widest` a long text is made narrower.']
    ]
  },
  {
    name: 'Battle',
    needs: '',
    intro: 'The battle and its rules.',
    rows: [
      ['Get_Name()', 'The name of your mod script or game mode.'],
      ['Get_Setting(name, player, person)', 'The value of one of your settings: a number, or true or false. With a player it is what that player has now for a setting with `Scope="Personal"`. In a battle in space the pages of players who joined tell the host theirs. Of several people on one side it is the host\'s, or else that of whoever changed theirs last, unless you ask for one person by the number from `Fleet.Get_Person`. For computer players, and for everyone in a multiplayer battle by the rules of the original game, it is the default.'],
      ['Is_Land()', 'Whether this is a land battle.'],
      ['Is_Conquest()', 'Whether the battle belongs to a Galactic Conquest.'],
      ['Get_Time()', 'Seconds since the battle began. It stops while the game is paused.'],
      [
        'Get_Weather()',
        'The weather your `<Weathers>` chose for a battle over land: `Name`, in `Level` how strong it is now, from 0 to 1, and in `Wind` how strong its wind is now. Nil without one.'
      ],
      ['Get_Players()', 'The players that fight in this battle.'],
      ['Get_Map_Center()', 'The position in the middle of the map.'],
      ['Count_Units(player, position, radius)', 'How many ships, squadrons or companies of a player are inside a circle. With nil as player it counts everyone.'],
      ['Count_Points(player)', 'Land: how many command posts and landing zones the player\'s team holds. Without a player, how many there are.'],
      ['Message(text, player, good)', 'A line of text for everyone, or for one player. In a battle on two fronts `good` (true or false) marks it as good or bad news.'],
      [
        'Is_Exposed(unit, from)',
        'In space: whether nothing stands between a craft, squadron or ship and something else: a unit, a position, `"Sun"` for the sun of the map, or a table such as `{ Facing = 90, Height = 20 }` for something very far away in that direction, in degrees. Hulls, stations and large rocks give cover, and over land the ground, buildings and solid things on it, but no trees and no clouds. Asking for many units in each step is slow; a few times a second is enough.'
      ],
      [
        'Set_Shields(units, share, seconds)',
        'In space: fills the shields of a craft, squadron or ship, a list of them or `"All"` to this share, from 0 to 1, on all sides. With `seconds` they go out instead, hold nothing back for so long and then fill from nothing. `unit.Get_Shield()` and `unit.Get_Shield_Side("Fore")` read them. A save does not keep the seconds.'
      ],
      [
        'Break_Locks(units, options)',
        'In space: breaks the missile locks on a craft, squadron or ship, a list of them or `"All"`, and those they have themselves, so that pilots have to lock on again. `{ On = false }` leaves the locks on them, `{ By = false }` their own, and `{ Missiles = true }` also makes missiles that are on their way fly straight on. People lose their locks in a mode with `<Direct_Control>`, the missiles in every battle.'
      ],
      ['Defeat(player)', 'Takes the player\'s team out of the battle. The last team left wins.'],
      ['Is_Defeated(player)', 'Whether the player\'s team is out.'],
      ['End_Battle(player)', 'Ends the battle. This player\'s team wins.']
    ]
  },
  {
    name: 'HUD',
    needs: '',
    intro: 'Texts, bars and marks over the battle or the galaxy map. Each has an id. Use the same id again to change it. A script can show up to 200 of them.',
    rows: [
      ['Text(id, text, x, y, options)', 'A text on the screen. `x` and `y` run from 0 (left, top) to 1 (right, bottom).'],
      ['Bar(id, fraction, x, y, options)', 'A bar, filled from 0 to 1.'],
      ['Unit_Bar(id, ship, text, filled, parts, options)', 'A bar of so many `parts` under a ship of a battle in space, with a text below it. `filled` of them have the colour. Only players who see the ship see it.'],
      ['Set_Value(name, value, options)', 'Gives a text or number to a HUD of your own, which reads it with `View.Get_Value(name)`. The option `Player` gives it to one player only. `nil` takes it away.'],
      ['Marker(id, text, position, options)', 'A text that stays at a place on the battlefield. `position` can also be a unit, and the text goes along with it. On the galaxy map it can be a planet.'],
      ['Remove(id)', 'Takes one element away.'],
      ['Clear()', 'Takes everything away.']
    ],
    fields: {
      title: 'Options',
      rows: [
        ['Color = "#ff9a3c"', 'The colour.'],
        ['Size = 1.2', 'The size of the text, from 0.5 to 8.'],
        ['Width = 0.2', 'The width of a bar as a share of the screen.'],
        ['Align = "left"', '"left", "center" or "right": the side of the element that stands at `x`.'],
        ['Edge = true', 'For a marker in a battle in space: a flight HUD of a mod can point to it from the edge of the screen (`Is_Edge` in `View.Get_Markers`).'],
        ['Player = player', 'Show it to this player only.']
      ]
    }
  },
  {
    name: 'Ships',
    needs: '',
    intro:
      'Single ships of a battle in space: no squadrons, fighters or build pads. With it a script reads a ship closely, flies craft of its own, holds a ship in place, switches its systems off, or gives it to another side. What `Fly_To`, `Attach` and `Restrict` do is not saved: do it again in `On_Battle_Loaded`.',
    rows: [
      ['Get_All(player, tag)', 'A list of the ships of a player, or of everyone with nil. With a tag only those that have it in their XML.'],
      ['Is_Single(unit)', 'Whether the other functions take this unit.'],
      ['Get_Class(ship)', 'Its size: "Transport", "Corvette", "Frigate", "Capital", "Super" or "Structure".'],
      ['Get_Number(ship, tag, usual)', 'The number in a tag of its XML. `usual` when it has none, or 0.'],
      ['Get_Flag(ship, tag)', 'Whether a tag of its XML is set to yes.'],
      ['Get_Full_Health(ship)', 'The health of its undamaged hull.'],
      ['Get_Hardpoints(ship)', 'A list with a table for each: `Number`, `Kind` (its `Type` in the XML), `Is_Weapon`, `Is_Working`, `Side` ("Fore", "Aft", "Port" or "Starboard"), `Full_Health` (0 for one that cannot be destroyed) and `Position`.'],
      ['Get_Side(ship, what)', 'The side of the ship that faces a unit or position.'],
      ['Get_Shield_Towards(ship, what)', 'How full its shield is towards a unit or position, from 0 to 1. A shield without sides is the same all round.'],
      ['Is_Leaving(ship)', 'Whether it is gone, or on its way in or out of the battle.'],
      ['Can_Change_Hands(ship)', 'Whether it can be captured now. Stations, ships on their way in or out and ships a story keeps alive cannot.'],
      ['Launch(type, ship, aside)', 'Brings in a craft beside a ship, for the same player, and returns it. `aside` is how far to the left. Nobody can select it, and the AI leaves it alone. To have its model ready, name the type in the tag `Script_Spawned_Types` of the ship.'],
      ['Fly_To(craft, ship, speed)', 'The craft flies straight to a ship and stops at its hull. `speed` is per second.'],
      ['Is_At_Hull(craft)', 'Whether it is there.'],
      ['Attach(craft, ship)', 'Fixes the craft to the ship where it is now, so they move together.'],
      ['Restrict(ship, limits)', 'What the ship cannot do for now, as a table: `Held = true` (it stays in place, does not turn and drops out of a retreat), `Silent` (a list of the numbers of hardpoints that do not fire), `Fire_Rate = 0.5`, and false for `Shield` (no recharging), `Launches` or `Abilities`. Each call replaces the last. With nil the ship is free again.'],
      ['Capture(ship, player)', 'Gives the ship to a player with its damage and name, but without its fighters and experience. Returns the ship, which is a new unit, or nil when it cannot change hands. After a battle of a conquest it joins the player\'s fleet at that planet.'],
      ['Destroy(ship, player)', 'Destroys the ship. The kill counts for the player, if there is one.']
    ]
  },
  {
    name: 'Screen',
    needs: '',
    intro: 'Panels, menus and buttons, described with tables. Show the same screen again to change it: the game only redraws what is different. The elements are listed under Screens.',
    rows: [
      ['Show(name, table)', 'Shows a screen, or changes it. With `Player` in the table only that player sees it.'],
      ['Hide(name, player, person)', 'Takes it away, for everyone who has it, or only for one player or one person.'],
      ['Get_Player()', 'In a function a screen calls: the player who used it.'],
      ['Get_Person()', 'In a function a screen of the galaxy map calls: a number for the person who used it. Several people can play one faction together. Give the number to a screen as Person to show it to that person alone.']
    ]
  },
  {
    name: 'Scene',
    needs: '',
    intro:
      'What changes in the picture of a battle, in space and on land: its light, and particle effects and models of your mod at any place, of any size, still or on their way. Everyone sees the same, also a player who joins later, and a save keeps it. It is only a picture: nothing hits it and it does no harm. That part is up to your script, for example with `Battle.Is_Exposed`. It is drawn up to about 90,000 units from the eye, so it can be far beyond the map. For a sun with a surface of its own, show a sphere with a compiled shader (`.fxo`) of your mod at such a distance: the shader can move by the time (`TIME`), and `End_Size` lets it swell.',
    rows: [
      [
        'Set_Light(values)',
        'Changes the light of the map from what it is now, in so many `Seconds`. `Sun` and `Around` say how bright the sun and the light from all other sides are against the map, from 0 to 20 and 1 when left out, and `Sun_Color` and `Around_Color` dye them, such as `{ 1, 0.6, 0.3 }`. The sky of the map goes along as far as its model takes its light from the map, and the haze over land keeps its colour. `Set_Light({ Seconds = 4 })` brings the light of the map back.'
      ],
      [
        'Show(name, file, options)',
        'Shows a particle file or a model of your mod (`.alo`), or what a type of the game looks like, under a name of your choice. The same name again replaces it. See the options below. Its own animations and the particle effects on its bones are not played: show those as effects of their own. Up to 200, together with what `HUD` shows.'
      ],
      ['Remove(name)', 'Takes it away.'],
      ['Remove_All()', 'Takes away everything `Show` brought. The light stays.']
    ],
    fields: {
      title: 'The options of Scene.Show',
      rows: [
        ['Position', 'Where it stands: a position, or a unit it goes along with until that unit is lost.'],
        [
          'Path',
          'A list of up to 32 positions or units instead: it flies from the first to the last in `Seconds`, always as fast, on a curve through all of them. Without `Facing` it looks where it flies.'
        ],
        [
          'Seconds',
          'How long it lasts. Without it, it stays until you take it away. Give it to an effect that plays once, so a player who joins later does not see it again.'
        ],
        ['Stays', '`true` keeps it at the end of its path.'],
        ['Size, End_Size', 'How many times the size of its file it is, and has become at the end of its `Seconds`.'],
        ['Facing, Pitch, Roll, Spin', 'How it is turned, in degrees, and by how many degrees it turns each second.'],
        ['Player', 'Only this player sees it. `Set_Light` takes it too.']
      ]
    }
  },
  {
    name: 'Fronts',
    needs: 'Fronts',
    intro: 'The two fronts of a battle, "Land" and "Space".',
    rows: [
      ['Get_Winner(front)', 'The player who won this front, or nil while it is still being fought over.'],
      ['Set_Winner(front, player)', 'Decides a front. A conquest can only be won in space by the space battle itself.'],
      ['Is_Conquest()', 'Whether the battle belongs to a Galactic Conquest.'],
      ['Is_Planet_Destroyed()', 'Whether the planet was destroyed during the battle.'],
      ['Get_Attacker()', 'The player who attacks the planet in a conquest.'],
      ['Get_Defender()', 'The player who defends it.'],
      ['Has_Landing_Force()', 'Whether the attacker brought troops.'],
      ['Has_Fleet(player)', 'Whether the player still takes part in the space battle.'],
      ['Set_Landings(player, open)', 'Whether the player can bring troops down from orbit.'],
      ['Set_Retreat(player, allowed)', 'Whether the player\'s troops can leave the surface.'],
      ['Set_Result(player, won, title)', 'What the player sees at the end.']
    ]
  },
  {
    name: 'Reinforcements',
    needs: 'Direct_Control',
    intro: 'The number of reinforcements each team has. A team at zero gets no more units.',
    rows: [
      ['Get(player)', 'What the player\'s team has left.'],
      ['Get_Start(player)', 'What it began with.'],
      ['Set(player, amount)', 'Sets the number.'],
      ['Take(player, amount)', 'Takes some away.'],
      ['Count_Forces(player)', 'How many units still fight.'],
      ['Are_Arriving(player)', 'Land: whether units are on their way.'],
      ['Are_Cut_Off(player)', 'Land: whether nothing can come down from orbit.'],
      ['Set_Last_Stand(on)', 'Land: with true, units go straight for the nearest enemy that is not cloaked. In a Galactic Conquest they go for the nearest point to take or save instead when that is closer, and patrol their own points when there is neither.'],
      ['Set_Lives_Per_Soldier(lives)', 'Land conquest: how many reinforcements each soldier of a company is worth. A vehicle always counts as one.'],
      ['Get_Limit(kind, player)', 'How many units of a kind a side may have. The kinds are those of `<Limit>`.'],
      ['Set_Limit(kind, amount, player)', 'Changes that limit. A negative number means no limit. Without a player it is for everyone.'],
      ['Set_Available(type, on, player)', 'Whether a unit can be sent and chosen. `type` is a type or its XML name.'],
      ['Get_Fleet_Value(player)', 'Space: the build cost of the warships a team has.'],
      ['Get_Vehicle_Power(player)', 'Land: the `AI_Combat_Power` of all vehicles a team has on the field or on their way, divided by its number of players. Heroes do not count.'],
      ['Set_Hero_Cost(points)', 'The points a player needs to deploy as a hero.'],
      ['Set_Hero_Health(drain, regain)', 'The shares of its health a hero loses every second and gains by a kill, from 0 to 1.']
    ]
  },
  {
    name: 'Orders',
    needs: 'Direct_Control',
    intro: 'What squads, flights and warships do when no person plays them. Give orders from the `On_Command_...` callbacks, with the rows you were given there. An order holds until you give another. The game does the walking, flying, aiming and taking cover.',
    rows: [
      ['Attack_Point(squad, point)', 'Land: take a command post.'],
      ['Defend_Point(squad, point)', 'Land: hold a command post.'],
      ['Hunt(squad, contact)', 'Land: go after an enemy.'],
      ['Advance(squad)', 'Land: go for a near point to take, or where `Reinforcements.Set_Last_Stand` sends the units while it is on. A squad without an order does this too.'],
      ['Set_Rally_Point(player, point)', 'Land: new soldiers arrive as close to this point as they can. With nil they arrive anywhere.'],
      ['Attack(group, target)', 'Space: a flight or a group of warships attacks a target.'],
      ['Attack_Move(group, x, y)', 'Space: move to a place and fight on the way.'],
      ['Turn_On(ship, target)', 'Space: one warship of a group attacks a target.']
    ],
    fields: {
      title: 'What the callbacks give you',
      rows: [
        ['battle.Squads', '`Id`, `X`, `Y`, `Size`, `Role` (its order: "Attack", "Defend", "Hunt" or "Advance"), `Point` (the id of the point it goes to), `Anti_Armor` (soldiers with rockets) and `Avoids` (ids of the points it cannot reach).'],
        ['battle.Points', '`Id`, `X`, `Y`, `Owned`, `Locked`, `Reinforcements` (units can land there), `Source` (this side can land there now), `Enemy_Taking` and `We_Are_Taking`.'],
        ['battle.Contacts', 'The enemies the side knows of: `Id`, `X`, `Y`, `Kind` and `Soldier`. An enemy that cloaks is lost to those shooting at it. It stays in the list for up to six seconds, at the place it was last seen.'],
        ['battle.Losses', 'Recent losses: `X`, `Y` and `Age` in seconds.'],
        ['battle', 'Also `Vehicles`, `Tickets_Left` (a share of 1), `Incoming` (soldiers arriving within five seconds), `Supplied` and `Last_Stand`.'],
        ['flights', '`Id`, `X`, `Y`, `Size`, `Bombers`, `Fighting`, `Chasing`, `Calm` (seconds without a fight) and `Since_Order`.'],
        ['groups', '`Id`, `X`, `Y`, `Fighting`, `Calm`, `Since_Order` and `Ships`. Each ship has `Id`, `X`, `Y`, `Type` and `Target_Distance`.'],
        ['targets', '`Id`, `X`, `Y`, `Kind` ("Fighter", "Warship", "Station", "Structure" or "Pad"), `Armed` and `Type`. In space also `Bomber` and `Person`, for a craft a person flies.']
      ]
    }
  },
  {
    name: 'Control',
    needs: 'Direct_Control',
    intro: 'How a unit plays for the person in it. The rules and the points are listed under Rules of direct control.',
    rows: [
      ['Get_Rule(name)', 'The value of a rule.'],
      ['Set_Rule(name, value)', 'Changes a rule, at any time. A value outside the range is moved to its nearest end.'],
      ['Get_Points(kind)', 'The points for destroying a kind of unit, or for a capture.'],
      ['Set_Points(kind, points)', 'Changes those points, up to 10,000.'],
      ['Set_Repairs(ship, values)', 'A ship that repairs and rearms the pilots of its team who come near. The values are `Range` from its hull, `Delay`, the seconds without a hit it takes, and what each second gives back: `Hull` and `Shield` as shares, and `Weapon` in missiles. `Missile` is another number for those that are no torpedoes or bombs. `false` ends it.'],
      ['Set_Pilot_Names(player, names)', 'What the computer pilots of a side are called on your `<Score_Screen>`, as a list of up to 64. There are as many as names, less one for each person on that side. A pilot who is shot down flies on in the next craft. Without a call there are 16, called after their craft.'],
      [
        'Set_Chase_Camera(values, type)',
        'How the view from behind moves with the fighter or bomber a person flies, how wide it sees and how far off it is, as a table of the values below. What you leave out stays as it is without a call. With a type of craft or squadron the values count for that one alone, and go before those for all. Each call takes the place of the one before for the same type, and `false` takes the values away. Players who join get the same. The cockpit, the views of `<Pilot_Views>`, gunner seats and ships stay as they are, and so does what players set for themselves: the distance of the camera and how much it shakes.'
      ],
      ['Set_Craft(type, values)', 'The numbers of a fighter, bomber or squadron, instead of those of its game, for this battle. So craft of any mod can play alike. Set them before the craft arrive. See below. `false` takes them away.'],
      ['Get_Craft(type)', 'The `Hull`, `Shield` and `Shield_Refill` of a craft as its game has them, with what you set.'],
      ['Get_Pilots(player)', 'The computer pilots of a side on your `<Score_Screen>`, as a list of `Name`, `Points` (earned and not spent) and `Crafts` (how many they fly now).'],
      ['Spend_Points(player, number, points)', 'Takes points from one of those pilots by the number in the list, and says whether they had so many. The score stays. Bring the craft in with the option `Pilot` of `Fleet.Bring_In`.'],
      ['Get_Score(player)', 'The `Points`, `Kills` and `Deaths` of everybody on a side together, where the mode has a `<Score_Screen>`.'],
      ['Set_Respawn_Delay(player, seconds)', 'How long the people of one player wait for their next craft. `nil`: as the rule `Respawn_Delay` says.'],
      ['Set_Pilots(player, level)', 'How well the computer pilots of a side fly: the name of a level of your `<Computer_Pilots>`. Without a call they fly as in Battlefront.'],
      ['Set_Sectors(player, places, reach)', 'Spreads the computer pilots of a side over the battle. The places are a list of tables with `X`, `Y` and `Z`. Each pair of craft keeps to one of them and fights what comes within `reach`, 2200 when left out. Bombers, wingmen of a person and craft with an order of your script are left alone. Needs `<Computer_Pilots>`. An empty list stops it.'],
      ['Set_Pilot(squadron, values)', 'The same for one squadron: `Level`, `Speed` (a share of its own), and `Is_Passive` for a target that only circles `Around` (a unit or a position) at `Radius` and dodges. Its guns fire unless you call `Prevent_All_Fire` on it. With `Keeps_Abilities = true` it uses no ability until your script does with `Activate_Ability`. With `Stay_Within = 2000` it fights only what comes that near to `Around`, or right up to it, and flies back when it is farther off: for the escort of a bomber or the guards of a ship. `false` lets it fly as its side again. Needs `<Computer_Pilots>`.'],
      [
        'Take_Cover(pilots, from, seconds)',
        'Computer pilots fly behind the nearest hull, station or large rock that hides them from something, over land also behind hills and buildings, and wait there for so many `seconds`, or until you call `Take_Cover(false)`. `pilots` is a player, a craft or squadron, a list of them or `"All"`, and `from` as in `Battle.Is_Exposed`, such as `"Sun"`. They do not fight on the way. Those without cover near them carry on. Needs `<Computer_Pilots>`, and people fly where they like.'
      ],
      [
        'Avoid(name, where, radius, options)',
        'Computer pilots keep out of a ball around a position, or around a unit it goes along with, and leave it by the shortest way when they are in it. The same name again changes it, and `Avoid(name)` opens it. `{ Seconds = 20 }` ends it by itself, and `{ Pilots = player }` is for some of them only, as in `Take_Cover`. An enemy in it is followed as far as its edge. Up to 64 regions. Needs `<Computer_Pilots>`.'
      ],
      [
        'Set_Course(pilots, points, options)',
        'Computer pilots fly past these points in turn, on a smooth line, and brake for its bends. Use it for a patrol, a run through a canyon or a race. `pilots` is a craft, a squadron or a list of them. `points` is a list of 2 to 256 positions, or of tables with a `Position`, a `Radius` and a `Speed` (a share of the top speed, from 0.2 to 1.5). The options are `Laps`, 1 when left out and 0 for no end, `Radius`, how near a craft has to come to a point (150), `Speed` for the whole course, and `Fight = true` to fire at enemies ahead on the way. Who misses a point comes round for it again. They go past each other, and past slower craft, with some room. With a last point near the first, laps join up. After the last point they are free, and your mode is told with `On_Course_Flown`. `Set_Course(pilots, false)` frees them at once. `Take_Cover` and `Avoid` come first. Over land the line should lie in the open or along a passage, and the level needs a `<Foresight>`: without it they fly the line as it is, and many crash. Needs `<Computer_Pilots>`. People fly where they like.'
      ],
      [
        'Get_Course(unit)',
        'The `Point` a craft comes to next, counted from 1, its `Lap` and the `Distance` to that point. `nil` when it has no course.'
      ],
      [
        'Hold(units, on)',
        'A craft, squadron or ship of a battle in space, or a list of them, stands still from now on, whoever flies it, until you call it with `false`. A held craft cannot fire or use an ability, and its pilot can look around and set the throttle. The guns of a ship go on firing: stop them with `Prevent_All_Fire`. Everyone you let go in one step starts together, but a player who joined sees it later by their connection.'
      ],
      ['Is_Held(unit)', 'Whether it is held now.'],
      [
        'Set_Weapons(units, values)',
        'What a craft, squadron, ship or station, or each in a list of them, may use, whoever flies it, each `true` or `false`: `Guns`, `Missiles`, `Lock`, `Abilities`, which includes S-foils, and for a craft that a person flies `Strong_Shot` and `Countermeasures`. What you leave out stays as it is, and all of it can change in flight. Without `Lock` only missiles that need none can be fired. The marks of the HUD and the sound of the lock go with it.'
      ],
      ['Get_Weapons(unit)', 'The same table as it is now, with `true` or `false` for each. A held craft may use nothing.'],
      [
        'Set_Pace(units, values)',
        'How fast a craft, squadron or ship, or each in a list of them, flies for a while, whoever flies it: `Speed` and `Turning` as shares of its own, from 0.05 to 4, and `Seconds`, without which it lasts until you call it with `false`. `Cruise = false` keeps it from cruising meanwhile. A second call replaces the first. `Boost` gives the person who flies it that share of their boost back, 1 for all of it, or takes it away below 0. For a nebula that slows ships, for example, or an engine that was hit.'
      ],
      ['Get_Pace(unit)', 'The `Speed` and `Turning` it was given, and the `Seconds` that are left of them, or nil when it flies as usual.'],
      [
        'Get_Cruise(unit)',
        'How far a craft is into a cruise, from 0 at its top speed to 1 at its cruising speed. Of a squadron its leader counts.'
      ],
      [
        'Set_Water_Contact(units, values)',
        'What water does to a craft or squadron over land, or to each in a list of them, whoever flies it: a name such as `"Float"`, or a table with the values of a `<Water_Contact>`, such as `{ Does = "Float", Deadly = 0.5 }`. It counts until you call it with `false`, which gives back what the map says. `"Crash"` is as on the ground.'
      ],
      ['Get_Water_Contact(unit)', 'The same table as it is now, or nil when water is like ground to it.'],
      [
        'Put(craft, position, facing, pitch, speed, options)',
        'Puts a craft, squadron or ship of a battle in space somewhere else at once, whoever flies it: to the other end of a wormhole, for example, or back into a formation. The others of a squadron keep their places beside its leader. The angles are in degrees. Without `facing` and `speed` it keeps its own, and without `pitch` it flies level. `{ Safe = 2 }` keeps it from harm for so many seconds, whatever it does. Says whether it is there: a lost craft, or one in hyperspace, is not. The flight through a `Gates` gate in between does not count.'
      ],
      [
        'Rearm(units, number)',
        'Gives the person who flies the craft, or each in a list, so many missiles, as many as it holds without a number. A number below 0 takes some away. Computer pilots do not count theirs. For a craft nobody flies yet it counts from its full load once somebody sits down. For missiles that are only picked up: `Missiles = false` with `Set_Weapons` and `Rearm(craft, -99)` when the craft comes in, then `Missiles = true` and `Rearm(craft, 2)` at the pickup. The rule `Missile_Reload` at 0 keeps them from coming back on their own.'
      ],
      [
        'Seat(person, craft)',
        'Puts a person into a fighter, bomber or ship of their side in a battle in space, whatever they do at that moment: right after they were shot down, in the deploy screen, in the hangar or in another craft. `person` is the number from `Get_People`, `On_Craft_Killed`, `On_Gate_Passed` or `Fleet.Get_Person`: 0 for the one who started the battle, or that of a player who joined. Call it with a craft you just brought in with `Fleet.Bring_In`, with `Jump = false` for one that is there at once: they sit in it in the next step, or once it is out of hyperspace. A craft they flew before stays in the battle. Says whether they get it, which they do not when somebody flies it, it is lost or it is of another side. To bring somebody back yourself after a loss, set the rule `Respawn_Delay` longer than your script waits, so that the deploy screen stays closed.'
      ],
      [
        'Get_People()',
        'Everyone in a battle in space, whether they fly or not, as a list of `Person` (the number `Seat` takes), `Name`, `Player` and `Craft`, which is nil while they have none. A player who joins is in it once their page has loaded.'
      ],
      [
        'Get_Record(person)',
        'What a person has done with their own hands so far, as in `Get_Record` of `Score_Screen`. Nil without the rule `Pilot_Records`, or for somebody who has not flown yet.'
      ],
      ['Allow(seat, on)', 'Whether people may take over such a unit or seat. The seats are listed under Rules of direct control.'],
      ['Get_Loading_Players()', 'How many people of a multiplayer battle in space are not in it yet, because their pages are still loading. 0 when everyone is there. A script that waits for them should not wait forever.'],
      ['Get_Units(player)', 'The units people play now, of one player or of all.']
    ],
    fields: [{
      title: 'The values of Control.Set_Craft',
      rows: [
        ['Hull, Shield, Shield_Refill', 'Its strength, and the shield points that come back each second.'],
        ['Speed, Turning', 'Its speed at full throttle, and the degrees it turns each second.'],
        [
          'Pickup',
          'The seconds from its slowest to its full speed, from 0.2 to 60. In a boost it needs little more than half of them, and to slow down half as many again. A computer pilot gains speed by it and brakes as before. Without it a craft goes by what its game gives it.'
        ],
        ['Boost_Size', 'How much boost it holds, 1 for the usual, from 0.05 to 20. Twice as much lasts twice as long and takes twice as long to come back. It counts for people, as the boosts of computer pilots use none.'],
        ['Cruise', 'How many times that speed it cruises at, up to 3, in place of the rule `Cruise_Speed`. 1: it does not cruise. Counts only while that rule is above 1.'],
        ['Gun_Damage, Gun_Delay, Gun_Range', 'What one bolt does to another craft, whatever its armor, the seconds between two shots, and how far they go. Against ships the armor of the game counts.'],
        ['Linked', 'How many bolts leave together, up to 4.'],
        ['Missiles', 'How many it carries. 0 takes its launchers away. A craft without one gets one, which fires `Missile_Shot`.'],
        ['Missile_Damage, Missile_Damage_To_Craft, Missile_Delay', 'What one does to a ship and to another craft, and the seconds between two.'],
        ['Missile_Shot', 'The projectile of a launcher it did not have. A concussion missile of the base game when left out.'],
        ['Wingmen', 'The share of the hull and shields that everybody but the leader of the squadron has.'],
        ['Squadron', 'How many craft fly in a squadron, from 1 to 24.']
      ]
    },
    {
      title: 'The values of Control.Set_Chase_Camera',
      rows: [
        ['Follow, Follow_Boost', 'How quickly the view comes round after the craft, from 0.5 to 60: with 8 it trails a steady turn by an eighth of a second. The second counts while the pilot boosts. Without `Follow` the view comes round as it always does, and the values that begin with `Trail` do nothing.'],
        ['Trail_Turn, Trail_Climb', 'How many degrees it can fall behind at most, to the side, and up and down.'],
        ['Trail_Speed, Trail_From, Trail_To', 'How much slower it comes round, and further behind it can fall, in a fast craft: 0.4 is 40 percent more at the speed `Trail_To`, 280 units a second when left out, and less below it, down to none at `Trail_From`, 60.'],
        ['Lean', 'How many degrees the view leans into a turn with the stick all the way over, up to 45. It swings a little past and settles. Below 0 it leans out.'],
        ['Slide, Slide_Climb', 'How far the camera slides to the inside of such a turn, and up in a climb, as a share of its distance from the craft. The craft moves to the outside of the picture and the way ahead is free.'],
        ['Bank, Bank_Most', 'How far over the craft is drawn in a turn, in degrees for each degree a second it turns, and at most, 45 when left out. Only the picture: guns and hull go by how it really flies.'],
        ['Look_Ahead', 'The camera looks at the place so many units ahead of the nose, which stays in the middle of the picture. Without it, it looks the way it comes round.'],
        [
          'Lens, Lens_Throttle, Lens_Gain',
          'How wide the camera sees from top to bottom, in degrees, when the craft stands still, how many more at its top speed, and how many more while it gains speed hard. While it slows down hard it is as many less.'
        ],
        [
          'Lens_Boost, Lens_Cruise, Lens_Pace',
          'How many degrees more in a boost and in a full cruise, and how quickly the view gets there, from 0.5 to 60. With `Lens_Boost` a cruise only widens the view by `Lens_Cruise`. All together stay between 15 and 110 degrees. In the bay of a ship the lens is the usual one.'
        ],
        [
          'Distance, Distance_Least',
          'How far off the camera is: so many times the longest side of the craft, where its height counts about one and a half times, and never nearer than so many units.'
        ],
        [
          'Distance_Boost, Height',
          'How much further off it goes in a boost, and how high above the craft it is, both as shares of its distance. With `Distance_Boost` it stays where it is in a cruise.'
        ]
      ]
    }]
  },
  {
    name: 'Gates',
    needs: 'Direct_Control',
    intro:
      'Places in a battle in space, or over land, that tell your script in `On_Gate_Passed` when a craft or ship comes through: the mouth of a tunnel, the edge of a minefield, a crate to pick up, a line a convoy has to reach. They are not drawn. Put a prop or a `HUD.Marker` there. Nothing slips through, however fast it is. For a player who joined, the moment is that at which the host has their craft there, so it is late by their connection.',
    rows: [
      [
        'Set(name, position, values)',
        'Sets up a gate, up to 256 at once. The same name again moves or changes it, so one can go along with a ship. The values are below.'
      ],
      ['Get(name)', 'Its `Position` and the values it was set with, or nil.'],
      ['Get_Names()', 'The names of all of them, as a list.'],
      ['Get_Inside(name)', 'The craft and ships that are inside a ball now, as a list.'],
      ['Remove(name)', 'Takes it away.'],
      ['Remove_All()', 'Takes all away.']
    ],
    fields: {
      title: 'The values of Gates.Set',
      rows: [
        [
          'Radius',
          'With it alone the gate is a ball, for things to pick up and fields to stay out of. A craft that comes in passes it forward, and one that goes out passes it back.'
        ],
        ['Facing, Pitch', 'The direction to fly through it, in degrees, and how far that points up. The gate is then a flat ring.'],
        ['Width, Height', 'In place of `Radius`: a flat frame. The height is the width when left out.'],
        ['Units', '`Craft`, `Ships` or `All`: whose way is looked at. When left out fighters, bombers and whatever a person flies.']
      ]
    }
  },
  {
    name: 'Runs',
    needs: 'Direct_Control',
    intro:
      'Writes down how a craft or ship flies and shows it again later, in this battle or another, as a see-through craft that nothing touches: a training flight to follow, the patrol a scout flew before it was lost, or the best run through a canyon to fly against. A run is kept on the computer of the person who flew it, also when they joined, and that of a computer pilot on the one whose page runs the battle. So everyone sees only runs of their own, and the runs of your mode are kept apart from those of others.',
    rows: [
      [
        'Record(unit)',
        'Writes down from now on where a craft, squadron or ship is and how it is turned, for up to 20 minutes. Of a squadron its first craft counts. Calling it again begins anew.'
      ],
      ['Get_Time(unit)', 'How many seconds have been recorded, or nil when it is not recorded.'],
      [
        'Keep(name, unit, options)',
        'Ends the recording and keeps it under this name, up to 60 letters, in place of an older run. With `{ If_Shorter = true }` the older one stays when it took no longer. This works for a craft that was just lost too, if it was recorded until then. False when it was not recorded, or for longer than the 20 minutes. Each computer keeps up to 50 runs of a mode, and of all modes together as much as about three hours of flight. When there is no room for another, the console says so.'
      ],
      [
        'Show(name, options)',
        'The run is flown again from now on and is gone at its end. Each player sees the one their computer has, and nothing when it has none. `Type` is a type of the game or an `.alo` file to show in place of the craft that flew it, `Opacity` how much of it is seen, from 0 to 1 (0.4), and with `Player` only this player sees it. Its glowing parts do not follow `Opacity`: they stay bright, even at 0.'
      ],
      ['Hide(name)', 'Takes it away before its end.']
    ]
  },
  {
    name: 'Pilot',
    needs: 'Direct_Control',
    intro:
      'The person at this computer in their craft, for training and missions of one player in space. In multiplayer it is the host. Without a call to it nothing is watched or locked. With `<Battle_Thread>` only `Recall` and `Get_Craft` work.',
    rows: [
      ['Get_State()', 'What the pilot does now. See below.'],
      ['Get_Uses(action)', 'How often the pilot used a control, by the names of `<Flight_Keys>`. The mouse buttons and triggers do not count.'],
      ['Lock_Controls(actions)', 'These controls do nothing until you unlock them: a name or a list of the actions of `<Flight_Keys>`, "Aim" for steering, or "All".'],
      ['Unlock_Controls(actions)', 'They work again. Without a list all do.'],
      ['Take(squadron)', 'Seats the pilot in a craft of their own side at once, whatever they flew. False while that is not possible, as in a scene: try again.'],
      ['Recall(person)', 'The pilot leaves the craft for the deploy screen. The craft stays in the battle. With the `person` of `On_Flight_Key` it is a player who joined.'],
      ['Set_Return(position, facing)', 'When the pilot stays outside the battle for longer than `Leave_Area_Time`, the craft is not lost but put back here with its wingmen, facing this way in degrees. Without a position it is lost again.'],
      ['Repair(hull, seconds, person)', 'The craft mends this share of its hull over so many seconds, 0.25 for a quarter. False when it is whole, or still at it. `person` is as for `Recall`.'],
      ['Rearm(number)', 'Gives missiles back, all of them without a number.'],
      ['Order_Wing(order)', 'Gives the wingmen an order of the rule `Wing_Orders`: "Free", "Attack", "Cover" or "Form_Up".'],
      ['Hold_Wing_Fire(on)', 'The wingmen fly along without shooting. `false` lets them shoot again.'],
      ['Dismiss_Wingmen()', 'The pilot flies on alone. It is no loss.'],
      ['Get_Craft(type)', 'The `Hull`, `Shield`, `Speed` and `Abilities` of a type of craft, the abilities as below.']
    ],
    fields: {
      title: 'What Pilot.Get_State tells',
      rows: [
        ['Is_Flying, Is_In_Scene, Has_Pad, Is_In_Headset, Pauses', 'Whether they fly, watch a scene, use a controller or wear a VR headset, and how often they paused. Without a craft there are only these, `Shots`, `Hits` and `On_Target`.'],
        ['Unit, X, Y, Z, Facing, Throttle', 'Their craft, where it is, its direction in degrees, and the throttle from 0 to 1.'],
        ['Turned, Rolled, Boosted', 'How much they turned (`Left`, `Right`, `Up` and `Down`, in radians), rolled (`Left` and `Right`, in seconds) and boosted (in seconds) since the battle began. Compare two states to know what was done in between.'],
        ['Is_Levelling, S_Foils', 'Whether the craft levels itself out, and "Open", "Closed" or nil.'],
        ['Shots, Hits, On_Target', 'Shots fired and hits, and the seconds their nose was on where shots meet an enemy craft.'],
        ['Is_In_Cockpit', 'Whether they fly from the cockpit and not from behind the craft.'],
        ['Heat', 'How hot the guns are, from 0 to 1.'],
        ['Target, Hardpoint, Is_Locked', 'What they have targeted, the number of its hardpoint, and whether a missile is locked on.'],
        ['Weapon', 'Their missiles: `Left`, `Most`, how many were `Fired` since the battle began, and `Needs_Lock`. Otherwise nil.'],
        ['Strong_Shot, Strong_Shots', '"Linked" or "Ion" for craft with a charged shot, and how many were fired.'],
        ['Wingmen, Wing_Order, Wing_Formation, Wing_Spacing', 'How many fly along, and how.'],
        ['Abilities', 'A list of tables with `Kind`, `Name`, `Seconds` it lasts, `Recharge`, `Needs_Target`, `Is_S_Foils`, `Is_Active` and `Wait`, the seconds until it is ready.']
      ]
    }
  },
  {
    name: 'Ground',
    needs: 'Direct_Control',
    intro:
      'The land under a battle in space, in a mode with `<Battle_Ground>`. In open space `Is_On` is false, and the other functions do nothing and give nil. Over land, craft and ships that `Fleet` brings in fly in over the edge at the place you name, and those that leave fly away.',
    rows: [
      ['Is_On()', 'Whether this battle is fought over land.'],
      ['Get_Height(position)', 'How high the land is there, or the water over it.'],
      [
        'Set_Water_Level(height, seconds)',
        'The water of the map rises or sinks to this height, counted as `Get_Height` does, within so many seconds, for a tide, a flood or rising lava. Without `seconds` it is there at once. Land it covers is under water for craft and shots too. What stands there stays, and a wet edge of `<Shore>`, the `<Mist>` and the glow of `<Lamp>` rows stay where the map has them. The radar shows the new shore once the water has been at rest for a second. It is drawn anew each time, so let the water move in one go, not in many steps with a rest between them. Under water the picture is as clear as above it.'
      ],
      ['Get_Water_Level()', 'How high it is now, without waves. Nil for a map without water.'],
      [
        'Set_Waves(heights, seconds)',
        'Makes the `<Waves>` of this map higher or lower within so many seconds. `heights` is a share of those in the file, such as 2 for twice as high and 0 for flat water, or a list with the height of each. How long they are, where they run and how fast stays as in the file.'
      ],
      ['Get_Waves()', 'A list with the height each wave has now. Empty without `<Waves>`.'],
      ['Is_On_Water(unit)', 'Whether a craft touches the water or lies on it. Of a squadron its first craft counts.'],
      ['Get_Time_Of_Day()', 'The name of the time of day your `<Times>` chose, such as `Night`. Nil when the map keeps its own light.'],
      ['Get_Markers(name)', 'The places your map has marked, in the order of its file: everything in it whose type has this name, or this text as its hint in the map editor, in capitals or not. Each has `Name`, the type, `Position` and `Facing` in degrees. An empty list when there are none.'],
      ['Find_Building(options)', 'The name of a building of the land battles of this game: the first with one of the land models in the list `Models` (without `.alo`), or else one with the text `Like` in its name. Buildings of the faction of `Player` come first. Nil when there is none.'],
      ['Get_Size(type)', 'The `Length`, `Width` and `Height` of a building as large as the game has it, and its `Reach` from the middle over the ground. The first call loads the model. Until it is there you get nil, so ask again.'],
      ['Find_Place(options)', 'The most level dry place for a building within `Within` of the position `Around`. `Room` is how far from its middle it needs level ground. It stays `Apart` from the positions in the list `From`.'],
      ['Place_Building(type, player, position, facing, options)', 'Puts a building of the land battles there and returns it as a unit, which `Fleet`, `Orders` and `HUD` take like a ship. `Size` makes it at least so many units long, but at most `Most_Larger` times its own size (4 when left out) and never reaching farther than `Most_Reach`. `Level` makes the ground level so far round it, at the height `Level_To` or the usual one there. `Hull`, `Shield` and `Least_Hull` are its strength, and `Name` is what players read. It shows its damage and leaves a wreck. With `Scenery = true` it only stands there, and you get nil.'],
      ['Set_Guns(building, options)', 'Lets a building shoot at craft along its own barrels: `Reach` (1500), `Damage` (5) and `Speed` (1400) of each shot, `Shots` in a burst (6), seconds `Between` them (0.1), a burst `Every` so many seconds (1.4), how many degrees a second it can `Turn` (50) and how far its aim wanders, `Sway` (20). It shoots at the nearest craft it sees. With `Strike` below 1, one of a bomber strike (`Fleet.Set_Strike`) counts as only that share of its distance away, so at 0.4 it is taken before others up to two and a half times nearer. `Shot` is the type of the shots. Without it, or when the game does not have it, it fires those it has on land. Its model needs a turret and barrels.'],
      ['Raise_Shield(building, options)', 'A dome over a building that nothing gets through, neither shots nor craft. It is `Room` times as large as the building (1.3), from `Radius_Least` (200) to `Radius_Most` (330).'],
      ['Set_Shield_Strength(building, strength)', 'How steady the dome looks, from 1 to 0. Below 0.4 it begins to flicker. It still holds until it is lowered.'],
      ['Lower_Shield(building)', 'The dome falls. It also does when the building is destroyed.'],
      ['Show_Battle(options)', 'Shows a fight between ground troops of the two players in `Players`, only to look at: `Fights` places where vehicles shoot at each other (2), `Wrecks` (3) and `Walkers` (1).']
    ]
  },
  {
    name: 'Fleet',
    needs: 'Direct_Control',
    intro: 'Space battles whose ships the script brings in by itself. Without a call to it a battle has its usual fleets.',
    rows: [
      ['Get_Area()', 'The edges of the battle as `Left`, `Right`, `Bottom` and `Top`.'],
      ['Clear_Map(options)', 'Removes everything the map and the sides placed, except nebulas, ion storms and asteroid fields. With `Scenery = false` those go too. Nobody loses by it. Call it in `On_Battle_Start`.'],
      ['Prepare(types)', 'Loads unit types ahead, so the first one does not arrive late.'],
      ['Bring_In(type, player, position, options)', 'Brings in a ship or squadron and returns it. Options: `Facing` in degrees, `Craft`, how many fly in a squadron, `Strength`, a share of its own hull, hardpoints and shield, and for ships `Health`, `Shield`, `Speed` and `Turning` (shares of its own), `Height` (also for a squadron, with `Height_Spread`, how far its craft are above or below that at most; over land it counts from the lowest height at which they fly in clear of the hills and buildings on their way, unless you give `Jump = false`), `Invulnerable`, `Targetable`, `Least_Hull` (the share of its hull weapons cannot take), `Damage_To_Ships` and `Damage_To_Craft` (shares of its usual damage), `Reach` (how far its guns shoot, up to 30000, with `Reach_Guns`, words in the names of the shots it counts for), `Launches` for its own squadrons, `As_Ship = true` for a type that is a ship but flies the way fighters do, as the corvettes of some mods, so that it takes the orders below, `Jump = false` to skip hyperspace, `Points` for destroying it (each craft of a squadron), `Pilot`, the number of the computer pilot who flies it (`Control.Get_Pilots`), and `On_Board = false` for craft that are nobody on your `<Score_Screen>`. A ship takes orders from the script alone.'],
      ['Set_Craft(player, types)', 'The squadrons the player\'s side is sent, in place of those of its fleet.'],
      ['Set_Arrival(player, position, facing, spread, height)', 'Where those squadrons come in, how far apart, and how high. Without a height they come in at their usual one.'],
      ['Fly(ship, position, height, speed, options)', 'Flies a ship it brought in straight to a place, and up or down to a height on the way. The ship steers around nothing, over land not even the ground, keeps firing, and stops there. Without a speed it goes as fast as it can. With `Steer = true` it flies round the hulls in its way, climbs and dives as well, leans up to `Lean` degrees into its turns, and flies on past the place, so give it the next one in time. Over land it then also stays above the ground and the buildings there, so with a height too low for its hull it flies as low as it can. `Duels` is a table for ships that pass each other: a ship slows to the share `Pace` of its speed and leans `Lean` degrees toward an enemy that has `Duels` too and is nearer than `Reach`, for `Least` to `Most` seconds, and then not again for `Rest` seconds.'],
      ['Duel(ship, enemy, seconds)', 'A ship that was sent somewhere with `Duels` slows and leans toward this enemy now, for so many seconds.'],
      ['Jump_Out(ship, options)', 'The ship gathers speed and leaves by hyperspace. That is no loss for its side. With `Find_Way = true` it first turns to where no hull is in its way. `Time` is how many seconds pass before the jump. A squadron or craft leaves as well, except for a craft a person flies, and `Apart` is the seconds between one craft of a squadron and the next. What is still arriving leaves too, in space once its jump has ended.'],
      ['Call_Off(squadron)', 'Craft of a squadron nobody has seen yet, still far off in their jump to the battle, never come. That is no loss either.'],
      ['Get_Person(squadron)', 'Who flies a craft of this squadron: a number for that person, which is 0 for the player who runs the battle, or nil when nobody does. `Battle.Get_Setting` takes it.'],
      ['Cut_Power(ship)', 'The ship drifts to a stop and no longer fires, until it is sent somewhere with `Fly`.'],
      ['Ram(ship, target, options)', 'The ship flies into another at `Speed` and shoves it along, up to `Push_Speed`. With `Into`, a third ship, it shoves until those two meet. Over land they are not shoved into the ground. All three have to be ships the script brought in, and the target and the third lose their course.'],
      ['Get_Ram(ship)', '"Coming", "Pushing", "Met", when the ships have met and the first one backs off, or "Failed". Nil for a ship that rams nothing.'],
      ['Fall(ship, options)', 'The ship falls out of the battle, nose down and faster and faster. It is gone `Depth` below the lowest of the other ships, and breaks up over one in its way or at the height `Floor`. Over land it falls until its hull meets the ground or a building, however deep `Depth` is, and `Floor` is only needed to end the fall higher up. With `Away_From`, a ship, it turns away from that one.'],
      ['Set_Fires(ship, amount)', 'How much of a ship burns, from 0 to 1, in a mode with `<Hull_Fires>`. The ship never burns less than it does by itself.'],
      ['Set_Defense(ship, options)', 'For a ship the battle is about: how much of what hits it counts. Changes only the options in the table. `Least_Hull` as in `Bring_In`, which is also the one option for a squadron. `From_Craft` and `From_Bombers`: the shares of damage by fighters and by bombers that count. `Hull_Only`: hits on hardpoints count for the hull. `Own_Hull`: losing hardpoints neither lowers the hull nor destroys the ship. `Shield_Recharge`: shield points a second. `Damage_To_Ships` and `Damage_To_Craft` as in `Bring_In`. `Craft_Range = { 900, 2000, 0.15 }`: its guns do less to craft from the first distance on, down to that share at the second. `Targetable = false`: nobody can target the ship, and whoever flies loses it as a target, until you give `true`. `Targets = { 2, 5 }`: only these of its hardpoints can be targeted, by their `Number` in `Ships.Get_Hardpoints`, and `true` opens all again. What hits a closed one still counts. `Open_Hardpoints = { 3, { Number = 5, Health = 1500 } }`: these can be targeted and destroyed even if their XML has `Is_Targetable` or `Is_Destroyable` set to `No`, with the health you give or that of the XML. They then count like the others of the ship, which is lost with the last of them unless you set `Own_Hull`. A new list takes the place of the old one, and `false` protects them again.'],
      ['Get_Craft(squadron)', 'A list of the fighters or bombers of a squadron. Ask for it right after `Fleet.Bring_In`: in space battles flown by players each craft soon flies on its own, and the squadron stands for one of them.'],
      ['Set_Strike(squadrons, options)', 'Makes a list of squadrons one bomber strike. They fly as bombers, whatever their game calls them. Together they take the `Strike_Share` of a ship\'s hull and shield that its `Set_Defense` names, or of the hardpoints in its `Strike_Hardpoints`, whatever they fly. Each craft does its part with `Hits` missiles, 2 when left out. A craft shot down takes its part with it. `Other_Damage` is the share its other hits on such a ship do, `Damage_Taken` how much more craft do to it. A `Person_Hit` in `Set_Defense` lets missiles of a bomber flown by a person count as well, as a share of a whole strike each.'],
      ['Is_Strike_Spent(squadron)', 'Whether every craft left of a squadron of a strike has done its part.'],
      ['Strengthen_Hardpoint(ship, number, times)', 'Makes a hardpoint so many times tougher.'],
      ['Get_Speed(ship)', 'How fast a ship it brought in can go.'],
      ['Get_Hull_Size(type)', 'The `Length`, `Width` and `Height` of a ship type and how high its `Middle` is, or nil until its model is loaded.'],
      ['Get_Scenery()', 'What stands about the battlefield, as a list of boxes with `X`, `Y`, `Z` (the middle), `Length`, `Width`, `Height` and `Kind` ("Scenery" or "Asteroids"), for a script that lays courses round it.'],
      ['Count_Hardpoints(ship, word)', 'The hardpoints of a ship whose `Type` has a word, such as "FIGHTER_BAY": how many are `Working` and how many there are in `All`.'],
      ['Get_Size(type)', 'How many craft a squadron type has.'],
      ['Get_Roster(player)', 'What the faction of a player can field in the game that runs, for a mode that is played on games it has no list for. `Faction` is its name on screen. `Builds` is a list, the cheapest first, of all that its space stations build at any level, each with `Type`, `Name`, `Cost` and `Kind`: "Fighter", "Bomber", "Corvette", "Frigate", "Capital" or "Super". Its highest station comes last, with the `Kind` "Station". Heroes are left out. Where the stations build no fighters, all squadrons of the faction are in the list.']
    ]
  },
  {
    name: 'Hangars',
    needs: 'Direct_Control',
    intro: 'The hangar of a station in a space battle.',
    rows: [
      ['Get_Next_Launch(player)', 'Seconds until craft launch again, or nil for a side without a hangar.'],
      ['Restock(player)', 'Asks `On_Stock_Hangar` again, for the pads that fill from now on.']
    ]
  },
  {
    name: 'Boarding',
    needs: 'Direct_Control',
    intro: 'The systems inside a warship.',
    rows: [
      ['Get_Consoles(ship)', 'The consoles, each with `Kind`, `Name`, `Health` (0 to 1) and `Is_Destroyed`.'],
      ['Destroy_System(ship, kind)', 'Destroys every hardpoint of this kind, such as "HARD_POINT_ENGINE".'],
      ['Damage_Hull(ship, share)', 'Takes a share of the hull, from 0 to 1.']
    ]
  },
  {
    name: 'Deploy',
    needs: 'Direct_Control',
    intro: 'The screen where players choose a unit. The labels and sections are listed under Labels.',
    rows: [
      ['Set_Label(name, text)', 'Changes a text of the screen.'],
      ['Set_Tips(list)', 'The tips shown while a player waits. `{points}` becomes the points for a hero.'],
      ['Set_Craft(player, list)', 'Craft the player can choose, in place of those already in the battle. A row has `Type`, `Name`, `Role`, `Text`, `Section`, `Price` in points, `Most` in the battle at once, `Group` to share that number with other rows, `Wait` in seconds after a loss, and `Missiles`, how many a craft with missiles or bombs carries. `Notes` is a list of short texts about it, and `Bars` a table such as `{ Speed = 0.6 }` with how full each bar is, for a `<Deploy_Screen>` of your own; the usual screen shows the notes. `Turret` gives the craft a turret that fires by itself at the nearest enemy while a person flies it: `Shot` (a type of projectile, or several, of which the first the game has is used), `Range`, `Delay` in seconds and `Damage`. A craft in the section `Hero` can use its ability with the control `Hero_Ability`, also when its own data does not call it a hero. In multiplayer each player buys with their own points, and `Most` counts for the whole side.'],
      ['Set_Sections(list)', 'The kinds of cards in their order, as `{ "Fighter", "Fighters" }` rows with a heading. A kind you leave out is not offered.'],
      ['Describe(kind, text)', 'What the screen says about a kind of card, or about the role of a soldier.']
    ]
  },
  {
    name: 'HUD',
    id: 'HUD-control',
    needs: 'Direct_Control',
    intro: 'More functions of the same object, for the HUD of the unit a person plays.',
    rows: [
      ['Set_Label(name, text)', 'Changes a text of the HUD.'],
      ['Show_Part(part, on)', 'Shows or hides a part of the HUD.'],
      ['Announce(text, options)', 'A line in the middle of the screen. The options are `Player` (only that player\'s team), `Tone` ("Good", "Bad" or "Ace") and `Detail` (a second line).'],
      ['Show_Scene(title, options)', 'A short scene in a battle in space, while the craft of the players cannot be hurt. With `Let_Go = true` the players no longer fly afterwards: their craft fly on by themselves, which counts as no loss. The options are `Player` (only that player\'s team), `Detail` (a second line), `Length` in seconds, up to 20, and `At`, the ship or place to look at. Alone a player can skip it, unless `Can_Skip` is false. `Shots` is a list of shots with a moving camera, see Moving scenes. `Shake` lets explosions and jumps near the camera shake it, `Size` is the length of something at the place `At` that is gone, and `Is_Won` makes it the end of the battle, won or lost.'],
      ['Set_View(name, places)', 'Gives camera places a name for `Views` in a shot. The game tries all of them, on both sides of the ship, and takes the one that shows it best.'],
      ['Cut_To(shot, options)', 'Goes to another shot in the scene that runs. The option is `Player` (only that player\'s team).'],
      ['Set_Backdrop(views, options)', 'Shows the battle behind your `<Deploy_Screen>`, through these views of the largest ships. The option is `Length`, the seconds of each shot. An empty list takes it away.'],
      ['Show_Distant_Battle(options)', 'Two fleets that fight far outside the map in a battle in space, only to be seen. Everyone sees the same battle, also players who join later. `Sides` holds two tables with `Player`, `Ships` (names of types, or a name with how often it comes: `{ "Star_Destroyer", 4 }`), `Color` of the shots such as "#ff8c2e" and `Shots` ("Lasers", "Shells" or "Plasma"). The other options are `Ships` (2200), `Outer_Ships` farther out (1100), `Craft` (4200), `Spread`, which moves everything out by that factor, and `Seed`, a number that always gives the same battle. `Layout` is "Melee" (usual) for fights on all sides or "Lines" for two fleets with a front between them, the first side at the low x. `Near_Ships` (0, at most 24) is how many of the nearest ships are 3D models instead of pictures, and `Near_Always` how many of those stay models even when they have very many triangles. `Explosions = true` shows the `<Explosions>` of the mode\'s `<Battle_Effects>` there.'],
      ['Hide_Distant_Battle()', 'Takes it away.'],
      ['Speak(occasion, options)', 'Lets the `<Voices>` of the mode say something for an occasion of your own. The option is `Player` (only that player\'s team).']
    ]
  },
  {
    name: 'Teams',
    needs: 'Edits_Battle',
    intro: 'The teams of the battle, numbered from 1.',
    rows: [
      ['Get_Count()', 'How many teams the battle can hold.'],
      ['Is_In_Battle(team)', 'Whether the team takes part.'],
      ['Set_In_Battle(team, on)', 'Adds or removes the team.'],
      ['Get_Number(team)', 'The number players see.'],
      ['Set_Number(team, number)', 'Changes it.'],
      ['Get_Faction(team)', 'The XML name of its faction.'],
      ['Get_Faction_Label(team)', 'The name players read.'],
      ['Get_Color(team)', 'Its colour, such as "#3686f2".'],
      ['Set_Color(team, color)', 'Changes the colour.'],
      ['Count_Units(team)', 'How many units it has.'],
      ['Get_Units(team)', 'A list of them.'],
      ['Remove_Units(team)', 'Removes all of them.'],
      ['Has_Commander(team)', 'Whether a computer commander leads the team.'],
      ['Set_Commander(team, on)', 'Switches it on or off.'],
      ['Is_Engaging(team)', 'Whether its units attack on their own.'],
      ['Set_Engaging(team, on)', 'Changes that.'],
      ['Is_Invulnerable(team)', 'Whether its units take no damage.'],
      ['Set_Invulnerable(team, on)', 'Changes that.'],
      ['Get_Played()', 'The team the player commands, or nil while watching.'],
      ['Play(team)', 'Lets the player command this team.'],
      ['Stop_Playing()', 'Back to watching.']
    ]
  },
  {
    name: 'Battlefield',
    needs: 'Edits_Battle',
    intro: 'Units and props on the map. Some functions take a moment, for example to load a model. They call the function you give them when they are done.',
    rows: [
      ['Spawn(type, team, position, facing, era, done)', 'Places something. `facing` is in degrees. `done(object)` gets the new object, or nil when it could not be placed. Without a team it belongs to nobody.'],
      ['Start_Placing(type, count, placed)', 'The player places up to 50 at a time with the mouse. `placed(positions, facing, shift)` is called for each click. Return true to go on.'],
      ['Stop_Placing()', 'Ends that.'],
      ['Is_Placing()', 'Whether the player is placing something.'],
      ['Start_Moving(object, ended)', 'The object follows the mouse until a click. `ended(kept)` says whether it was put down or put back.'],
      ['Turn(object, degrees)', 'Turns it by this much.'],
      ['Remove(object)', 'Takes it away without an explosion.'],
      ['Destroy(object)', 'Destroys it.'],
      ['Heal(object, done)', 'Repairs it completely.'],
      ['Give(object, team, done)', 'Gives it to another team.'],
      ['Scale(object, key, kind, ratio)', 'Multiplies its "Health" or "Shield" after you changed the values of its type. `key` is the key of that type.'],
      ['Look_At(object)', 'Moves the camera to an object or a position.'],
      ['Is_Standing(object)', 'Whether it still exists.'],
      ['Get_Team(object)', 'Its team, or nil.'],
      ['Get_Label(object)', 'The name players read.'],
      ['Get_Type_Name(object)', 'Its XML name.'],
      ['Get_Facing(object)', 'Where it looks, in degrees.'],
      ['Get_Era(object)', 'Its era, for mods with eras.'],
      ['Get_Selected()', 'The selected units.'],
      ['Select(objects, add)', 'Selects units. With `add` the others stay selected.'],
      ['Get_Placed()', 'Structures and props that were placed: `Object`, `Label` and `Is_Prop`.'],
      ['Has_Fog()', 'Whether there is fog of war.'],
      ['Set_Fog(on)', 'Changes that.'],
      ['Has_Carrier_Launches()', 'Whether carriers launch their fighters.'],
      ['Set_Carrier_Launches(on)', 'Changes that.'],
      ['Is_Paused()', 'Whether the battle is paused.'],
      ['Toggle_Pause()', 'Pauses it or goes on.'],
      ['Get_Speed()', 'The game speed. 1 is normal.'],
      ['Set_Speed(speed)', 'From 0.25 to 4.']
    ]
  },
  {
    name: 'Object_Types',
    needs: 'Edits_Battle',
    intro: 'Everything the game and its mods can place. The groups are "fighter", "corvette", "frigate", "capital", "hero", "structure" and "prop" in space, and "infantry", "vehicle", "air", "hero", "creature", "structure" and "prop" on land.',
    rows: [
      ['Find(options)', 'Returns `Total` and `Types`. Each type has `Name`, `Label`, `Group`, `Icon` and `Factions`. The options are `Groups` (a list), `Faction`, `Search`, `Singles` (single soldiers too) and `Limit` (up to 250).'],
      ['Get_Factions(options)', 'The factions that have such types: `Name` and `Label`.'],
      ['Get_Group(type)', 'The group of a type.']
    ]
  },
  {
    name: 'Object_Values',
    needs: 'Edits_Battle',
    intro: 'The XML values of units, structures, projectiles and hardpoints. Changes last for the battle, and the game keeps them for the next battle of your mode. A key stands for one XML object.',
    rows: [
      ['Get_Key(what)', 'The key of a unit, a type or an XML name.'],
      ['Get(key)', '`Key`, `Name`, `Label`, `Tag` and `Icon`.'],
      ['Find(search, limit)', 'Objects whose name fits.'],
      ['Get_Fields(key)', 'Its values: `Field`, `Value`, `Numeric`, `Changed` and, when changed, `Original`.'],
      ['Get_Links(key)', 'The objects it uses, such as hardpoints and projectiles.'],
      ['Get_Units(key)', 'The units of this type on the map.'],
      ['Set(key, field, value)', 'Changes a value.'],
      ['Reset(key, field)', 'Puts a value back. Without a field, all values of the object.'],
      ['Reset_All()', 'Puts everything back.'],
      ['Get_Changed()', 'The objects with changed values.'],
      ['Get_Game_Name()', 'The game and mods the changes are kept for.'],
      ['Save_File(name)', 'Saves the changes as an XML file. It only works in the function of a button the player clicked.']
    ]
  }
];

// Some of the original's own functions, which every mode script can use too.
export const GAME_FUNCTIONS = [
  ['Find_Player(name)', 'The player of a faction, such as "Empire", or "local" for the person at this computer. In multiplayer "local" is one player only, so go through `Get_Players()` and use `Is_Human()` there.'],
  ['Find_Object_Type(name)', 'A type by its XML name.'],
  ['Find_First_Object(name)', 'The first unit of a type on the map.'],
  ['Find_All_Objects_Of_Type(what)', 'All units of a type, or of a player: `Find_All_Objects_Of_Type(player, "Frigate | Capital")`.'],
  ['Spawn_Unit(type, position, player)', 'Places a unit and returns a list with it.'],
  ['Create_Position(x, y, z)', 'A position on the map.'],
  ['GameRandom(low, high)', 'A whole random number. `GameRandom.Get_Float()` gives one between 0 and 1. After `GameRandom.Set_Seed(number)` the same random numbers come every time, for training that should not change.'],
  ['Add_Radar_Blip(position, name)', 'A mark on the radar. `Remove_Radar_Blip(name)` takes it away.']
];
export const GALAXY_FUNCTIONS = [
  ['FindPlanet(name)', 'A planet by its XML name. `FindPlanet.Get_All_Planets()` gives them all.'],
  ['Spawn_Unit(type, planet, player)', 'Places a unit at a planet and returns a list with it.'],
  ['Find_All_Objects_Of_Type(what)', 'All units of a type, or of a player.'],
  ['Story_Event(name)', 'Sends a word to the XML story plots. An event of the type `STORY_AI_NOTIFICATION` waits for it.'],
  ['GlobalValue.Set(name, value)', 'Keeps a number, text or true or false that battle scripts read with `GlobalValue.Get(name)`. What a battle sets comes back to the map.']
];
export const PLANET_FUNCTIONS = [
  ['Get_Owner()', 'Its player. A planet nobody holds belongs to the neutral player.'],
  ['Get_Type()', 'Its type. `Get_Type().Get_Name()` is the XML name in capitals.'],
  ['Get_Starbase_Level()', 'The level of the space station, 0 without one.'],
  ['Get_Groundbase_Level()', 'The level of the base on the surface.'],
  ['Get_Distance(planet)', 'The distance to another planet.'],
  ['Change_Owner(player)', 'Gives the planet to a player.']
];
export const PLAYER_FUNCTIONS = [
  ['Get_ID()', 'A number for this player, useful as a key in your own tables.'],
  ['Get_Faction_Name()', 'The name of its faction in capitals.'],
  ['Is_Human()', 'Whether a person plays it.'],
  ['Is_Ally(player)', 'Whether both are on the same team.'],
  ['Is_Enemy(player)', 'Whether they are on different teams.'],
  ['Get_Credits()', 'Its credits.'],
  ['Give_Money(amount)', 'Gives credits. A negative amount takes them.'],
  ['Get_Tech_Level()', 'Its tech level.']
];
export const UNIT_FUNCTIONS = [
  ['Is_Valid()', 'Whether the object can still be used.'],
  ['Get_Owner()', 'Its player.'],
  ['Get_Type()', 'Its type. `Get_Type().Get_Name()` is the XML name in capitals.'],
  ['Get_Position()', 'Where it is.'],
  ['Get_Distance(what)', 'The distance to a unit or position.'],
  ['Get_Hull()', 'Its health, from 0 to 1.'],
  ['Get_Shield()', 'Its shield, from 0 to 1.'],
  ['Get_Shield_Side(side)', 'One side of its shield, from 0 to 1: "Fore", "Aft", "Port" or "Starboard". The whole shield for a ship without sides.'],
  ['Is_Category(names)', 'Whether it is, for example, "Fighter | Bomber".'],
  ['Move_To(position)', 'Sends it there.'],
  ['Attack_Move(position)', 'Sends it there, fighting on the way.'],
  ['Attack_Target(unit)', 'Attacks a unit.'],
  ['Guard_Target(unit)', 'Guards a unit or a place.'],
  ['Teleport(position)', 'Puts it somewhere at once.'],
  ['Change_Owner(player)', 'Gives it to another player.'],
  ['Make_Invulnerable(on)', 'Makes it take no damage.'],
  ['Take_Damage(amount)', 'Damages it.'],
  ['Override_Max_Speed(speed)', 'Changes its top speed. 0 puts it back.'],
  ['Despawn()', 'Removes it.']
];

// ---- rules of direct control ----------------------------------------------------------------------------------------

// What each rule of Control.Set_Rule means; the values come from the game itself.
export const RULE_GROUPS = [
  {
    title: 'Everywhere',
    rules: { Respawn_Delay: 'Seconds until a player can deploy again.' }
  },
  {
    title: 'On land',
    rules: {
      Player_Damage: 'How hard people hit compared with the AI.',
      Headshot_Damage: 'How much more a hit on the head does.',
      Soldier_Hits: 'Blaster hits that kill a soldier who is no hero.',
      Melee_Hits: 'Melee hits that kill such a soldier.',
      Vehicle_Hits: 'Hits from a vehicle or turret that kill such a soldier.',
      Heal_Delay: 'Seconds without a hit before a soldier heals.',
      Heal_Rate: 'The share of its health it then heals each second.',
      Post_Heal_Rate: 'The same at a friendly command post.',
      Fire_Time: 'Seconds of fire until a blaster overheats.',
      Cooling: 'The share of the heat it loses each second.',
      Rockets: 'Rockets in a launcher.',
      Rocket_Reload: 'Seconds to reload the launcher.',
      Rocket_Refill: 'Seconds for each rocket at a command post.',
      Grenades: 'Grenades a soldier carries.',
      Grenade_Refill: 'Seconds for each grenade at a command post.',
      Sprint_Speed: 'Speed while sprinting, times the normal speed.',
      Aim_Speed: 'Speed while aiming.',
      Hip_Speed: 'Speed while firing without aiming.',
      Dodge_Delay: 'Seconds between two dodge rolls.'
    }
  },
  {
    title: 'Flying',
    rules: {
      Fighter_Damage_Taken: 'The share of the damage a fighter flown by a person takes.',
      Ship_Damage_Taken: 'The same for a warship.',
      Dogfight_Damage_Taken: 'How much more a fighter takes from another fighter.',
      Computer_Dogfight_Damage: 'The share of their usual damage computer pilots do to the craft of other computer pilots. Lower makes dogfights last longer.',
      Least_Hull_Hit: 'The least a blaster of one craft takes from another whose shields are down, as a share of its full hull. 0 is off.',
      Least_Hull_Hit_Bomber: 'The same for bombers. At 0 they take what fighters do.',
      Least_Shield_Hit: 'The least a blaster of one craft takes from another whose shields are up, as a share of all they hold. Ion guns are left out. 0 is off.',
      Crash_Speed: 'Crashes hurt by their speed, and destroy a craft at this many times its top speed. The kill goes to whoever hit it last. At 0 a crash alone does little.',
      Crash_Fatal: 'From this many times its top speed a crash always destroys a craft. 0 is off.',
      Assist_Time: 'A hit up to this many seconds before its target is destroyed counts as an assist.',
      Missile_Cone: 'Missiles of fighters and bombers follow only what is within this many degrees of their nose, and lose it once it is not. Pilots fire them without a lock. 0: they home as in the game.',
      Missile_Turning: 'How fast those missiles turn, in degrees a second.',
      Missile_Speed: 'How fast they fly, in units a second. 0: as in the game.',
      Torpedo_Cone: 'The same as <code>Missile_Cone</code> for torpedoes fired at craft. They still need a lock.',
      Lock_Needs_Sight:
        '1: missiles and torpedoes lock on only to what the pilot sees. The hulls of ships and stations, rocks, and over land the ground, buildings and solid things between the two cut the line, trees and bushes do not. A lock is lost a moment after its target goes behind cover, and computer pilots wait with such missiles until they see the target. Those that `Missile_Cone` lets a pilot fire without a lock are left out. A HUD script finds it in `Flight.Get_State().Target.Is_Behind_Cover`. 0: only distance and direction count.',
      Torpedo_Turning: 'How fast those torpedoes turn, in degrees a second.',
      Torpedo_Speed: 'How fast they fly, in units a second. 0: as in the game.',
      Torpedo_Ship_Speed: 'How fast torpedoes fly that fighters and bombers fire at ships, in units a second. With it whatever missile a bomber fires at a ship follows it to the end. 0: as in the game.',
      Torpedo_Ship_Turning: 'How fast those turn, in degrees a second. Needs `Torpedo_Ship_Speed`.',
      Shoot_Down_Missiles: '0: the laser defence of ships leaves the missiles alone that fighters and bombers fire at ships. It still stops those at other craft.',
      Bolt_Pace: 'How many times as fast as in the game the bolts of fighters and bombers fly. Computer pilots and the mark that shows where to aim follow it.',
      Bolt_Fastest: 'Bolts of fighters and bombers that are faster than this, in units a second, fly at `Bolt_Speed` instead, times `Bolt_Pace`. For games whose bolts are too fast to dodge. 0: every bolt keeps its speed.',
      Bolt_Speed: 'The speed of the bolts that `Bolt_Fastest` slows down.',
      Ion_Bolt_Speed: 'The same for the bolts of ion guns.',
      Slowed_Bolt_Size: 'How many times its usual size a bolt is drawn that `Bolt_Fastest` slows down. It hits as before.',
      Missile_Reload: 'How fast missiles come back in flight, against the usual. 0: never, so a pilot has to go to a ship that rearms (<code>Control.Set_Repairs</code>) or come back in a new craft.',
      Free_Missiles: '1: fighters and bombers can fire their missiles and torpedoes at anything. Without it <code>Fire_Category_Restrictions</code> keeps, for example, the torpedoes of the base game from fighters and transports.',
      Ship_Repairs: '0: ships and stations do not mend themselves or each other, whatever the game gives them. The repair of fighters and bombers stays.',
      Longest_Engine_Cut: 'The most seconds an ion hit stops the engines of a fighter or bomber, or slows it. The ion guns of the base game stop them for about a minute, which is meant for battles seen from above.',
      Computer_Crashes: 'At 1 computer pilots who fly into a ship or a rock are hurt by it as people are, by `Crash_Speed` and `Crash_Fatal`. The kill goes to whoever has just hit them or is after them.',
      Crash_Credits_Chased: 'At 1 the kill goes to the craft a computer pilot was close behind when it crashed, if nobody had just hit it or was after it. This also counts over land.',
      Pilot_Records: 'At 1 the battle counts what each person does while they fly, and nothing of their wingmen, for <code>Get_Record</code> of the scoreboard and the deploy screen.',
      Squadron_Pilots: 'At 1 a whole squadron is one computer pilot on your `<Score_Screen>`: its kills count together, and only the loss of the craft that leads it counts as a death. What the wingmen of a person do counts for that person. At 0 each craft is a pilot.',
      Damage_Per_Point: 'Pilots earn a point for so much damage to ships and stations. 0: none.',
      Shield_Pause: 'Seconds without a hit until the shields of a fighter or bomber fill again.',
      Assist_Points: 'The points of an assist. At 0 it is half of the points of the kill.',
      Hit_Sounds: '0: pilots hear nothing when their shots hit or destroy something.',
      Aim_Help:
        'How many degrees off the nose of the craft the place to aim at may be for the bolts of a pilot to go there by themselves. It is where the marked target will be when they arrive. 0: never. With a controller it is 1.7 times as much. Each player can switch this help off.',
      Aim_Help_Reach: 'Up to what distance it helps, in units. 0: as far as the gun reaches.',
      Aim_Help_Unmarked:
        'How many degrees off the nose an enemy craft may be that nobody marked, for the help to count for it as well: for the one nearest the middle, when the marked target is not near the nose. The place to aim at still has to be within `Aim_Help`. 0: only the marked target counts.',
      Boost_Speed: 'Speed while boosting, times the normal speed.',
      Boost_Drain: 'The share of the boost used each second.',
      Boost_Refill: 'The share that comes back each second.',
      Boost_Refill_Throttle: 'The part of it that comes back at full throttle. 1: all of it. Below 1 it pays to fly slower for a while.',
      Boost_Restart:
        'How full an emptied boost has to be before it works again, from 0 to 1. The pilot has to let go of the key, and a boost that was not emptied starts at any time. 0: a boost starts when 15 % are there, also with the key held.',
      Cruise_Speed:
        'How many times its top speed a craft reaches when it flies fairly straight at full throttle for a while, to cross a large battle. 1: craft do not cruise. A type can have its own with `Cruise` in `Control.Set_Craft`. Firing, a hit, a hard turn, ion fire and less throttle end it.',
      Cruise_Fastest: 'The most any craft cruises at, in units a second. 0: no limit.',
      Cruise_Build: 'Seconds from the top speed to the cruising speed, also after a boost that was faster than the top speed.',
      Cruise_Drop:
        'Seconds back to the top speed when a cruise ends. A pilot who takes the throttle back brakes sooner, and so does a computer pilot low over land.',
      Cruise_Turn: 'How hard a turn ends a cruise, as a share of the hardest turn the craft can fly. 1: no turn does.',
      Cruise_Boost_Turn: 'The same in a boost that was begun in the cruise.',
      Cruise_Boost:
        'How many times the cruising speed a boost reaches that is begun in a cruise. It may go past `Cruise_Fastest`. Any other boost goes by `Boost_Speed`, which at 1 only brings a craft to its top speed sooner.',
      Cruise_Wait_Hit: 'Seconds after a hit before a craft can cruise again.',
      Cruise_Wait_Fire: 'The same after it fired.',
      Cruise_Wait_Turn: 'The same after a turn that ended a cruise.',
      Countermeasure_Delay: 'Seconds between two countermeasures.',
      Volley_Delay: 'Seconds between two full volleys of a warship.',
      Leave_Area_Time: 'Seconds to turn back at the edge of the battle.',
      Past_Edge:
        'How many units past the edge of the battle a craft can fly. Its pilot is told to turn back 700 units before that. Computer pilots who chase it can follow as far. Over land the ground out there should be drawn, as with `<Country>`.',
      Flight_Height: 'How far above and below the middle of the battle pilots can fly.',
      Arrival_Protection: 'Seconds without damage after a craft from `Deploy.Set_Craft` arrives, or until its pilot fires.',
      Ride_Arrival: '1: a player rides along in the craft that arrives, through hyperspace. 0: the deploy screen stays until it is there.',
      Wing_Orders: '1: wingmen take four orders and fly in formations. 0: they cover or attack, as in Battlefront.',
      Power_Split: '0 takes away the power players split between engines, weapons and shields.',
      Countermeasures: '0 takes countermeasures away.',
      Turn_Strain: 'How much long hard turns shake the view.',
      Ending_Time: 'Seconds between the end of a battle and its result.'
    }
  },
  {
    title: 'Guns of a craft',
    rules: {
      Gun_Heat: 'Seconds of firing until the guns overheat. Above 0, guns run hot; at 0 they use a charge that refills.',
      Gun_Heat_Slow: 'The same for guns that fire slowly. 0: as `Gun_Heat`.',
      Gun_Heat_Ion: 'The same for ion guns.',
      Gun_Heat_Hero: 'The same for the craft of heroes.',
      Gun_Cooling: 'Seconds hot guns take to cool down.',
      Gun_Cooling_Delay: 'Seconds after a shot before they start to.',
      Gun_Overheat: 'Seconds overheated guns stay silent.',
      Linked_Shot: 'A strong shot of all guns for craft without missiles, held and let go: its damage in seconds of ordinary fire. 0: no such shot.',
      Ion_Shot: 'The same for craft with ion guns.',
      Linked_Shot_Heat: 'The share of overheating a linked shot adds.',
      Shot_Delay: 'Seconds between two strong shots.',
      Shot_Charge: 'Seconds to charge one in full.',
      Shot_Least_Charge: 'The share of the damage it does when let go at once.',
      Self_Aimed_Guns: '1: turrets, rear guns and all-round guns of a craft aim and fire by themselves, first at the target of the pilot. A turret fires once its barrels point at the target, and only within the turn and lift of its data. 0: the pilot fires them with the other guns.',
      Ion_Fire_Rate: '1: ion guns on hardpoints keep the pulses, recharge and damage of their hardpoint. 0: they fire faster with weaker shots, as lasers do. Craft with a `Gun_Delay` of their own fire as that says.',
      Weapon_Choice: '1: pilots pick which kind of guns (Z) and launchers (N) fires. 0: all of them. In `<Flight_Keys>` these are `Switch_Guns` and `Switch_Launcher`.'
    }
  },
  {
    title: 'Hangars',
    rules: {
      Launch_Delay: 'Seconds between two launches of a station.',
      First_Launch: 'Seconds before the first one.',
      Pads_Kept: 'Craft that wait for people.'
    }
  },
  {
    title: 'Inside a ship',
    rules: {
      Console_Hits: 'Blaster hits that destroy a console.',
      Detonator_Console_Hits: 'How many of those hits a detonator counts for.',
      Guard_Hits: 'Hits that stop a guard.',
      Guard_Damage: 'What a hit from a guard takes from a boarder, who has 100 health.',
      Guard_Fire_Delay: 'Seconds between two shots of a guard.',
      Boarder_Damage: 'What a hit from another player takes.',
      Detonator_Damage: 'What a detonator takes.',
      Detonators: 'Detonators a boarder carries.'
    }
  }
];

export const SEAT_WORDS = {
  Take_Over: 'units picked on the map',
  Vehicle: 'the driver\'s seat of a vehicle',
  Gunner: 'the guns of a vehicle or ship',
  Building: 'a building to fire from',
  Fighter: 'fighters and bombers',
  Warship: 'warships',
  Ship_Hangar: 'landing inside a ship; without it the large ships have no hangar openings in their hulls',
  Boarding: 'going further into the ship'
};

// ---- fonts and command bars -----------------------------------------------------------------------------------------

export const FONT_FACES = [
  ['EmpireAtWar-Medium', 'Most buttons, labels and names, and every text without a font of its own.'],
  ['EmpireAtWar-Bold', 'Buttons in menus, titles and the win and lose message.'],
  ['EmpireAtWar-Light', 'A few labels.'],
  ['EmpireAtWar-Stencil', 'The fourth font of the original. Its own files hardly use it, mods do.'],
  ['Arial', 'Longer texts, such as unit descriptions, and many numbers.'],
  ['Arial Bold', 'Names and headings in those texts.'],
  ['Arial Medium', 'The credits.'],
  ['Arial Unicode MS', 'Lists in menus, such as the list of maps.']
];

export const FONT_TAGS = [
  ['CommandBarComponents.xml', '`<Font_Name>` and `<Font_Point_Size>` of a part: the texts of the command bar, unit cards and the galaxy map.'],
  ['GUIDialogs.xml', '`<Name>` and `<Size>` under `<Fonts>`: menus and windows, for each kind of element or for one element.'],
  ['GameConstants.xml', '`<Text_Button_Default_Font_Name>` for buttons without a font, `<Win_Lose_Message_Font>`, `<Credits_Font>`, `<Game_Play_UI_Countdown_Font_Name>` for countdowns and `<Bink_Player_Caption_Font_Name>` for subtitles.']
];

export const BAR_TAGS = [
  ['<Faction>', 'The faction the bar is for, or a list of them with commas or spaces between. The names are the ones in the `<Faction Name="...">` of your factions XML.'],
  ['<Tactical_Model_Name>', 'The control model in battles, in space and on land. Without it the bar keeps `i_tactical_controls.alo`.'],
  ['<Galactic_Model_Name>', 'The control model on the galaxy map. Without it the bar keeps `i_galactic_controls.alo`.'],
  ['<Reinforcements_Model_Name>', 'The model of the reinforcements panel in battles. Without it the bar keeps `i_main_reinforce.alo`.'],
  ['<Texture_...>', 'The art that is part of the control models: the backgrounds, the reinforcements panel and the lines over the radar. See the table below.'],
  ['<Faceplate_Faction>', 'The shape of the background: `Empire`, `Rebel` or `Underworld`. Without it the bar has the shape its faction already gets, which is the one of the Empire for a new faction.'],
  ['<CommandBarComponent Name="...">', 'A part of the bar, written as in `CommandBarComponents.xml`. It takes the place of the part with the same name.']
];

export const PILOT_TAGS = [
  ['<Faction>', 'The faction the pilot is for, or a list of them with commas or spaces between. The names are the ones in the `<Faction Name="...">` of your factions XML.'],
  ['<Unit>', 'A soldier of your mod to use: its model, its animations, and the colour and sound of its weapon. Name the soldier itself, which has a `<Land_Model_Name>`, and not its squad or company.'],
  ['<Land_Model_Name>', 'A model from `Data/Art/Models`, for a pilot that is no unit. With a `<Unit>` too, the model takes the place of that of the unit and the weapon stays.'],
  ['<Land_Model_Anim_Override_Name>', 'The model whose animations it uses, when it has none of its own. Needed are an idle and a move animation, such as `RI_INFANTRY_IDLE_00.ala` for `RI_INFANTRY.ALO`.']
];

// [tag, what it is, where it is seen]
export const BAR_TEXTURES = [
  ['Texture_Skirmish', 'The background of the bar', 'Battles in space and on land, also those of Galactic Conquest'],
  ['Texture_Galactic', 'The background of the bar', 'The galaxy map'],
  ['Texture_Reinforcements', 'The background of the reinforcements panel', 'Battles'],
  ['Texture_Radar_Scan', 'The lines over the radar', 'Battles and the galaxy map']
];

export const BAR_SHAPES = [
  ['Empire', 'i_galactic_dashboard_skirmish.dds', 'i_galactic_dashboard_wide.dds'],
  ['Rebels', 'i_galactic_dashboard_skirmish_rebel.dds', 'i_galactic_dashboard_wide_rebel.dds'],
  ['Underworld', 'i_galactic_dashboard_skirmish_under.dds', 'i_galactic_dashboard_wide_under.dds']
];

// ---- screens --------------------------------------------------------------------------------------------------------

export const FRAME_WORDS = {
  Pane: 'a panel at the side with a title and a close button',
  Rail: 'a narrow column of `Tool` buttons',
  Note: 'a line at the top of the screen',
  Menu: 'a menu at the mouse',
  Window: 'a window over most of the screen, with a title and a close button. Nothing under it takes the mouse or shows a tooltip',
  Bar: 'a strip of buttons at the top of the screen',
  Order: 'a button over the command bar in a battle in space, shown while a unit it is for is selected. After a click on it the next click picks a target. Escape or a right click calls it off. It has no elements, only the fields `Text`, `Prompt`, `Units` and `On_Target`'
};
export const SCREEN_FIELDS = [
  ['Frame', 'One of the frames above. `Pane` when left out.'],
  ['Player', 'The player the screen is for. Everyone sees it when left out. Players can each have a screen of the same name.'],
  ['Person', 'On the galaxy map, with Player: the number of the one person the screen is for, from Screen.Get_Person(). People who play a faction together all see its screens when left out.'],
  ['Title', 'The title of a pane or window.'],
  ['Note', 'A text beside the title.'],
  ['Header', 'A list of elements in the title bar, for example the tabs. A window has them in the middle.'],
  ['Footer', 'A list of elements under the rest, which do not scroll.'],
  ['Look', 'The colours, font and size of the screen. See the look below.'],
  ['Page', 'The part of a pane that is open. A pane that shows another page starts at its top again.'],
  ['Wide', 'true for a wider pane.'],
  ['On_Close', 'Called when the player closes the pane or clicks beside the menu or window. Hide the screen there.'],
  ['Stay_Open', 'true for a window that stays when the player clicks beside it.'],
  ['On_Escape', 'Called for the Escape key in a window, instead of `On_Close`.'],
  ['On_Delete', 'Called for the Delete key in a window, while no text box is in use.'],
  ['Text', 'Order: the text of the button.'],
  ['Prompt', 'Order: the text while the player picks a target.'],
  ['Units', 'Order: a list with a table for each unit. `Unit` is the unit, `Count` a number the button shows in brackets, added up over the units selected, and `Ready_At` the time of the battle from which it is ready. Until then the button shows the seconds left.'],
  ['On_Target', 'Order: called with the target and the list of units selected. The units are always the player\'s own.']
];
export const LOOK_FIELDS = [
  ['Accent', 'The colour of the title, of buttons under the mouse, bars and links, such as `"#4fb3ff"`. Every colour can have two more digits for how solid it is.'],
  ['Title', 'The colour of the title, when it is not the accent.'],
  ['Highlight', 'The colour of what is selected.'],
  ['Text', 'The colour of texts.'],
  ['Dim', 'The colour of less important texts.'],
  ['Line', 'The colour of borders.'],
  ['Background', 'The colour behind everything.'],
  ['Good', 'The colour for what is finished or right.'],
  ['Bad', 'The colour for what is wrong.'],
  ['Font', 'The name of a font, also one your mod brings along. Name several with commas between them, and the first one the player has is used.'],
  ['Size', 'The size of texts, from 9 to 20.'],
  ['Flat', 'true for thin lines and plain letters instead of the capitals and the glow of the usual look.']
];
export const HOLDER_WORDS = {
  Row: 'elements beside each other',
  Chips: 'small buttons that wrap to the next line',
  Grid: 'two columns',
  List: 'a list that scrolls',
  Card: 'a box',
  Links: 'a line of links',
  Swatches: 'a line of colours',
  Crumbs: 'the path to where you are',
  Heading: 'the first line of a card',
  Entry: 'one line of a list',
  Footer: 'buttons at the bottom of a pane',
  Line: 'texts in one sentence',
  Columns: 'columns beside each other, for a window',
  Column: 'one of them, which scrolls by itself. `Width` gives it a fixed width',
  Table: 'cells beside and under each other. `Widths` has the width of each column, 0 for the rest of the room. The style `Lined` leaves room between the lines'
};
export const ELEMENTS = [
  ['Text', 'Text, Style, Color, Hints', 'A text. The styles are `Plain`, `Bold`, `Small`, `Hint`, `Label`, `Section`, `Empty` and `Title`. With `Hints = true` the text makes way for the `Hint` of the element in its column that the mouse is on.'],
  ['Button', 'Text, Style, Color, Selected, Disabled, On_Click, Value, Copy, Hint', 'A button. The styles are `Primary`, `Good`, `Option` (as wide as its column), `Small`, `Danger`, `Close`, `Swatch`, `Link`, `Menu` and `MenuDanger`. A click calls `On_Click(value, shift)`. A text in the field Copy goes to the clipboard. The field Hint is a text for the line with Hints in the same column, shown while the mouse is on the button.'],
  ['Tool', 'Drawing, Tip, Selected, On_Click, Value', 'A button with a line drawing, for a rail. `Drawing` is an SVG path on a 24 by 24 grid.'],
  ['Toggle', 'Text, On, On_Change, Value', 'A box to tick. Calls `On_Change(on, value)`.'],
  ['Choice', 'Options, Value, On_Change', 'A list to choose from. An option is a text or `{ Text, Value, Tip }`.'],
  ['Input', 'Text, Placeholder, Numeric, On_Change, On_Commit', 'A text box. `On_Change(text)` is called while typing, `On_Commit(text)` after Enter.'],
  ['Field', 'Label, Text, Numeric, Selected, On_Commit, On_Reset, Value', 'A label with a text box and a button to put the value back.'],
  ['Item', 'Icon, Icon_Text, Text, Note, Style, Color, Selected, On_Click, Value, Preview', 'A line with a picture. `Icon` is the name of one of the game\'s icons; an empty `Icon_Text` leaves the picture out, and with a `Color` such a line has a small square of it and its note at the right. The style `Wrapped` shows all of a long note, also over several lines. `Preview` is `{ Type, Team, Era }` and shows what a carrier launches.'],
  ['Slider', 'Text, Value, Low, High, Step, Live, On_Change', 'A number to set by dragging. Calls `On_Change(number)` when the player lets go, and with `Live = true` also while dragging.'],
  ['Stepper', 'Text, Value, Low, High, Step, Note, Disabled, On_Change', 'A number with a button to lower and to raise it, and a note behind it. Calls `On_Change(number)`.'],
  ['Stat', 'Label, Text, Color', 'A label with its value at the right.'],
  ['Bar', 'Value, Color', 'A bar that is filled from 0 to 1.'],
  ['Dot', 'Text, Color', 'A coloured dot with a text, for a legend.'],
  ['Plan', 'Pieces, Range, Grid, Top, Bottom, Note, Loading, On_Click, On_Move, On_Turn, On_Area', 'A plan seen from above, with rings every `Grid`, an area of the size `Range` and a text at the `Top` and `Bottom`. A piece is `{ Object, Text, X, Y, Facing, Color, Selected, Value }` and shows the outline of its type; `X` counts to the right, `Y` up and `Facing` in degrees clockwise from the top. The script moves the selected pieces when the player asks for it: `On_Click(value, add)`, `On_Move(x, y)`, `On_Turn(degrees)` and `On_Area(left, bottom, right, top, add)`. Q and E turn, the arrow keys move and Ctrl+A selects everything, in a window wherever the player clicked last. `Loading` is a text shown until the outlines are there.'],
  ['Diagram', 'Disabled', 'Boxes with lines between them, such as a research tree. It holds elements of the type `Node`.'],
  ['Node', 'Name, From, Enter, X, Y, Width, Height, Text, Note, State, Progress, Disabled, On_Click, Value', 'A box in a diagram, with a line from the node named in `From`. The line enters at the side, or from above with `Enter = "Top"`. `State` is `Ready`, `Done`, `Active`, `Locked` or `Heading`, and `Progress` goes from 0 to 1. A locked one can only be clicked when it has an `On_Click`, for example to say what is missing.'],
  ['Model', 'Object, Units, Color, Points, Arrow, Note, Loading, Missing, On_Click, On_Place, On_Drop', '`Units` shows several units instead of one, each `{ Object, X, Y, Facing, Value, Color, Selected }`: they stand where you put them, as in a land battle, with a ring in their `Color`, and a click on one calls `On_Click(value, right, shift)`. `Color` of the element is then their team colour. A type in 3D with its hardpoints, which the player can turn and zoom. A point is `{ Value, Color, Small, Selected }` with a `Hardpoint`, or with `X`, `Y` and `Z`; `Yaw` and `Arc` draw where it can fire. `Arrow = true` shows where the bow is, `Note` is a text over the bottom, `Loading` one shown while the model loads, `Missing` one for a type without a model, and elements inside it lie over the top. A click on a point calls `On_Click(value, right, shift)`, a click on the hull `On_Place(x, y, z, shift)`. An element with `Drag` that is dropped here calls `On_Drop(drag, point)` or `On_Drop(drag, nil, x, y, z)`, and only `On_Drop(drag)` beside the hull.'],
  ['Swatch', 'Color', 'A small square of colour.'],
  ['Strip', 'Color, Tip', 'A band of colour in a rail.'],
  ['Divider', '', 'A line.']
];
// Fields every element or holder can have.
export const SHARED_FIELDS = [
  ['Type', 'What the element is.'],
  ['Tip', 'A text shown while the mouse rests on it.'],
  ['Height', 'The height of a holder in pixels.'],
  ['Width', 'The width of an element in pixels.'],
  ['Widths', 'The columns of a `Table`.'],
  ['On_Right_Click', 'Called with the `Value` of the element when the player right-clicks it. Not for a `Model` or a `Plan`, where the right button moves the view.'],
  ['Drag', 'The value of an element that can be dragged onto a `Model` or onto an element with `On_Drop`.'],
  ['On_Drop', 'Lets an element take what is dragged onto it. Calls `On_Drop(dragged, value)` with the `Drag` of the one and the `Value` of the other.'],
  ['Color', 'The colour of a holder, for example that of a team.'],
  ['Selected', 'Marks a holder.'],
  ['Dashed', 'Gives a holder a dashed border.']
];

// ---- examples -------------------------------------------------------------------------------------------------------

export const SNIPPETS = {
  'label-file': {
    title: 'Data/XML/Labels/GERMAN/My_Mod.xml',
    file: 'My_Mod.xml',
    code: `<?xml version="1.0" encoding="utf-8"?>
<Labels>
	<Label Text="Hold the Centre">Haltet die Mitte</Label>
	<Label Text="Wave {number} arrives in {seconds} s">In {seconds} s kommt Welle {number}</Label>
</Labels>`
  },
  'font-files': {
    title: 'The files of a font mod',
    plain: true,
    code: `My Font Mod/
	modinfo.json
	Data/
		Fonts/
			EmpireAtWar-Medium.ttf
			Arial.ttf`
  },
  'font-dialogs': {
    title: 'Data/XML/GUIDialogs.xml (a part)',
    file: 'GUIDialogs.xml',
    code: `<Push_Button>
	<Name>My Font</Name>  <!-- Data/Fonts/My Font.ttf -->
	<Size>8</Size>
</Push_Button>`
  },
  'font-credit': {
    title: 'modinfo.json',
    code: `{
	"name": "My Font Mod",
	"includes_credit_symbol": true
}`
  },
  'bar-files': {
    title: 'A mod with two command bars',
    plain: true,
    code: `Data/
	Art/
		Models/
			chiss_tactical_controls.alo
			chiss_galactic_controls.alo
		Textures/
			hutt_dashboard_skirmish.dds
			hutt_dashboard_wide.dds
			hutt_reinforcement.dds
			hutt_scan_lines.dds
			hutt_options.tga
			hutt_options_over.tga
			hutt_options_press.tga
			hutt_options_disabled.tga
	XML/
		CommandBarFiles.xml
		Command_Bars_Criminals.xml
		Command_Bars_Chiss.xml`
  },
  'bar-list': {
    title: 'Data/XML/CommandBarFiles.xml',
    file: 'CommandBarFiles.xml',
    code: `<?xml version="1.0"?>
<CommandBar_Files>
	<File>Command_Bars_Criminals.xml</File>
	<File>Command_Bars_Chiss.xml</File>
</CommandBar_Files>`
  },
  'bar-xml': {
    title: 'Data/XML/Command_Bars_Criminals.xml',
    file: 'Command_Bars_Criminals.xml',
    code: `<?xml version="1.0"?>
<CommandBars>
	<CommandBar Name="Hutt_Command_Bar">
		<Faction>Hutts, Black_Sun, Pykes</Faction>

		<!-- the shape of the Underworld with its own art -->
		<Faceplate_Faction>Underworld</Faceplate_Faction>
		<Texture_Skirmish>hutt_dashboard_skirmish.dds</Texture_Skirmish>
		<Texture_Galactic>hutt_dashboard_wide.dds</Texture_Galactic>
		<Texture_Reinforcements>hutt_reinforcement.dds</Texture_Reinforcements>
		<Texture_Radar_Scan>hutt_scan_lines.dds</Texture_Radar_Scan>

		<!-- the options button in battles -->
		<CommandBarComponent Name="b_option_t">
			<Type>TextButton</Type>
			<Icon_Texture_Name>hutt_options.tga</Icon_Texture_Name>
			<Mouse_Over_Texture_Name>hutt_options_over.tga</Mouse_Over_Texture_Name>
			<Selected_Texture_Name>hutt_options_press.tga</Selected_Texture_Name>
			<Disabled_Texture_Name>hutt_options_disabled.tga</Disabled_Texture_Name>
			<Tooltip_Text>TEXT_BUTTON_MAIN_MENU</Tooltip_Text>
			<Mouse_Over_SFX>GUI_Highlight_Mouse_Over</Mouse_Over_SFX>
			<Click_SFX>GUI_Button_Press_2_SFX</Click_SFX>
			<Selected_Alpha>True</Selected_Alpha>
			<Click_Shift>True</Click_Shift>
		</CommandBarComponent>

		<!-- the options button on the galaxy map -->
		<CommandBarComponent Name="b_option_g">
			<Type>TextButton</Type>
			<Icon_Texture_Name>hutt_options.tga</Icon_Texture_Name>
			<Mouse_Over_Texture_Name>hutt_options_over.tga</Mouse_Over_Texture_Name>
			<Selected_Texture_Name>hutt_options_press.tga</Selected_Texture_Name>
			<Disabled_Texture_Name>hutt_options_disabled.tga</Disabled_Texture_Name>
			<Mouse_Over_SFX>GUI_Highlight_Mouse_Over</Mouse_Over_SFX>
			<Click_SFX>GUI_Button_Press_2_SFX</Click_SFX>
			<Selected_Alpha>True</Selected_Alpha>
			<Tooltip_Text>TEXT_BUTTON_MAIN_MENU</Tooltip_Text>
			<Click_Shift>True</Click_Shift>
		</CommandBarComponent>
	</CommandBar>
</CommandBars>`
  },
  'bar-models': {
    title: 'Data/XML/Command_Bars_Chiss.xml',
    file: 'Command_Bars_Chiss.xml',
    code: `<?xml version="1.0"?>
<CommandBars>
	<CommandBar Name="Chiss_Command_Bar">
		<Faction>Chiss</Faction>
		<Tactical_Model_Name>chiss_tactical_controls.alo</Tactical_Model_Name>
		<Galactic_Model_Name>chiss_galactic_controls.alo</Galactic_Model_Name>
	</CommandBar>
</CommandBars>`
  },
  'pilot-list': {
    title: 'Data/XML/BattlefrontPilotFiles.xml',
    file: 'BattlefrontPilotFiles.xml',
    code: `<?xml version="1.0"?>
<Battlefront_Pilot_Files>
	<File>Battlefront_Pilots.xml</File>
</Battlefront_Pilot_Files>`
  },
  'pilot-xml': {
    title: 'Data/XML/Battlefront_Pilots.xml',
    file: 'Battlefront_Pilots.xml',
    code: `<?xml version="1.0"?>
<Battlefront_Pilots>
	<!-- a soldier of the mod -->
	<Battlefront_Pilot Name="Republic_Pilot">
		<Faction>Republic</Faction>
		<Unit>Clone_Trooper</Unit>
	</Battlefront_Pilot>

	<!-- a model that is no unit, with the animations of another -->
	<Battlefront_Pilot Name="Rebel_Pilot">
		<Faction>Rebel, Hutts</Faction>
		<Land_Model_Name>my_pilot.alo</Land_Model_Name>
		<Land_Model_Anim_Override_Name>ri_infantry.alo</Land_Model_Anim_Override_Name>
	</Battlefront_Pilot>
</Battlefront_Pilots>`
  },
  'change-control': {
    title: 'Data/Scripts/Modes/Battlefront_Control.lua (a part)',
    code: `local LAND_RULES = {
	Respawn_Delay = 10,  -- was 5
	Soldier_Hits = 5,    -- was 10
	Grenades = 4         -- was 2
}`
  },
  'cockpit-file': {
    title: 'Data/XML/Cockpits/My_Cockpits.xml',
    code: `<?xml version="1.0"?>
<Cockpits>
	<Cockpit Name="Interceptor">
		<Model>My_Interceptor_Cockpit.alo</Model>
		<Lit>Yes</Lit>
		<Light Script="Cockpits/Lights" />
		<Name_Has>TIE+*INTERCEPTOR*</Name_Has>
		<Screen Mesh="SCREEN_RADAR" Script="Cockpits/Radar" Width="256" Height="256" Rate="10" />
		<Moving_Part Bone="STICK" By="Pitch" Axis="Y" Turn="11 -11" />
		<Moving_Part Bone="STICK" By="Roll" Axis="X" Turn="-14 14" />
	</Cockpit>
	<Cockpit Name="Plain">
		<Model>My_Plain_Cockpit.alo</Model>
		<Default>Yes</Default>
	</Cockpit>
</Cockpits>`
  },
  'cockpit-controls': {
    title: 'Data/XML/Cockpits/My_Cockpits.xml (a part)',
    code: `<Every_Cockpit>
	<Piece Name="STICK" Box="0.35 -0.05 -0.53 0.46 0.05 -0.2" Pivot="0.41 0 -0.5" />
	<Moving_Part Bone="STICK" By="Pitch" Axis="Y" Turn="14 -14" Speed="30" />
	<Moving_Part Bone="STICK" By="Yaw" Axis="X" Turn="-14 14" Speed="30" />
	<Control Bone="STICK" Use="Stick" />
	<Piece Name="BUTTON_1" Box="0.53 0.28 -0.13 0.55 0.3 -0.11" />
	<Control Bone="BUTTON_1" Use="Button" Action="Power_Shields" Label="SHIELDS" Label_At="0 0.06 0" />
	<Piece Name="THROTTLE" From="My_Other_Cockpit.alo" Box="0.14 0.4 -0.28 0.21 0.49 -0.18" At="0.2 0 0" />
	<Moving_Part Bone="THROTTLE" By="Throttle" Axis="X" Slide="-0.05 0.04" Speed="30" />
	<Control Bone="THROTTLE" Use="Throttle" Travel="0.09" />
</Every_Cockpit>`
  },
  'cockpit-light': {
    title: 'Data/Scripts/Cockpits/Lights.lua',
    code: `function Set_Light(Light)
	local state = Flight.Get_State()
	Light.Show_Mesh("LAMP_MISSILE", state.Missile_Warning)
	Light.Show_Mesh("LAMP_HULL", state.Hull < 0.3)
	Light.Set_Value("Power", state.Is_Ionized and 0.3 or 1)
end`
  },
  'main-menu': {
    title: 'Data/XML/Modes/My_Modes.xml',
    code: `<Game_Modes>
	<Game_Mode Name="My_Battle">
		<Text>Battle over Tatooine</Text>
		<Lua_Script>Modes/My_Battle</Lua_Script>
		<Battles>Space</Battles>
		<Direct_Control>Yes</Direct_Control>
		<Main_Menu Label="Battle">My Mod</Main_Menu>
		<Shared_Notes>My_Record</Shared_Notes>
	</Game_Mode>
	<Game_Mode Name="My_Training">
		<Text>Flight training</Text>
		<Lua_Script>Modes/My_Training</Lua_Script>
		<Battles>Space</Battles>
		<Direct_Control>Yes</Direct_Control>
		<Main_Menu Label="Training" At_Once="Yes">My Mod</Main_Menu>
		<Shared_Notes>My_Record</Shared_Notes>
	</Game_Mode>
</Game_Modes>`
  },
  'pilot-views': {
    title: 'In Data/XML/Modes/My_Mode.xml',
    code: `<Flight_Keys>
	<Group Name="Keyboard">
		<Key Label="Mouse" Text="Pitch, yaw and fire" />
		<Key Code="KeyW KeyS" Action="Throttle_Up Throttle_Down" Text="Throttle" />
		<Key Code="KeyA KeyD" Action="Roll_Left Roll_Right" Text="Roll" />
		<Key Code="ShiftLeft" Action="Boost" Label="Shift" />
		<Key Code="KeyE" Action="Nearest_Enemy" />
		<Key Code="KeyC" Action="Change_View" />
		<Key Code="KeyN" Action="Pick_View" Label="N (hold) + 1 to 5" Text="Cameras" />
	</Group>
</Flight_Keys>
<Pilot_Views>
	<View Key="Digit1" Name="Behind" Show="Behind" />
	<View Key="Digit2" Name="Under" At="-0.9 0 -0.4" Tilt="8" />
	<View Key="Digit3" Name="Above" At="-1 0 6.5" Look="Craft" Top="Nose" />
	<View Key="Digit4" Name="Round" At="4 0 0.7" Round="40" />
	<View Key="Digit5" Name="Fly past" At="8 1.2 0.4" Wait="6" />
</Pilot_Views>`
  },
  'flight-keys': {
    title: 'In Data/XML/Modes/My_Mode.xml',
    code: `<Flight_Keys Change_As="My Mod">
	<Group Name="Keyboard">
		<Key Label="Mouse" Text="Pitch and yaw" />
		<Key Code="KeyW KeyS" Action="Throttle_Up Throttle_Down" Text="Throttle" />
		<Key Code="KeyA KeyD" Action="Roll_Left Roll_Right" Text="Roll" />
		<Key Code="ShiftLeft" Action="Boost" Label="Shift" />
		<Key Code="KeyE" Action="Nearest_Enemy" />
		<Key Code="Digit1" Action="Wing_Attack" />
		<Key Code="KeyL" Action="Own_1" Hold="0.6" Text="Leave the craft" />
	</Group>
	<Group Name="Controller">
		<Key Code="Pad_RT" Action="Fire" />
		<Key Code="Pad_LB_A" Action="Throttle_Step" />
	</Group>
</Flight_Keys>`
  },
  headset: {
    title: 'In Data/XML/Modes/My_Mode.xml',
    code: `<Cockpits>My_Cockpits</Cockpits>
<Flight_HUD>Flight_HUD/My_HUD</Flight_HUD>
<Headset HUD="Yes" Screen_Width="3" />
<Flight_Keys>
	<Group Name="Keyboard">
		<Key Label="Mouse" Text="Pitch and yaw" />
		<Key Code="KeyE" Action="Nearest_Enemy" />
	</Group>
	<Group Name="VR controllers" Headset="Yes">
		<Key Label="Right grip (hold)" Text="Turn that hand: pitch and yaw" />
		<Key Code="VR_Right_Trigger" Action="Fire" />
		<Key Code="VR_Left_Trigger" Action="Second_Weapon" />
		<Key Code="VR_Left_Stick" Action="Boost" />
		<Key Code="VR_A" Action="Target_Ahead" />
		<Key Code="VR_B" Action="Nearest_Enemy" />
		<Key Code="VR_Y" Action="Change_View" />
		<Key Code="VR_Grip_A" Action="Wing_Attack" />
		<Key Code="VR_Grip_Stick_Up" Action="Next_Hardpoint" />
	</Group>
</Flight_Keys>`
  },
  'headset-hud': {
    title: 'In Data/Scripts/Flight_HUD/My_HUD.lua',
    code: `function Draw_Headset(Pen)
	local state = Flight.Get_State()
	Pen.Set_Font("Empire At War Bold", 20)
	Pen.Set_Color("#8fe3ff")
	Pen.Draw_Text(state.Name, Pen.Get_Width() / 2, Pen.Get_Height() * 0.8)
	-- only for a pilot who looks ahead
	if state.Gaze and state.Gaze.Ahead > 0.7 then
		Pen.Draw_Text("Hull " .. math.floor(state.Hull * 100), Pen.Get_Width() / 2, Pen.Get_Height() * 0.85)
	end
end`
  },
  'own-key': {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `function On_Flight_Key(player, name, person)
	if name == "Own_1" then
		Pilot.Recall(person)
	end
end`
  },
  'flight-hud': {
    title: 'Data/Scripts/Flight_HUD/My_HUD.lua',
    code: `View.Keep_Part("Reticle")
View.Keep_Part("Warnings")
View.Keep_Part("Controls")

function Draw_HUD(Pen)
	for _, unit in ipairs(View.Get_Units(3000)) do
		Pen.Set_Color(unit.Is_Enemy and "#ff5544" or "#5ef29a")
		Pen.Draw_Circle(unit.X, unit.Y, unit.Is_Target and 16 or 5)
	end
end

function Draw_Panels(Pen)
	local state = Flight.Get_State()
	Pen.Move(24, Pen.Get_Height() - 80)
	Pen.Set_Color("rgba(0, 0, 0, 0.6)")
	Pen.Fill_Box(0, 0, 240, 56)
	Pen.Set_Color("#ffb02e")
	Pen.Write(state.Name, 12, 18, 16, "left", 216)
	Pen.Fill_Box(12, 36, 216 * state.Hull, 8)
	local wave = View.Get_Value("Wave")
	if wave then
		Pen.Write("Wave " .. wave, 0, -16, 16)
	end
end`
  },
  'ground-hud': {
    title: 'Data/Scripts/Ground_HUD/My_HUD.lua',
    code: `View.Keep_Part("Marks")
View.Keep_Part("Aim_Aids")
View.Keep_Part("Scope")
View.Keep_Part("Hints")

function Draw_HUD(Pen)
	local aim = View.Get_Aim()
	if aim.Is_Scoped then
		return
	end
	local gap = math.max(6, aim.Spread)
	Pen.Set_Color(aim.On == "Enemy" and "#ff5544" or "#ffb02e")
	Pen.Set_Line_Width(2)
	Pen.Draw_Circle(aim.X, aim.Y, gap)
	Pen.Fill_Circle(aim.X, aim.Y, 1.5)
end

function Draw_Panels(Pen)
	local state = Soldier.Get_State()
	Pen.Move(24, Pen.Get_Height() - 80)
	Pen.Set_Color("rgba(0, 0, 0, 0.6)")
	Pen.Fill_Box(0, 0, 240, 56)
	Pen.Set_Color("#ffb02e")
	Pen.Write(state.Name, 12, 18, 16, "left", 216)
	Pen.Fill_Box(12, 36, 216 * (state.Vehicle or state).Health, 8)
end`
  },
  'battle-effects': {
    title: 'Data/XML/Modes/My_Mode.xml',
    code: `<Battle_Effects Picture="My_Shots.tga">
	<Explosions Small="P_My_Blast" Large="P_My_Blast_Large" />
	<Shots>
		<Shot Shots="GREEN" Color="0.25 1 0.3" />
		<Shot Shots="MASS_DRIVER" Color="1 0.78 0.4" Length="400" Width="12" Glow="40" Core="16">
			<Muzzle Size="90" Seconds="0.3" />
		</Shot>
		<Hit_Flash Files="MASS_DRIVER" Size="120" Seconds="0.4" Color="1 0.7 0.3" />
	</Shots>
	<Hull_Marks>
		<Hull_Mark Shots="TORPEDO" Size="60" />
	</Hull_Marks>
	<Damaged_Craft Smoke="P_My_Smoke" Smoke_Below="0.5" />
	<Broken_Craft Wings="Yes" />
	<Craft_Blasts>
		<Craft Types="BOMBER, Y-WING" Blasts="4" />
		<Craft Types="DROID" Sparks="26" Arc_Color="0.45 0.7 1" />
	</Craft_Blasts>
	<Engine_Glow Color="0.6 0.9 1">
		<Craft Types="X-WING" Color="1 0.56 0.62" />
		<Craft Types="TIE_FIGHTER" Engines="-3 0.5 0" />
	</Engine_Glow>
</Battle_Effects>
<Battle_Music>Battle_Music/My_Music</Battle_Music>`
  },
  portals: {
    title: 'In <Battle_Effects>',
    code: `<Portals>
	<Portal Factions="REBEL" Color="0.3 0.78 1" />
	<Portal Factions="EMPIRE" Color="0.62 0.5 1" Rim="0.2" Deep_Color="0.1 0.13 0.42" />
</Portals>`
  },
  'engine-flames': {
    title: 'In <Battle_Effects>',
    code: `<Engine_Flames Color="0.55 0.8 1" Boost_Length="3">
	<Craft Types="X-WING" Color="1 0.4 0.46" />
	<Craft Types="TIE_FIGHTER" Color="1 0.2 0.13" Length="0" Boost_Glow="0.9" Engines="-3 0.5 0 0.8" />
</Engine_Flames>`
  },
  'distant-battle': {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `function On_Battle_Start()
	HUD.Show_Distant_Battle({
		Sides = {
			{ Player = Find_Player("Empire"), Ships = { { "Star_Destroyer", 4 }, "Acclamator_Assault_Ship" } },
			{ Player = Find_Player("Rebel"), Ships = { "Calamari_Cruiser", "Nebulon_B_Frigate" } }
		}
	})
	HUD.Speak("Battle_Begins")
end`
  },
  'battle-ground': {
    title: 'Data/XML/Grounds/My_Grounds.xml',
    code: `<Grounds Spread="2" Height="2" Ceiling="1100">
	<Ground Map="_MP_LAND_GEONOSIS" />
	<Ground Map="_MP_LAND_ENDOR" Height="1.5" />
</Grounds>`
  },
  'battle-ground-weather': {
    title: 'Data/XML/Grounds/My_Grounds.xml',
    code: `<Grounds Spread="2" Height="2" Ceiling="1100" Falling_Craft="Yes">
	<Ground_Look>
		<Air Haze="1" Streaks="1" />
		<Land_Sky Clouds="1" Glow="1" />
		<Sharper_Pictures Most="1024" />
		<Plants Fuller="1" Sway="1" Bend="1" />
		<Cliffs Relief="1" Ledges="0.6" />
		<Foot_Shade Strength="1" />
		<Shore Wet="1" Foam="1" />
		<Water_Weather Rain="1" Snow="1" Dust="1" />
		<Low_Dust />
	</Ground_Look>
	<Ground_Look Lands="Desert Volcanic" Sun="1.5" Haze="1800, 14000" />
	<Weathers Setting="Weather">
		<Weather Value="1" Name="Clear" />
		<Weather Value="2" Name="Rain" Scenario="Rain_Constant" Lands="Temperate Forest Swamp Urban" Wet="1" Sight="1400" Missile_Range="0.8" Sky="0.42 0.47 0.52" Sun="0.2" Haze="0.35" />
		<Weather Value="3" Name="Sandstorm" Scenario="Sandstorm_Constant" Lands="Desert" Wind="0.8" Gusts="0.5" Sight="1000" Missile_Range="0.6" Sky="0.7 0.56 0.39" Sun="0.42" Haze="0.45" />
	</Weathers>
	<Ground Map="_MP_LAND_GEONOSIS" />
	<Ground Map="_MP_LAND_ENDOR" Height="1.5" />
</Grounds>`
  },
  'battle-ground-mode': {
    title: 'In Data/XML/Modes/My_Mode.xml',
    code: `<Battle_Ground File="My_Grounds" Setting="Place" Value="2" />
<Tweaks_Page Name="My Mode">
	<Group Name="Battlefield">
		<Setting Name="Place" Label="Battlefield" Type="Choice" Choices="Space, Land" Default="Land" />
		<Setting Name="Weather" Label="Weather over land" Type="Choice" Choices="Clear, Rain, Sandstorm" Default="Rain" />
		<Setting Name="Time_Of_Day" Label="Time of day over land" Type="Choice" Choices="Random, Day, Night" Random="2 3" />
	</Group>
</Tweaks_Page>`
  },
  'made-ground': {
    title: 'Data/XML/Grounds/My_Grounds.xml',
    code: `<Grounds Ceiling="1100">
	<Times Setting="Time_Of_Day">
		<Time Value="2" Name="Day" />
		<Time Value="3" Name="Night" />
	</Times>
	<Lamps Names="Windows Signs" />
	<Ground Map="MY_CITY" Made="Yes" Not_Solid="My_Lamp">
		<Light Time="Day" Lamps="Windows:0 Signs:0.5" />
		<Light Time="Night" Haze="1500 9000">
			<Depths From="0" To="-600" Haze="0.05 0.14 0.16" />
			<Air>
				<Layer Height="70" Spread="120" Hides_At="4000" Color="0.11 0.09 0.13" />
				<Layer Height="-250" Spread="95" Hides_At="1200" Color="0.16 0.14 0.15" Patches="0.5" Drift="6" />
			</Air>
		</Light>
		<Prop_Look Type="My_Gate" Animation="Deploy" Tint="0.8 0.85 1" />
		<Prop_Far Type="My_Tower" Model="My_Tower_Far" From="1600" Seen="9000" />
		<Lane Models="My_Speeder My_Truck" Speed="74" Gap="90" Round="260">
			<Point>-9000, -600, 120</Point>
			<Point>800, -600, 120</Point>
			<Point>800, 9000, 200</Point>
		</Lane>
	</Ground>
</Grounds>`
  },
  'battle-ground-country': {
    title: 'Data/XML/Grounds/My_Grounds.xml',
    code: `<Grounds Ceiling="1100">
	<Ground Map="MY_FOREST" Made="Yes">
		<Country Mountains="No">
			<Region Land="Wood" Share="3" Trees="1" Clearings="0" Things="My_Tree My_Fern" Layers="My_Moss" />
			<Region Land="Ridge" Share="1" />
		</Country>
	</Ground>
</Grounds>`
  },
  'lamp-shader': {
    title: 'Data/Art/Shaders/My_Lamps.fx',
    code: `// Walls with lamps in two groups, wet in the rain
string _ALAMO_RENDER_PHASE = "Opaque";
string _ALAMO_VERTEX_TYPE = "alD3dVertNU2";
float4x4 toScreen : WORLDVIEWPROJECTION;
float4 sunWay : DIR_LIGHT_OBJ_VEC_0;
float4 sunColor : DIR_LIGHT_DIFFUSE_0;
float4 shade : GLOBAL_AMBIENT;
float4 lamps[4] : MAP_LAMPS = {float4(1, 1, 1, 1), float4(1, 1, 1, 1), float4(1, 1, 1, 1), float4(1, 1, 1, 1)};
float wetness : MAP_WETNESS = 0;

void corners(float4 place : POSITION, float3 normal : NORMAL, float2 uv : TEXCOORD0,
             out float4 screen : POSITION, out float4 light : COLOR0, out float2 spot : TEXCOORD0) {
  screen = mul(place, toScreen);
  light = float4(0.5 * (sunColor.rgb * max(0, dot(normal, sunWay.xyz)) + shade.rgb), 1);
  spot = uv;
}

float4 dots(float4 light : COLOR0, float2 spot : TEXCOORD0) : COLOR {
  float2 pane = abs(frac(spot * 6) - 0.5);
  float isLamp = step(max(pane.x, pane.y), 0.25);
  // windows in the lower half, the first group, and signs in the upper half, the second
  float3 lamp = spot.y > 0.5 ? float3(1, 0.7, 0.3) * lamps[0].x : float3(0.2, 0.8, 1) * lamps[0].y;
  float3 wall = light.rgb * lerp(1, float3(0.35, 0.42, 0.55), wetness);
  return float4(lerp(wall, lamp, isLamp), 1);
}

technique t {
  pass p {
    VertexShader = compile vs_2_0 corners();
    PixelShader = compile ps_2_0 dots();
    ZEnable = true;
    ZWriteEnable = true;
    AlphaBlendEnable = false;
  }
}`,
    plain: true
  },
  'made-ground-script': {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `function On_Battle_Start()
	local owner = Find_Player("Empire")
	for _, place in ipairs(Ground.Get_Markers("My_Gun") or {}) do
		Ground.Place_Building("E_Ground_Turbolaser_Tower", owner, place.Position, place.Facing, { Hull = 1500 })
	end
	if Ground.Get_Time_Of_Day() == "Night" then
		Battle.Message("They cannot see you well in the dark.")
	end
end`
  },
  'battle-clouds': {
    title: 'Data/XML/Grounds/My_Grounds.xml',
    code: `<Grounds Spread="2" Height="2" Ceiling="1100">
	<Clouds />
	<Weathers Setting="Weather">
		<Weather Value="1" Name="Fair" />
		<Weather Value="2" Name="Rain" Scenario="Rain_Constant" Sky="0.4 0.45 0.5" Sun="0.35" Haze="0.4">
			<Clouds Kind="Ceiling" Lock_Time="2.5" Missile_Cone="0.4" Missile_Looks="0.5" />
		</Weather>
	</Weathers>
	<Ground Map="_MP_LAND_GEONOSIS">
		<Clouds Cover="0.15" Foot="600, 1400" />
	</Ground>
	<Ground Map="_MP_LAND_ENDOR" />
</Grounds>`
  },
  'ground-ways': {
    title: 'Data/XML/Grounds/Ways/My_Ways.xml',
    code: `<Ways>
	<Way Name="Canyon" Width="140" Height="90" Round="200">
		<Point>-1800, 200, 80</Point>
		<Point>-600, 200, 80</Point>
		<Point>300, 900, 110</Point>
		<Point>1100, 900, 110</Point>
	</Way>
	<Way Name="Tunnel" Width="110" Height="50" Covered="Yes" Follow="Yes">
		<Point>1100, 900, 110</Point>
		<Point>2000, 400, 60</Point>
	</Way>
</Ways>`
  },
  'battle-ground-script': {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `local tower

function On_Battle_Start()
	if not Ground.Is_On() then
		return
	end
	local owner = Find_Player("Empire")
	local name = Ground.Find_Building({ Models = { "eb_aaturret" }, Like = "Anti_Aircraft_Turret", Player = owner })
	if not name then
		return
	end
	local place = Ground.Find_Place({ Around = Create_Position(1500, 0, 0), Within = 500, Room = 120 })
	tower = Ground.Place_Building(name, owner, place, 180, { Size = 90, Level = 110, Hull = 1500 })
	if tower then
		Ground.Set_Guns(tower, { Reach = 1500, Damage = 5 })
	end
end`
  },
  'ground-water': {
    title: 'Data/XML/Grounds/My_Grounds.xml',
    code: `<Grounds Spread="2" Height="2">
	<Ground Map="My_Coast">
		<Waves Solid="Yes" Foam="1" Wind="0.5" Calm_Depth="8" Full_Depth="40">
			<Wave Height="12" Length="420" Direction="20" Sharpness="0.5" />
			<Wave Height="5" Length="240" Direction="65" />
		</Waves>
		<Water_Contact Types="Shuttle, Transport" Does="Float" Deadly="0.5" Steep="35" />
		<Water_Contact Types="Bomber" Does="Bounce" Damage="0.1" />
	</Ground>
</Grounds>`
  },
  'ground-water-script': {
    title: 'Data/Scripts/Modes/My_Rescue.lua',
    code: `-- The tide comes in, and a shuttle that lies on the water by the wreck takes its crew on board
local wreck = Create_Position(2400, -600, 0)
local shuttles = {}

function On_Battle_Start()
	if Ground.Get_Water_Level() then
		Ground.Set_Water_Level(Ground.Get_Water_Level() + 30, 240)
		Ground.Set_Waves(1.5, 240)
	end
end

function On_Water_Touched(unit, person, speed, position)
	if unit.Get_Distance(wreck) < 400 then
		shuttles[unit] = Battle.Get_Time()
	end
end

function On_Water_Left(unit)
	shuttles[unit] = nil
end

function On_Update()
	for unit, since in pairs(shuttles) do
		if Ground.Is_On_Water(unit) and Battle.Get_Time() > since + 5 then
			shuttles[unit] = nil
			Battle.Message("The crew is on board")
		end
	end
end`
  },
  cruising: {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `function On_Battle_Start()
	Control.Set_Rule("Cruise_Speed", 2)
	Control.Set_Rule("Cruise_Fastest", 600)
	if Ground.Is_On() then
		-- over land ways are shorter and bend more, so it builds up sooner and holds through harder turns
		Control.Set_Rule("Cruise_Build", 1)
		Control.Set_Rule("Cruise_Turn", 0.85)
	end
	Control.Set_Craft("Y-Wing_Squadron", { Cruise = 1.5 })
	Control.Set_Craft("TIE_Bomber_Squadron", { Cruise = 1 })
end`
  },
  'craft-handling': {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `function On_Battle_Start()
	-- a light craft is at full speed soon, a heavy one takes its time
	Control.Set_Craft("TIE_Interceptor_Squadron", { Speed = 235, Pickup = 1.9, Boost_Size = 0.9 })
	Control.Set_Craft("Rebel_X-Wing_Squadron", { Speed = 180, Pickup = 2.6 })
	Control.Set_Craft("TIE_Bomber_Squadron", { Speed = 159, Pickup = 3.8, Boost_Size = 0.75 })
	-- and who never lets up waits three times as long for the next boost
	Control.Set_Rule("Boost_Refill_Throttle", 0.33)
	Control.Set_Rule("Boost_Restart", 0.25)
end`
  },
  'aim-help': {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `function On_Battle_Start()
	-- in a crowded battle pilots fire at whoever crosses their sights
	Control.Set_Rule("Aim_Help", 4.3)
	Control.Set_Rule("Aim_Help_Unmarked", 5)
	Control.Set_Rule("Aim_Help_Reach", 2200)
end`
  },
  'chase-camera': {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `function On_Battle_Start()
	Control.Set_Chase_Camera({
		-- comes round a little late, and a fast craft is harder to keep up with
		Follow = 8, Follow_Boost = 6,
		Trail_Turn = 7, Trail_Climb = 4.5,
		Trail_Speed = 0.4, Trail_From = 60, Trail_To = 280,
		-- leans and slides into a turn
		Lean = 8, Slide = 0.15, Slide_Climb = -0.04,
		Bank = 0.55, Bank_Most = 45,
		Look_Ahead = 600,
		-- a narrow lens from further off shows a small craft large, and widens with speed
		Lens = 40, Lens_Throttle = 5, Lens_Gain = 4, Lens_Boost = 3, Lens_Cruise = 5, Lens_Pace = 11,
		Distance = 1.9, Distance_Least = 58, Distance_Boost = 0.15, Height = 0.2
	})
	-- a heavy craft that hardly leans, and a tall one that needs more room
	Control.Set_Chase_Camera({ Lean = 3, Bank = 0.3 }, "Y-Wing_Squadron")
	Control.Set_Chase_Camera({ Distance_Least = 130 }, "Slave_I")
end`
  },
  'kept-runs': {
    title: 'Data/Scripts/Modes/My_Patrol.lua',
    code: `-- Shows each pilot the patrol they flew last time, and keeps the new one when they are back at the station
function On_Battle_Start()
	Gates.Set("Station", Create_Position(0, 0, 0), { Radius = 600 })
	Runs.Show("Last patrol", { Opacity = 0.3 })
end

function On_Gate_Passed(name, craft, person)
	if not person then
		return
	end
	if (Runs.Get_Time(craft) or 0) > 60 then
		Runs.Keep("Last patrol", craft)
	end
	Runs.Record(craft)
end`
  },
  'true-sizes': {
    title: 'Data/XML/Sizes/My_Sizes.xml',
    code: `<True_Sizes Units_Per_Metre="1.5" Full_Size_Map="9000" Other_Ships="2">
	<Ship Length="1600" Types="Star_Destroyer" />
	<Ship Length="300" Types="Nebulon_B_Frigate" />
	<Craft Length="12.5" Models="RV_XWing" />
	<Craft_Hits Least="14" Most="26" />
	<Ship_Shots>
		<Shot Shots="TURBOLASER" Size="1" />
	</Ship_Shots>
</True_Sizes>`
  },
  'space-fields': {
    title: 'In Data/XML/Modes/My_Mode.xml',
    code: `<Space_Fields Height="Yes" />
<Flight_HUD>Flight_HUD/My_HUD</Flight_HUD>`
  },
  'space-fields-clouds': {
    title: 'In Data/XML/Modes/My_Mode.xml',
    code: `<Space_Fields Height="Yes">
	<Solid_Cloud Kind="Nebula" />
	<Solid_Cloud Kind="Ion_Storm" Color="0.4 0.7 1" Brightness="1.2" />
	<Rocks Small="1" Steady="Yes" />
</Space_Fields>`
  },
  'space-sky': {
    title: 'In Data/XML/Modes/My_Mode.xml',
    code: `<Space_Sky Stars="1.2" Depth="1" />
<Map_Objects Planet="Low" />`
  },
  'space-fields-hud': {
    title: 'Data/Scripts/Flight_HUD/My_HUD.lua',
    code: `for _, part in ipairs({ "Reticle", "Marks", "Status", "Warnings" }) do
	View.Keep_Part(part)
end

function Draw_Panels(Pen)
	local craft = Flight.Get_State()
	local text = craft.Is_In_Ion_Storm and "Ion storm: no shields" or craft.Is_In_Nebula and "Nebula: no abilities"
	if text then
		Pen.Set_Color("#ffb02e")
		Pen.Write(text, Pen.Get_Width() / 2, 120, 18, "center")
	end
end`
  },
  'pilot-abilities': {
    title: 'Data/XML/Pilot_Abilities/My_Abilities.xml',
    code: `<Pilot_Abilities Spare="Rapid_Fire" Off="TRACTOR_BEAM">
	<Ability Name="Rapid_Fire" Type="POWER_TO_WEAPONS" Text="Rapid Fire" Act="Boost" Seconds="8" Recharge="60" Gun_Rate="1.6">
		<Use Enemy_Within="1200" />
		<Look Kind="Glow" On="Guns" Size="0.6" Color="1 0.3 0.1" />
		<Look Kind="Hull" Shader="My_Skin.fx" Color="1 0.3 0.1" Seconds="0.5" />
	</Ability>
	<Ability Name="Grip" Text="Grip" Act="Hold" Seconds="4" Recharge="75" Range="900" Cone="35" Craft_Only="Yes" Target_Speed="0.5">
		<Warning Text="HELD" Way_Out="GET BEHIND IT" Color="0.4 0.7 1" />
		<Sound At="Start" Event="MY_HUM" />
		<Use Craft_Only="Yes" Enemy_Within="800" Aim_Within="25" />
		<Look Kind="Strands" Count="4" Width="0.3" Color="0.4 0.7 1" />
	</Ability>
	<Heroes>
		<Hero Types="Red_Squadron" Abilities="Grip Rapid_Fire" />
		<Hero Types="Millennium_Falcon" />
	</Heroes>
</Pilot_Abilities>`
  },
  'made-sounds': {
    title: 'Data/XML/Made_Sounds/My_Sounds.xml',
    code: `<Made_Sounds>
	<Made_Sound Name="MY_HUM" Seconds="3" Volume="60" Distance="260">
		<Tone Shape="Sine" Pitch="120" Rise="0.2" Fade="0.3" Tremble="4" />
		<Tone Shape="Hiss" Pitch="900" Level="0.4" Swell="1" />
	</Made_Sound>
</Made_Sounds>`
  },
  'computer-pilots': {
    title: 'Data/XML/Pilots/My_Pilots.xml',
    code: `<Computer_Pilots>
	<Level Name="Rookie">
		<Reaction>2.4</Reaction>
		<Turn>0.7</Turn>
		<Sights>6</Sights>
		<Most_On_Person>1</Most_On_Person>
	</Level>
	<Level Name="Ace" Like="Rookie">
		<Reaction>0.4</Reaction>
		<Turn>1</Turn>
		<Teamwork>0.8</Teamwork>
		<Most_On_Person>3</Most_On_Person>
	</Level>
</Computer_Pilots>`
  },
  'pilot-levels': {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `function On_Battle_Start()
	Control.Set_Pilots(Find_Player("Empire"), "Ace")
	Control.Set_Pilots(Find_Player("Rebel"), "Rookie")
end`
  },
  'moving-scene': {
    title: 'Data/Scripts/Modes/My_Mode.lua',
    code: `function On_Battle_Start()
	HUD.Set_View("Along_The_Hull", { {
		From = { Ahead = -1, Beside = 0.4, Up = 0.2 }, To = { Ahead = 0.5, Beside = 0.5, Up = 0.2 },
		Look = { Ahead = 0.3 }, Look_To = { Ahead = 1 }, Lens = { 48, 42 }, Follows = true
	} })
	HUD.Set_View("Beside", { { From = { Ahead = 3, Across = 3, Up = 1 }, Look = { Ahead = 0 }, Follows = true } })
	local ship = Fleet.Bring_In("Star_Destroyer", Find_Player("Empire"), Create_Position(0, 0, 0))
	HUD.Show_Scene("The fleet is here", { At = ship, Length = 7, Shake = true, Shots = {
		{ At = ship, Views = { "Along_The_Hull" }, Length = 4 },
		{ Craft = "Own", Views = { "Beside" }, Length = 3 }
	} })
end`
  },
  'voices': {
    title: 'Data/XML/Modes/My_Mode.xml',
    code: `<Voices>
	<Officers Names="RHD EHD UHD" Lines="Reinforcements_Enroute_SFXEvent" />
	<Voice When="Arrival" Lines="SFXEvent_Select" />
	<Voice When="Lost" Lines="SFXEvent_Unit_Lost *_Unit_Destroyed" />
	<Voice When="Tailed" Lines="GUI_Enemy_Fleet_Alarm" Volume="50" After="1.5" Every="15" />
	<Voice When="Battle_Begins" Lines="*_Enemy_Fleet" />
</Voices>`
  },
  'battle-music': {
    title: 'Data/Scripts/Battle_Music/My_Music.lua',
    code: `local part

function Update_Music()
	local state = Music.Get_State()
	local wanted = state.Is_Choosing and "Ambient" or "Battle"
	if wanted ~= part then
		part = wanted
		Music.Play(Music.Get_Files(state.Faction, wanted), { Fade = 2 })
	end
end

function On_Resume()
	part = nil
end`
  },
  'score-screen': {
    title: 'Data/Scripts/Score_Screen/My_Scores.lua',
    code: `local function Draw_Table(Pen, title)
	Pen.Set_Color("rgba(0, 0, 0, 0.7)")
	Pen.Fill_Box(0, 0, Pen.Get_Width(), Pen.Get_Height())
	Pen.Set_Color("white")
	Pen.Write(title, 60, 70, 30)
	for rank, pilot in ipairs(Score_Screen.Get_Pilots()) do
		Pen.Set_Color(pilot.Is_Own_Side and "#7ac8ff" or "#ff8566")
		Pen.Write(rank .. "  " .. pilot.Name, 60, 90 + rank * 20, 15)
		Pen.Write(pilot.Kills .. " kills, " .. pilot.Score .. " points", 300, 90 + rank * 20, 15)
	end
end

function Draw_Scores(Pen)
	Draw_Table(Pen, "Scores")
end

function Draw_Result(Pen)
	local state = Score_Screen.Get_State()
	Draw_Table(Pen, state.Is_Won and "Victory" or "Defeat")
	for _, card in ipairs(Score_Screen.Get_Cards()) do
		local top = 100 + (card.Number - 1) * 150
		Pen.Mark_Area("Map_" .. card.Number, 560, top, 220, 140)
		Pen.Draw_Map(card.Number, 560, top, 220, 110)
		Pen.Set_Color(state.Vote == card.Number and "#5ee06e" or "white")
		Pen.Write(card.Name .. ": " .. card.Votes, 560, top + 130, 15)
	end
	Pen.Set_Color("white")
	Pen.Write("Next battle in " .. state.Left, 560, 70, 18)
	Pen.Mark_Area("Leave", 560, 550, 220, 30)
	Pen.Write("Leave", 560, 570, 18)
end

function On_Press(name)
	local _, _, number = string.find(name, "Map_(%d+)")
	if number then
		Score_Screen.Vote(tonumber(number))
	else
		Score_Screen.Leave()
	end
end`
  },
  'deploy-screen': {
    title: 'Data/Scripts/Deploy_Screen/My_Hangar.lua',
    code: `local ROW = 48

function Draw_Deploy(Pen)
	local state = Deploy_Screen.Get_State()
	Pen.Set_Font("Game")
	Pen.Clear("rgba(0, 0, 0, 0.7)")
	Pen.Move(60, 60)
	Pen.Set_Color("#ffb02e")
	Pen.Write("Points: " .. state.Points, 0, 0, 20)
	for number, craft in ipairs(Deploy_Screen.Get_Craft()) do
		local y = number * ROW
		Pen.Mark_Area("Craft_" .. number, 0, y, 360, ROW - 4)
		Pen.Set_Color(number == state.Selected and "#6a5418" or "#1c190f")
		Pen.Fill_Box(0, y, 360, ROW - 4)
		if craft.Icon then
			Pen.Draw_Icon(craft.Icon, 4, y + 4, 36, 36)
		end
		Pen.Set_Color(craft.Is_Ready and "#ffffff" or "#807860")
		Pen.Write(craft.Name, 52, y + 28, 16, "left", 220)
		Pen.Write(craft.Price, 348, y + 28, 16, "right")
	end
end

-- The first click chooses a craft and the second launches it.
function On_Press(name)
	local _, _, number = string.find(name, "Craft_(%d+)")
	if tonumber(number) == Deploy_Screen.Get_State().Selected then
		Deploy_Screen.Launch()
	else
		Deploy_Screen.Select(tonumber(number))
	end
end`
  },
  'setup-screen': {
    title: 'Data/Scripts/Setup_Screen/My_Setup.lua',
    code: `local ROW = 40
local first = 1

local function Button(Pen, name, text, x, y, width)
	Pen.Set_Color(Setup_Screen.Get_State().Pointer == name and "#6a5418" or "#1c190f")
	Pen.Fill_Box(x, y, width, ROW - 4)
	Pen.Mark_Area(name, x, y, width, ROW - 4)
	Pen.Set_Color("#ffffff")
	Pen.Write(text, x + 12, y + 24, 16, "left", width - 24)
end

function Draw_Setup(Pen)
	local state = Setup_Screen.Get_State()
	Pen.Set_Font("Game")
	Pen.Clear("#0a0905")
	if not state.Is_Battle then
		local maps = Setup_Screen.Get_Maps()
		first = math.max(1, math.min(first, table.getn(maps) - 9))
		for row = 0, 9 do
			local map = maps[first + row]
			if map then
				Button(Pen, "Map_" .. map.Map, (map.Map == state.Map and "> " or "") .. map.Name, 60, 60 + row * ROW, 320)
			end
		end
		if state.Map then
			Pen.Draw_Map(state.Map, 420, 60, 400, 400)
		end
		Button(Pen, "Start", state.Is_Host and "Start" or state.Is_Ready and "Not ready" or "Ready", 60, 500, 320)
	end
	for row, setting in ipairs(Setup_Screen.Get_Settings()) do
		local value = setting.Text or (setting.Value and "On" or "Off")
		Button(Pen, "Setting_" .. setting.Name, setting.Label .. ": " .. value, 860, 20 + row * ROW, 360)
	end
	Button(Pen, "Leave", "Back", 60, 540, 320)
	Pen.Set_Color("#ff6a5a")
	Pen.Write(state.Problem or "", 60, 610, 16)
end

function On_Wheel(steps)
	first = first + steps
end

-- A click on a setting goes on to its next value.
local function Change(name)
	for _, setting in ipairs(Setup_Screen.Get_Settings()) do
		if setting.Name == name then
			if setting.Kind == "Toggle" then
				Setup_Screen.Set_Setting(name, not setting.Value)
			else
				local value = setting.Value + setting.Step
				Setup_Screen.Set_Setting(name, value > setting.Max and setting.Min or value)
			end
		end
	end
end

function On_Press(name)
	local _, _, map = string.find(name, "^Map_(.+)")
	local _, _, setting = string.find(name, "^Setting_(.+)")
	if map then
		Setup_Screen.Choose_Map(map)
	elseif setting then
		Change(setting)
	elseif name == "Start" then
		Setup_Screen.Start()
	elseif name == "Leave" then
		Setup_Screen.Leave()
	end
end`
  },
  'cockpit-screen': {
    title: 'Data/Scripts/Cockpits/Radar.lua',
    code: `RANGE = 2000

function Draw_Screen(Pen)
	Pen.Clear("#080806")
	Pen.Move(128, 128)
	Pen.Set_Color("#ffb02e")
	Pen.Draw_Circle(0, 0, 110)
	for _, contact in ipairs(Flight.Get_Contacts(RANGE)) do
		Pen.Set_Color(contact.Is_Enemy and "#ff5544" or "#5ef29a")
		Pen.Fill_Circle(contact.Right / RANGE * 110, -contact.Ahead / RANGE * 110, contact.Is_Target and 7 or 4)
	end
	local target = Flight.Get_State().Target
	if target then
		Pen.Set_Color("#ffffff")
		Pen.Write(target.Name, 0, 120, 16, "center", 240)
	end
end`
  },
  screen: {
    title: 'A panel with a button',
    code: `local wave = 1

local function Close_Panel()
	Screen.Hide("Waves")
end

local function Next_Wave()
	wave = wave + 1
	Draw_Panel()
end

function Draw_Panel()
	Screen.Show("Waves", {
		Frame = "Pane", Title = "Waves", On_Close = Close_Panel,
		{ Type = "Text", Text = "Wave " .. wave },
		{ Type = "Row",
			{ Type = "Button", Text = "Next wave", On_Click = Next_Wave },
			{ Type = "Button", Text = "Close", On_Click = Close_Panel },
		},
	})
end

function On_Battle_Start()
	Draw_Panel()
end

function On_Battle_Loaded()
	Draw_Panel()
end`
  },
  control: {
    title: 'A small script with Direct_Control',
    code: `function Definitions()
	ServiceRate = 1
end

function On_Battle_Start()
	for _, player in pairs(Battle.Get_Players()) do
		Reinforcements.Set(player, 100)
	end
	Control.Set_Rule("Respawn_Delay", 10)
	Control.Allow("Vehicle", false)
	HUD.Set_Label("Objective", "Bring the enemy down to zero")
end

function On_Casualty(player, kind)
	Reinforcements.Take(player, 1)
end

function On_Update()
	for _, player in pairs(Battle.Get_Players()) do
		if Reinforcements.Get(player) <= 0 and Reinforcements.Count_Forces(player) == 0 then
			Battle.Defeat(player)
		end
	end
end`
  }
};

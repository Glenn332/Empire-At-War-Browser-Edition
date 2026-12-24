-- Spoils of War: each planet you capture pays credits at once, or tribute every cycle as long as you hold it.
-- Galaxy, HUD and Screen are there for every script of the galaxy map, next to the game's own Lua functions.

-- Values like these are saved with the conquest.
local tribute = {} -- credits a cycle, by the name of the planet
local waiting = {} -- by faction: captured planets the player has not decided about

-- Tribute ends when the planet is lost.
local function Total(player)
	local total = 0
	for name, credits in pairs(tribute) do
		if FindPlanet(name).Get_Owner() == player then
			total = total + credits
		end
	end
	return total
end

-- With Player, a text or a panel is only for that player. In multiplayer everyone has their own.
local function Draw(player)
	local id = "tribute" .. player.Get_Faction_Name()
	local total = Total(player)
	if total > 0 then
		HUD.Text(id, "Tribute " .. total .. " each cycle", 0.98, 0.2, { Align = "right", Player = player })
	else
		HUD.Remove(id)
	end
end

local Ask

-- Screen.Get_Player() is the player who clicked.
local function Next_Planet()
	return table.remove(waiting[Screen.Get_Player().Get_Faction_Name()], 1)
end

local function Take_Credits()
	local player = Screen.Get_Player()
	Next_Planet()
	player.Give_Money(Galaxy.Get_Setting("Reward"))
	Ask(player)
end

local function Take_Tribute()
	local player = Screen.Get_Player()
	local planet = Next_Planet()
	tribute[planet.Get_Type().Get_Name()] = Galaxy.Get_Setting("Tribute")
	Draw(player)
	Ask(player)
end

-- Asks about the first planet that waits. Closing the panel takes the credits.
Ask = function(player)
	local planets = waiting[player.Get_Faction_Name()]
	local planet = planets and planets[1]
	if not planet then
		Screen.Hide("Spoils", player)
		return
	end
	Screen.Show("Spoils", {
		Player = player,
		Title = Galaxy.Get_Planet_Name(planet) .. " is yours",
		On_Close = Take_Credits,
		{ Type = "Text", Text = "What do you ask of the planet?" },
		{ Type = "Button", Text = "Take " .. Galaxy.Get_Setting("Reward") .. " credits now", On_Click = Take_Credits },
		{ Type = "Button", Text = "Ask " .. Galaxy.Get_Setting("Tribute") .. " credits each cycle", On_Click = Take_Tribute }
	})
end

function On_Planet_Captured(planet, player, former)
	tribute[planet.Get_Type().Get_Name()] = nil
	if player.Is_Human() then
		local name = player.Get_Faction_Name()
		waiting[name] = waiting[name] or {}
		table.insert(waiting[name], planet)
		Ask(player)
	end
	for index, other in pairs(Galaxy.Get_Players()) do
		Draw(other)
	end
end

function On_New_Cycle(cycle)
	for index, player in pairs(Galaxy.Get_Players()) do
		local total = Total(player)
		if total > 0 then
			player.Give_Money(total)
		end
	end
end

-- The HUD is saved, a panel is not.
function On_Galaxy_Loaded()
	for index, player in pairs(Galaxy.Get_Players()) do
		Ask(player)
	end
end

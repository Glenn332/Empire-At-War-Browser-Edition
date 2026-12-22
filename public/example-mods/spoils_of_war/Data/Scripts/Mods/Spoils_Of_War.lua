-- Spoils of War: each planet you capture pays credits at once, or tribute every cycle as long as you hold it.
-- Galaxy, HUD and Screen are there for every script of the galaxy map, next to the game's own Lua functions.

-- Values like these are saved with the conquest.
local tribute = {} -- credits a cycle, by the name of the planet
local waiting = {} -- captured planets the player has not decided about

local function Me()
	return Find_Player("local")
end

-- Tribute ends when the planet is lost.
local function Total()
	local total = 0
	for name, credits in pairs(tribute) do
		if FindPlanet(name).Get_Owner() == Me() then
			total = total + credits
		end
	end
	return total
end

local function Draw()
	local total = Total()
	if total > 0 then
		HUD.Text("tribute", "Tribute " .. total .. " each cycle", 0.98, 0.2, { Align = "right" })
	else
		HUD.Remove("tribute")
	end
end

local Ask

local function Take_Credits()
	table.remove(waiting, 1)
	Me().Give_Money(Galaxy.Get_Setting("Reward"))
	Ask()
end

local function Take_Tribute()
	local planet = table.remove(waiting, 1)
	tribute[planet.Get_Type().Get_Name()] = Galaxy.Get_Setting("Tribute")
	Draw()
	Ask()
end

-- Asks about the first planet that waits. Closing the panel takes the credits.
Ask = function()
	local planet = waiting[1]
	if not planet then
		Screen.Hide("Spoils")
		return
	end
	Screen.Show("Spoils", {
		Title = Galaxy.Get_Planet_Name(planet) .. " is yours",
		On_Close = Take_Credits,
		{ Type = "Text", Text = "What do you ask of the planet?" },
		{ Type = "Button", Text = "Take " .. Galaxy.Get_Setting("Reward") .. " credits now", On_Click = Take_Credits },
		{ Type = "Button", Text = "Ask " .. Galaxy.Get_Setting("Tribute") .. " credits each cycle", On_Click = Take_Tribute }
	})
end

function On_Planet_Captured(planet, player, former)
	if player == Me() then
		table.insert(waiting, planet)
		Ask()
	end
	Draw()
end

function On_New_Cycle(cycle)
	local total = Total()
	if total > 0 then
		Me().Give_Money(total)
	end
end

-- The HUD is saved, a panel is not.
function On_Galaxy_Loaded()
	Ask()
end

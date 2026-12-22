-- Kill Counter: shows how many units you destroyed and lost, in every battle.
-- Battle and HUD are there for every script of a mod, next to the game's own Lua functions.

local kills, losses = 0, 0

local function Draw()
	local text = "Destroyed " .. kills
	if Battle.Get_Setting("Show_Losses") then
		text = text .. "   Lost " .. losses
	end
	HUD.Text("count", text, 0.98, 0.2, { Align = "right" })
end

function On_Battle_Start()
	Draw()
end

function On_Unit_Killed(unit, killer)
	local me = Find_Player("local")
	if unit.Get_Owner() == me then
		losses = losses + 1
	elseif killer == me then
		kills = kills + 1
	end
	Draw()
end

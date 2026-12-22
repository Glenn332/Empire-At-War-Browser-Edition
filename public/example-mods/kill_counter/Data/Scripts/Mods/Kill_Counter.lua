-- Kill Counter: shows how many units you destroyed and lost, in every battle.
-- Battle and HUD are there for every script of a mod, next to the game's own Lua functions.

-- The numbers of each player, by their place in Battle.Get_Players(). In multiplayer everyone sees their own.
local kills, losses = {}, {}

local function Draw(index, player)
	local text = "Destroyed " .. (kills[index] or 0)
	if Battle.Get_Setting("Show_Losses") then
		text = text .. "   Lost " .. (losses[index] or 0)
	end
	HUD.Text("count" .. index, text, 0.98, 0.2, { Align = "right", Player = player })
end

function On_Battle_Start()
	for index, player in pairs(Battle.Get_Players()) do
		Draw(index, player)
	end
end

function On_Unit_Killed(unit, killer)
	local owner = unit.Get_Owner()
	for index, player in pairs(Battle.Get_Players()) do
		if owner == player then
			losses[index] = (losses[index] or 0) + 1
			Draw(index, player)
		elseif killer == player then
			kills[index] = (kills[index] or 0) + 1
			Draw(index, player)
		end
	end
end

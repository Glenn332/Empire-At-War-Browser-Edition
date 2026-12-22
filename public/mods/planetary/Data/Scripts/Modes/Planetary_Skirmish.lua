-- Skirmish: both fronts are fought to the end, and the surface decides the battle.

local function Result(player, front)
	if player.Is_Ally(Fronts.Get_Winner(front)) then
		return "won"
	end
	return "lost"
end

function Skirmish_Front_Decided(front, winner)
	local over = Fronts.Get_Winner("Land") and Fronts.Get_Winner("Space")
	for _, player in pairs(Battle.Get_Players()) do
		if over then
			local land = Result(player, "Land")
			Fronts.Set_Result(player, land == "won", "Land " .. land .. " · Space " .. Result(player, "Space"))
		else
			local result = Result(player, front)
			Battle.Message(front .. " battle " .. result, player, result == "won")
		end
	end
	if over then
		Battle.End_Battle(Fronts.Get_Winner("Land"))
	end
end

-- Space: replacements cost reinforcements. The craft that fill a team's ranks at the start are free.

local COST = { Fighter = 1, Corvette = 3, Frigate = 6, Capital = 12, Super_Capital = 25 }

function Space_Reinforced(player, size, count, replacement)
	if size ~= "Fighter" or replacement then
		Reinforcements.Take(player, COST[size] * count)
	end
end

-- A team with no reinforcements and nothing flying is beaten, as long as another team still flies. When all are empty
-- at once the stations decide, as in a normal battle. A conquest is fought until a fleet is gone or retreats.
function Space_Update()
	if Battle.Is_Conquest() then
		return
	end
	local teams = Teams()
	for _, player in pairs(teams) do
		if Reinforcements.Get(player) <= 0 and Reinforcements.Count_Forces(player) == 0 then
			for _, other in pairs(teams) do
				if other ~= player and Reinforcements.Count_Forces(other) > 0 then
					Battle.Defeat(player)
					return
				end
			end
		end
	end
end
